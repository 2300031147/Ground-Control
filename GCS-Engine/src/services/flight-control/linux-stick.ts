import { constants, openSync, readSync, closeSync, readdirSync } from 'node:fs';
import { z } from 'zod';
import { GcsError } from '../../models/index.js';

const mapping = z.strictObject({
  axis: z.int().min(0).max(31),
  reverse: z.boolean(),
  deadband: z.number().min(0).max(0.3),
});
export const stickConfig = z
  .strictObject({
    device: z.string().regex(/^\/dev\/input\/js[0-9]{1,3}$/),
    deadmanButton: z.int().min(0).max(127),
    pitch: mapping,
    roll: mapping,
    yaw: mapping,
    throttle: mapping,
  })
  .refine(
    (c) => new Set([c.pitch.axis, c.roll.axis, c.yaw.axis, c.throttle.axis]).size === 4,
    'Choose four distinct axes',
  );
export function devices() {
  if (process.platform !== 'linux') return [];
  try {
    return readdirSync('/dev/input')
      .filter((d) => /^js\d+$/.test(d))
      .map((d) => '/dev/input/' + d);
  } catch {
    return [];
  }
}

export class StickState {
  private values = new Map<number, number>();
  private released = false;
  private held = false;
  private engaged = false;
  constructor(private readonly c: z.infer<typeof stickConfig>) {}
  consume(data: Buffer) {
    if (data.length % 8) throw new Error('Incomplete joystick event');
    for (let i = 0; i < data.length; i += 8) {
      const kind = data[i + 6]!,
        index = data[i + 7]!,
        raw = data.readInt16LE(i + 4);
      if ((kind & 127) === 2) this.values.set(index, Math.max(-1, raw / 32767));
      if ((kind & 127) === 1 && index === this.c.deadmanButton) {
        if (!raw) {
          this.held = false;
          this.released = true;
          this.engaged = false;
        } else if (kind === 1 && this.released) {
          this.held = true;
          this.released = false;
        }
      }
    }
  }
  sample() {
    const c = this.c;
    if (!this.held || ![c.pitch, c.roll, c.yaw, c.throttle].every((m) => this.values.has(m.axis))) return;
    const normalized = (m: z.infer<typeof mapping>) => {
      const n = this.values.get(m.axis)! * (m.reverse ? -1 : 1);
      return (Math.sign(n) * Math.max(0, Math.abs(n) - m.deadband)) / (1 - m.deadband);
    };
    const pitch = normalized(c.pitch),
      roll = normalized(c.roll),
      yaw = normalized(c.yaw);
    const throttle = (1 + this.values.get(c.throttle.axis)! * (c.throttle.reverse ? -1 : 1)) / 2;
    if (!this.engaged && (throttle > 0.05 || Math.max(Math.abs(pitch), Math.abs(roll), Math.abs(yaw)) > 0.1)) {
      this.held = false;
      return;
    }
    this.engaged = true;
    return { pitch, roll, yaw, throttle };
  }
}
export class LinuxStick {
  private fd: number;
  private timer: NodeJS.Timeout;
  private closed = false;
  readonly status = { state: 'waiting', sent: 0 };
  constructor(
    c: z.infer<typeof stickConfig>,
    check: () => void,
    send: (axes: NonNullable<ReturnType<StickState['sample']>>) => Promise<unknown>,
  ) {
    if (!devices().includes(c.device)) throw new GcsError('PRECONDITION_FAILED', 'Linux joystick unavailable');
    this.fd = openSync(c.device, constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW);
    const state = new StickState(c);
    const buffer = Buffer.alloc(4096);
    let last = performance.now(),
      busy = false;
    this.timer = setInterval(async () => {
      if (this.closed) return;
      try {
        const now = performance.now();
        if (now - last > 200) throw new Error('Input stalled');
        if (busy) return;
        last = now;
        check();
        try {
          const n = readSync(this.fd, buffer, 0, buffer.length, null);
          if (!n || n === buffer.length) throw new Error('Joystick disconnected or backlogged');
          state.consume(buffer.subarray(0, n));
        } catch (e) {
          if ((e as NodeJS.ErrnoException).code !== 'EAGAIN') throw e;
        }
        const axes = state.sample();
        if (!axes) {
          this.status.state = 'waiting';
          return;
        }
        busy = true;
        await send(axes);
        if (!this.closed) {
          this.status.state = 'sending';
          this.status.sent++;
        }
      } catch {
        this.stop();
        this.status.state = 'failed';
      } finally {
        busy = false;
      }
    }, 50).unref();
  }
  stop() {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.timer);
    closeSync(this.fd);
    this.status.state = 'stopped';
  }
}
