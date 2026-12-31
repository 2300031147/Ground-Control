import type { Fields } from '../contracts.ts';
import {
  CRITICAL_BUTTON_ACTIONS, gamepadSample,
  type JoystickButtonAction, type Mapping, type Range,
} from '../planning/gamepad.ts';
import { vehicle } from './operations.ts';

// Browser joystick transmission lifecycle, independent of any component's
// mount state. The service is bound to one controller session
// (vehicleKey + firstSeenAtMs) and one physical device (index + id). It
// stops deterministically on operator request, window blur, page hide,
// gamepad disconnect, controller/device/configuration change, sample or
// send errors, and page exit. The backend additionally rejects samples
// older than 200 ms, so a stopped loop cannot keep transmitting.

export type JoystickStopReason =
  | 'operator'
  | 'blur'
  | 'hidden'
  | 'disconnected'
  | 'device-changed'
  | 'controller-changed'
  | 'configuration-changed'
  | 'error'
  | 'exit';

export interface JoystickState {
  running: boolean;
  vehicleKey: string | null;
  deviceId: string | null;
  stopReason: JoystickStopReason | null;
  lastError: string | null;
}

export interface JoystickStartConfig {
  vehicleKey: string;
  firstSeenAtMs: number;
  deviceIndex: number;
  deviceId: string;
  mapping: Mapping;
  ranges: Range[];
  auth: Fields;
}

export interface JoystickServiceDeps {
  send: (vehicleKey: string, payload: Fields) => Promise<unknown>;
  /** Executes a mapped button action; defaults to the vehicle endpoints. */
  onAction?: (vehicleKey: string, action: JoystickButtonAction, auth: Fields) => Promise<unknown>;
  getGamepads: () => (Gamepad | null)[];
  now?: () => number;
  setIntervalFn?: (fn: () => void, ms: number) => unknown;
  clearIntervalFn?: (handle: unknown) => void;
  events?: {
    addEventListener(type: string, fn: () => void): void;
    removeEventListener(type: string, fn: () => void): void;
  };
  isHidden?: () => boolean;
  hasFocus?: () => boolean;
}

const TICK_MS = 50;

export class JoystickService {
  private state: JoystickState = {
    running: false,
    vehicleKey: null,
    deviceId: null,
    stopReason: null,
    lastError: null,
  };
  private listeners = new Set<(s: JoystickState) => void>();
  private config: JoystickStartConfig | null = null;
  private timer: unknown = null;
  private busy = false;
  private runToken = 0;
  private prevButtons = new Set<number>();
  private lastActionAt = new Map<number, number>();
  private listenersRegistered = false;
  private readonly now: () => number;
  private readonly setIntervalFn: (fn: () => void, ms: number) => unknown;
  private readonly clearIntervalFn: (h: unknown) => void;
  private readonly onBlur = () => this.stop('blur');
  private readonly onHidden = () => {
    if (this.deps.isHidden?.()) this.stop('hidden');
  };
  private readonly onDisconnect = () => this.stop('disconnected');
  private readonly onExit = () => this.stop('exit');

  private readonly deps: JoystickServiceDeps;

  constructor(deps: JoystickServiceDeps) {
    this.deps = deps;
    this.now = deps.now ?? (() => Date.now());
    this.setIntervalFn = deps.setIntervalFn ?? ((fn, ms) => setInterval(fn, ms));
    this.clearIntervalFn = deps.clearIntervalFn ?? ((h) => clearInterval(h as ReturnType<typeof setInterval>));
  }

  getState(): JoystickState {
    return this.state;
  }

  subscribe(fn: (s: JoystickState) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    for (const fn of this.listeners) fn(this.state);
  }

  private setState(patch: Partial<JoystickState>) {
    this.state = { ...this.state, ...patch };
    this.emit();
  }

  private registerListeners() {
    if (this.listenersRegistered || !this.deps.events) return;
    this.deps.events.addEventListener('blur', this.onBlur);
    this.deps.events.addEventListener('visibilitychange', this.onHidden);
    this.deps.events.addEventListener('gamepaddisconnected', this.onDisconnect);
    this.deps.events.addEventListener('pagehide', this.onExit);
    this.listenersRegistered = true;
  }

  private unregisterListeners() {
    if (!this.listenersRegistered || !this.deps.events) return;
    this.deps.events.removeEventListener('blur', this.onBlur);
    this.deps.events.removeEventListener('visibilitychange', this.onHidden);
    this.deps.events.removeEventListener('gamepaddisconnected', this.onDisconnect);
    this.deps.events.removeEventListener('pagehide', this.onExit);
    this.listenersRegistered = false;
  }

  start(config: JoystickStartConfig) {
    if (this.state.running) throw Error('Joystick transmission is already running');
    const device = this.deps.getGamepads()[config.deviceIndex];
    if (!device || device.id !== config.deviceId) throw Error('Gamepad changed');
    const centered = gamepadSample(device, config.mapping, config.ranges);
    if (centered.throttle > 0.05 || Math.max(Math.abs(centered.roll), Math.abs(centered.pitch), Math.abs(centered.yaw)) > 0.1)
      throw Error('Center sticks and lower throttle');
    this.config = { ...config, ranges: config.ranges.map((r) => ({ ...r })) };
    this.runToken += 1;
    this.busy = false;
    this.prevButtons = new Set(
      (device.buttons ?? []).flatMap((b, i) => (b?.pressed ? [i] : [])),
    );
    this.lastActionAt = new Map();
    this.setState({
      running: true,
      vehicleKey: config.vehicleKey,
      deviceId: config.deviceId,
      stopReason: null,
      lastError: null,
    });
    this.registerListeners();
    this.timer = this.setIntervalFn(() => void this.tick(), TICK_MS);
  }

  /** Stop when the bound controller session no longer matches. */
  setTarget(vehicleKey: string | null, firstSeenAtMs?: number) {
    if (!this.state.running || !this.config) return;
    if (
      vehicleKey !== this.config.vehicleKey ||
      (firstSeenAtMs !== undefined && firstSeenAtMs !== this.config.firstSeenAtMs)
    )
      this.stop('controller-changed');
  }

  stop(reason: JoystickStopReason, error?: unknown) {
    if (!this.state.running) return;
    const config = this.config;
    this.config = null;
    this.runToken += 1;
    this.busy = false;
    if (this.timer !== null) {
      this.clearIntervalFn(this.timer);
      this.timer = null;
    }
    this.unregisterListeners();
    this.setState({
      running: false,
      stopReason: reason,
      lastError: error === undefined ? this.state.lastError : String(error),
    });
    // Best-effort neutral sample so the vehicle receives an explicit
    // release even when the loop dies abruptly; the backend's 200 ms
    // staleness rejection is the backstop.
    if (config) {
      try {
        void this.deps
          .send(config.vehicleKey, {
            pitch: 0,
            roll: 0,
            yaw: 0,
            throttle: 0,
            deadman: true,
            sampleMs: this.now(),
            firstSeenAtMs: config.firstSeenAtMs,
            auth: config.auth,
          })
          .catch(() => undefined);
      } catch {
        // Already stopping; nothing else can be done.
      }
    }
  }

  private async tick() {
    const config = this.config;
    if (!config || this.busy) return;
    const device = this.deps.getGamepads()[config.deviceIndex];
    if (!device) return this.stop('disconnected');
    if (device.id !== config.deviceId) return this.stop('device-changed');
    if (this.deps.isHidden?.() || (this.deps.hasFocus && !this.deps.hasFocus()))
      return this.stop(this.deps.isHidden?.() ? 'hidden' : 'blur');
    let axes: ReturnType<typeof gamepadSample>;
    try {
      axes = gamepadSample(device, config.mapping, config.ranges);
    } catch (e) {
      return this.stop('error', e);
    }
    const token = this.runToken;
    const isActive = () => this.runToken === token && this.state.running && this.config === config;
    this.busy = true;
    try {
      await this.deps.send(config.vehicleKey, {
        ...axes,
        deadman: true,
        sampleMs: this.now(),
        firstSeenAtMs: config.firstSeenAtMs,
        auth: config.auth,
      });
      // Task 059/112: never execute button actions or mutate state after stop()
      // or after a new session starts while send() was in flight.
      if (!isActive()) return;
      // Button actions: rising-edge only, deadman held (gamepadSample above
      // throws otherwise), per-button debounce. Critical actions were gated
      // at profile validation; execution re-checks the confirmation flag.
      const buttons = config.mapping.buttons ?? {};
      const nowPressed = new Set<number>();
      (device.buttons ?? []).forEach((b, i) => {
        if (b?.pressed) nowPressed.add(i);
      });
      for (const index of nowPressed) {
        if (!isActive()) return;
        if (this.prevButtons.has(index)) continue;
        const entry = buttons[index];
        if (!entry) continue;
        const last = this.lastActionAt.get(index) ?? -Infinity;
        if (this.now() - last < 750) continue;
        if (CRITICAL_BUTTON_ACTIONS.includes(entry.action) && entry.confirmed !== true) continue;
        this.lastActionAt.set(index, this.now());
        await (this.deps.onAction ?? defaultButtonAction)(config.vehicleKey, entry.action, config.auth);
      }
      if (!isActive()) return;
      this.prevButtons = nowPressed;
    } catch (e) {
      if (!isActive()) return;
      this.busy = false;
      return this.stop('error', e);
    }
    if (isActive()) this.busy = false;
  }
}

async function defaultButtonAction(vehicleKey: string, action: JoystickButtonAction, auth: Fields): Promise<unknown> {
  switch (action) {
    case 'arm': return vehicle(vehicleKey, 'flight/arm', { arm: true, auth });
    case 'disarm': return vehicle(vehicleKey, 'flight/arm', { arm: false, auth });
    case 'rtl': return vehicle(vehicleKey, 'flight/rtl', { auth });
    case 'land': return vehicle(vehicleKey, 'flight/land', { auth });
    case 'pause': return vehicle(vehicleKey, 'flight/pause', { auth });
    case 'loiter': return vehicle(vehicleKey, 'flight/mode', { mode: 'LOITER', auth });
  }
}

function browserDeps(): JoystickServiceDeps {
  return {
    send: (vehicleKey, payload) => vehicle(vehicleKey, 'joystick', payload),
    getGamepads: () => Array.from(navigator.getGamepads?.() ?? []),
    events: {
      addEventListener: (type, fn) => window.addEventListener(type, fn),
      removeEventListener: (type, fn) => window.removeEventListener(type, fn),
    },
    isHidden: () => document.hidden,
    hasFocus: () => document.hasFocus(),
  };
}

export const joystickService = new JoystickService(browserDeps());
