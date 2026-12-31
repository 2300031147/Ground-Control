import { setTimeout as wait } from 'node:timers/promises';
import { GcsError } from '../../models/index.js';
import type { SerialPortLike } from '../../transport/index.js';
import {
  diffSikSettings,
  formatSikAtCommands,
  gateSikSave,
  parseSikAtDump,
  validateSikEndpoints,
  type SikSettings,
  type SikValidation,
} from './sik-config.js';

/**
 * SiK telemetry radio AT command-mode serial transport (Task 040).
 *
 * Implements the Hayes/SiK AT state machine over `SerialPortLike`:
 * - Enter command mode with `+++` and guard timing, verifying `OK`
 * - Read firmware version (`ATI`) and S-register configuration (`ATI5`)
 * - Apply validated changes (`ATS<n>=<val>`), verify readback via `ATI5`,
 *   save with `AT&W` ONLY after readback matches, optionally reboot (`ATZ`),
 *   and exit command mode (`ATO`) in `finally`.
 */

const MAX_RX_BUFFER_BYTES = 65_536;

export interface SikAtTransportOptions {
  /** Guard silence before sending `+++` (ms). Real radios require ~1000ms. */
  guardTimeMs?: number;
  /** Per-command response timeout (ms). */
  commandTimeoutMs?: number;
  /** Quiet window used to terminate multi-line `ATI`/`ATI5` dumps when no `OK` line is sent. */
  idleEndMs?: number;
}

export interface SikRadioConfigRead {
  version: string;
  rawVersion: string;
  settings: Partial<SikSettings>;
  rawDump: string;
}

export interface SikSettingMismatch {
  field: keyof SikSettings;
  expected: SikSettings[keyof SikSettings];
  actual: SikSettings[keyof SikSettings] | undefined;
}

export interface SikApplyOptions {
  remote: Partial<SikSettings>;
  operatorConfirmed: boolean;
  reboot?: boolean;
}

export interface SikRecoveryInfo {
  unsavedRamChanges: boolean;
  revertCommands: string[];
  note: string;
}

export interface SikApplyResult {
  applied: boolean;
  saved: boolean;
  rebooted: boolean;
  exitedCommandMode: boolean;
  validation: SikValidation;
  gate: { outcome: 'allowed' } | { outcome: 'blocked'; reason: string };
  commandsSent: string[];
  readback: Partial<SikSettings> | null;
  mismatches: SikSettingMismatch[];
  rollbackRequired: boolean;
  recovery: SikRecoveryInfo | null;
  error?: string;
}

export class SikAtTransport {
  private readonly guardTimeMs: number;
  private readonly commandTimeoutMs: number;
  private readonly idleEndMs: number;

  private rxBuffer = '';
  private fault: Error | null = null;
  private listenersAttached = false;
  private inCommandMode = false;
  private wakeReader: (() => void) | null = null;

  private readonly onDataBound: (chunk: Buffer | Uint8Array) => void;
  private readonly onErrorBound: (err: Error) => void;
  private readonly onCloseBound: () => void;

  constructor(
    private readonly port: SerialPortLike,
    opts: SikAtTransportOptions = {},
  ) {
    this.guardTimeMs = opts.guardTimeMs ?? 1_050;
    this.commandTimeoutMs = opts.commandTimeoutMs ?? 1_500;
    this.idleEndMs = opts.idleEndMs ?? 120;

    this.onDataBound = (chunk) => this.handleData(chunk);
    this.onErrorBound = (err) => this.handleFault(err);
    this.onCloseBound = () => this.handleFault(new GcsError('TRANSPORT_ERROR', 'SiK serial port closed'));
  }

  get isInCommandMode(): boolean {
    return this.inCommandMode;
  }

  /** Enter SiK AT command mode using guard silence + `+++`, verifying `OK`. */
  async enterCommandMode(): Promise<void> {
    this.attachListeners();
    this.fault = null;
    if (!this.port.isOpen) {
      await new Promise<void>((resolve, reject) => {
        this.port.open((err) => {
          if (err) reject(new GcsError('TRANSPORT_ERROR', `Failed to open SiK port: ${err.message}`, { cause: err }));
          else resolve();
        });
      });
    }

    if (this.guardTimeMs > 0) await wait(this.guardTimeMs);
    this.rxBuffer = '';
    await this.writeRaw('+++');
    if (this.guardTimeMs > 0) await wait(this.guardTimeMs);

    const lines = await this.readLines({
      expectOk: true,
      echoCommand: '+++',
      timeoutMs: this.commandTimeoutMs,
      context: 'entering SiK AT command mode (+++)',
    });
    if (!lines.some((l) => l === 'OK')) {
      throw new GcsError('PROTOCOL_ERROR', `SiK radio did not respond with OK to +++: ${lines.join(' | ')}`);
    }
    this.inCommandMode = true;
  }

  /** Exit AT command mode (`ATO`). */
  async exitCommandMode(): Promise<boolean> {
    if (!this.inCommandMode || !this.port.isOpen) {
      this.inCommandMode = false;
      this.detachListeners();
      return false;
    }
    try {
      await this.writeRaw('ATO\r');
      const lines = await this.readLines({
        expectOk: true,
        echoCommand: 'ATO',
        timeoutMs: this.commandTimeoutMs,
        context: 'exiting SiK AT command mode (ATO)',
      });
      return lines.some((l) => l === 'OK');
    } catch {
      return false;
    } finally {
      this.inCommandMode = false;
      this.detachListeners();
    }
  }

  /**
   * Release the serial port: leave command mode when still in it, detach
   * listeners and close the underlying port so later telemetry links can open it.
   */
  async close(): Promise<void> {
    try {
      if (this.inCommandMode && this.port.isOpen) {
        await this.exitCommandMode();
      }
    } finally {
      this.inCommandMode = false;
      this.detachListeners();
      if (this.port.isOpen) {
        await new Promise<void>((resolve) => {
          let settled = false;
          const done = () => {
            if (settled) return;
            settled = true;
            resolve();
          };
          try {
            const result = this.port.close(done) as unknown as Promise<void> | undefined;
            if (result && typeof result.then === 'function') result.then(done, done);
          } catch {
            done();
          }
        });
      }
    }
  }

  /** Read firmware version (`ATI`) and S-register settings (`ATI5`) in AT command mode. */
  async readRadioConfig(): Promise<SikRadioConfigRead> {
    const alreadyInMode = this.inCommandMode;
    if (!alreadyInMode) {
      await this.enterCommandMode();
    }
    try {
      return await this.readRadioConfigInMode();
    } finally {
      if (!alreadyInMode) {
        await this.exitCommandMode();
      }
    }
  }

  /** Read paired remote radio firmware version (`RTI`) and S-register settings (`RTI5`). */
  async readRemoteRadioConfig(): Promise<SikRadioConfigRead> {
    const alreadyInMode = this.inCommandMode;
    if (!alreadyInMode) {
      await this.enterCommandMode();
    }
    try {
      return await this.readRadioConfigInMode('RT');
    } finally {
      if (!alreadyInMode) {
        await this.exitCommandMode();
      }
    }
  }

  /**
   * Validate both endpoints, enter command mode, apply changed `ATS<n>=<val>`
   * registers, verify readback via `ATI5`, save with `AT&W` ONLY on exact match,
   * optionally reboot (`ATZ`), and exit command mode (`ATO`) in `finally`.
   */
  async applyRadioConfig(
    current: SikSettings,
    next: SikSettings,
    opts: SikApplyOptions,
  ): Promise<SikApplyResult> {
    const validation = validateSikEndpoints(next, opts.remote, current);
    const gate = gateSikSave({
      local: next,
      remote: opts.remote,
      operatorConfirmed: opts.operatorConfirmed,
    });

    if (validation.outcome !== 'compatible' || gate.outcome !== 'allowed') {
      return {
        applied: false,
        saved: false,
        rebooted: false,
        exitedCommandMode: false,
        validation,
        gate,
        commandsSent: [],
        readback: null,
        mismatches: [],
        rollbackRequired: false,
        recovery: null,
        error: gate.outcome === 'blocked' ? gate.reason : validation.problems.join('; '),
      };
    }

    const changedFields = diffSikSettings(current, next) as Array<keyof SikSettings>;
    const fullCommands = formatSikAtCommands(current, next);
    const writeCommands = fullCommands.filter((cmd) => cmd !== 'AT&W' && cmd !== 'ATZ');

    if (writeCommands.length === 0) {
      return {
        applied: true,
        saved: false,
        rebooted: false,
        exitedCommandMode: false,
        validation,
        gate,
        commandsSent: [],
        readback: current,
        mismatches: [],
        rollbackRequired: false,
        recovery: null,
      };
    }

    const commandsSent: string[] = [];
    let readback: Partial<SikSettings> | null = null;
    let saved = false;
    let rebooted = false;
    let result: SikApplyResult;

    await this.enterCommandMode();
    try {
      // 1. Write changed S-registers into volatile RAM.
      let writeFailure: SikApplyResult | null = null;
      for (const cmd of writeCommands) {
        this.rxBuffer = '';
        await this.writeRaw(`${cmd}\r`);
        commandsSent.push(cmd);
        try {
          await this.expectOk(cmd);
        } catch (err) {
          const revertCommands = formatSikAtCommands(next, current).filter((c) => c !== 'AT&W' && c !== 'ATZ');
          writeFailure = {
            applied: false,
            saved: false,
            rebooted: false,
            exitedCommandMode: false,
            validation,
            gate,
            commandsSent,
            readback: null,
            mismatches: [],
            rollbackRequired: true,
            recovery: {
              unsavedRamChanges: true,
              revertCommands,
              note: `Command ${cmd} failed before AT&W was issued. Volatile RAM may hold partial changes; power-cycle, send ATZ, or apply revertCommands to restore prior settings.`,
            },
            error: err instanceof Error ? err.message : String(err),
          };
          break;
        }
      }

      if (writeFailure) {
        result = writeFailure;
      } else {
        // 2. Verify readback via ATI5 BEFORE sending AT&W.
        const rb = await this.readRadioConfigInMode();
        readback = rb.settings;
        const mismatches: SikSettingMismatch[] = [];
        for (const field of changedFields) {
          const expected = next[field];
          const actual = readback[field];
          if (actual !== expected) {
            mismatches.push({ field, expected, actual });
          }
        }

        if (mismatches.length > 0) {
          const revertCommands = formatSikAtCommands(next, current).filter((c) => c !== 'AT&W' && c !== 'ATZ');
          result = {
            applied: false,
            saved: false,
            rebooted: false,
            exitedCommandMode: false,
            validation,
            gate,
            commandsSent,
            readback,
            mismatches,
            rollbackRequired: true,
            recovery: {
              unsavedRamChanges: true,
              revertCommands,
              note: 'Readback mismatch after ATS writes; AT&W was NOT sent. Power-cycle or send ATZ to discard unsaved RAM changes, or apply revertCommands.',
            },
            error: `SiK readback mismatch on: ${mismatches.map((m) => m.field).join(', ')}`,
          };
        } else {
          // 3. Persist to EEPROM only after readback matched completely.
          this.rxBuffer = '';
          await this.writeRaw('AT&W\r');
          commandsSent.push('AT&W');
          await this.expectOk('AT&W');
          saved = true;

          // 4. Optional reboot.
          if (opts.reboot) {
            this.rxBuffer = '';
            await this.writeRaw('ATZ\r');
            commandsSent.push('ATZ');
            await this.expectOk('ATZ');
            rebooted = true;
            this.inCommandMode = false;
          }

          result = {
            applied: true,
            saved,
            rebooted,
            exitedCommandMode: false,
            validation,
            gate,
            commandsSent,
            readback,
            mismatches: [],
            rollbackRequired: false,
            recovery: null,
          };
        }
      }
    } finally {
      const exited = this.inCommandMode ? await this.exitCommandMode() : false;
      if (!this.inCommandMode) this.detachListeners();
      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
      if (result! !== undefined) result!.exitedCommandMode = exited;
    }

    return result!;
  }

  private async readRadioConfigInMode(prefix: 'AT' | 'RT' = 'AT'): Promise<SikRadioConfigRead> {
    const infoCmd = prefix + 'I';
    const dumpCmd = prefix + 'I5';
    this.rxBuffer = '';
    await this.writeRaw(infoCmd + '\r');
    const atiLines = await this.readLines({
      expectOk: false,
      echoCommand: infoCmd,
      timeoutMs: this.commandTimeoutMs,
      context: `reading SiK version (${infoCmd})`,
    });
    const rawVersion = atiLines.filter((l) => l !== 'OK').join('\n').trim();

    this.rxBuffer = '';
    await this.writeRaw(dumpCmd + '\r');
    const ati5Lines = await this.readLines({
      expectOk: false,
      echoCommand: dumpCmd,
      timeoutMs: this.commandTimeoutMs,
      context: `reading SiK S-register dump (${dumpCmd})`,
    });
    const rawDump = ati5Lines.filter((l) => l !== 'OK').join('\n').trim();
    const settings = parseSikAtDump(rawDump);

    return {
      version: rawVersion.split('\n')[0]?.trim() ?? '',
      rawVersion,
      settings,
      rawDump,
    };
  }

  private async expectOk(command: string): Promise<void> {
    const lines = await this.readLines({
      expectOk: true,
      echoCommand: command,
      timeoutMs: this.commandTimeoutMs,
      context: `executing ${command}`,
    });
    if (!lines.some((l) => l === 'OK')) {
      throw new GcsError('PROTOCOL_ERROR', `SiK radio rejected ${command}: ${lines.join(' | ')}`);
    }
  }

  private async readLines(opts: {
    expectOk: boolean;
    echoCommand: string;
    timeoutMs: number;
    context: string;
  }): Promise<string[]> {
    const deadline = Date.now() + opts.timeoutMs;
    const collected: string[] = [];
    let lastLineAt = 0;

    while (true) {
      if (this.fault) throw this.fault;

      // Drain all complete lines currently buffered.
      let newlineIdx: number;
      while ((newlineIdx = this.searchNewline()) >= 0) {
        const rawLine = this.rxBuffer.slice(0, newlineIdx);
        const dropLen =
          this.rxBuffer[newlineIdx] === '\r' && this.rxBuffer[newlineIdx + 1] === '\n' ? 2 : 1;
        this.rxBuffer = this.rxBuffer.slice(newlineIdx + dropLen);

        const trimmed = rawLine.trim();
        if (!trimmed) continue;
        if (trimmed.toUpperCase() === opts.echoCommand.toUpperCase()) continue;

        if (trimmed === 'ERROR') {
          throw new GcsError('COMMAND_REJECTED', `SiK radio returned ERROR while ${opts.context}`);
        }
        collected.push(trimmed);
        lastLineAt = Date.now();
        if (trimmed === 'OK') return collected;
      }

      const now = Date.now();
      if (!opts.expectOk && collected.length > 0 && now - lastLineAt >= this.idleEndMs) {
        return collected;
      }

      if (now >= deadline) {
        if (!opts.expectOk && collected.length > 0) {
          return collected;
        }
        throw new GcsError('TIMEOUT', `Timed out while ${opts.context}`);
      }

      const remaining = deadline - now;
      const waitMs =
        !opts.expectOk && collected.length > 0
          ? Math.max(1, Math.min(remaining, this.idleEndMs - (now - lastLineAt)))
          : remaining;

      await this.waitForData(waitMs);
    }
  }

  private searchNewline(): number {
    const cr = this.rxBuffer.indexOf('\r');
    const lf = this.rxBuffer.indexOf('\n');
    if (cr < 0) return lf;
    if (lf < 0) return cr;
    return Math.min(cr, lf);
  }

  private waitForData(timeoutMs: number): Promise<void> {
    return new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        if (this.wakeReader === done) this.wakeReader = null;
        resolve();
      };
      const timer = setTimeout(done, timeoutMs);
      timer.unref?.();
      this.wakeReader = done;
    });
  }

  private writeRaw(ascii: string): Promise<void> {
    if (this.fault) return Promise.reject(this.fault);
    const bytes = Buffer.from(ascii, 'ascii');
    return new Promise<void>((resolve, reject) => {
      this.port.write(bytes, (writeErr) => {
        if (writeErr) {
          reject(new GcsError('TRANSPORT_ERROR', writeErr.message, { cause: writeErr }));
          return;
        }
        if (this.port.drain) {
          this.port.drain((drainErr) => {
            if (drainErr) reject(new GcsError('TRANSPORT_ERROR', drainErr.message, { cause: drainErr }));
            else resolve();
          });
        } else {
          resolve();
        }
      });
    });
  }

  private handleData(chunk: Buffer | Uint8Array): void {
    const text = Buffer.isBuffer(chunk) ? chunk.toString('ascii') : Buffer.from(chunk).toString('ascii');
    if (this.rxBuffer.length + text.length > MAX_RX_BUFFER_BYTES) {
      this.handleFault(new GcsError('TRANSPORT_ERROR', 'SiK receive buffer overflow'));
      return;
    }
    this.rxBuffer += text;
    this.wakeReader?.();
  }

  private handleFault(err: Error): void {
    this.fault = err;
    this.inCommandMode = false;
    this.wakeReader?.();
  }

  private attachListeners(): void {
    if (this.listenersAttached) return;
    this.port.on('data', this.onDataBound);
    this.port.on('error', this.onErrorBound);
    this.port.on('close', this.onCloseBound);
    this.listenersAttached = true;
  }

  private detachListeners(): void {
    if (!this.listenersAttached) return;
    this.port.removeListener('data', this.onDataBound);
    this.port.removeListener('error', this.onErrorBound);
    this.port.removeListener('close', this.onCloseBound);
    this.listenersAttached = false;
  }
}
