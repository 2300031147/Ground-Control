import { EventEmitter } from 'node:events';
import { describe, expect, it } from 'vitest';
import type { SerialPortLike } from '../../src/transport/index.js';
import type { SikSettings } from '../../src/services/firmware-flash/sik-config.js';
import { SikAtTransport } from '../../src/services/firmware-flash/sik-transport.js';

const BASE_SETTINGS: SikSettings = {
  netId: 25,
  airRateBps: 64_000,
  dutyCyclePct: 100,
  mavlink: true,
  serialBaud: 57_600,
  serialFlowControl: 'none',
  eccEnabled: true,
  manchester: false,
};

class MockSikRadioPort extends EventEmitter implements SerialPortLike {
  isOpen = false;
  inAtMode = false;
  readonly commands: string[] = [];
  eeprom: SikSettings = { ...BASE_SETTINGS };
  ram: SikSettings = { ...BASE_SETTINGS };

  ignorePlusPlusPlus = false;
  corruptReadbackNetId: number | null = null;
  rejectCommand: string | null = null;
  includeOkAfterDump = true;

  open(cb?: (err: Error | null) => void): void {
    this.isOpen = true;
    cb?.(null);
  }

  close(cb?: (err: Error | null) => void): void {
    this.isOpen = false;
    this.emit('close');
    cb?.(null);
  }

  write(data: Uint8Array | Buffer, cb?: (err: Error | null | undefined) => void): boolean {
    const text = Buffer.from(data).toString('ascii');
    this.commands.push(text);
    cb?.(null);
    queueMicrotask(() => this.handleCommand(text));
    return true;
  }

  drain(cb?: (err: Error | null) => void): void {
    cb?.(null);
  }

  private reply(text: string): void {
    this.emit('data', Buffer.from(text, 'ascii'));
  }

  private dump(s: SikSettings): string {
    const netId = this.corruptReadbackNetId ?? s.netId;
    const serial = s.serialBaud === 57_600 ? 57 : s.serialBaud === 115_200 ? 115 : Math.round(s.serialBaud / 1000);
    return [
      'S0:FORMAT=25',
      `S1:SERIAL_SPEED=${serial}`,
      `S2:AIR_SPEED=${Math.round(s.airRateBps / 1000)}`,
      `S3:NETID=${netId}`,
      `S5:ECC=${s.eccEnabled ? 1 : 0}`,
      `S6:MAVLINK=${s.mavlink ? 1 : 0}`,
      `S11:DUTY_CYCLE=${s.dutyCyclePct}`,
      `S12:MANCHESTER=${s.manchester ? 1 : 0}`,
      `S13:RTSCTS=${s.serialFlowControl === 'rtscts' ? 1 : 0}`,
    ].join('\r\n');
  }

  private handleCommand(raw: string): void {
    if (raw === '+++') {
      if (this.ignorePlusPlusPlus) return;
      this.inAtMode = true;
      this.reply('OK\r\n');
      return;
    }
    if (!this.inAtMode) return;
    const cmd = raw.trim();
    if (this.rejectCommand && cmd === this.rejectCommand) {
      this.reply('ERROR\r\n');
      return;
    }
    if (cmd === 'ATI') {
      this.reply('SiK 2.2 on HM-TRP\r\n' + (this.includeOkAfterDump ? 'OK\r\n' : ''));
      return;
    }
    if (cmd === 'ATI5') {
      this.reply(this.dump(this.ram) + '\r\n' + (this.includeOkAfterDump ? 'OK\r\n' : ''));
      return;
    }
    const setMatch = /^ATS(\d+)=(-?\d+)$/.exec(cmd);
    if (setMatch) {
      const reg = Number(setMatch[1]);
      const val = Number(setMatch[2]);
      if (reg === 3) this.ram.netId = val;
      if (reg === 2) this.ram.airRateBps = val * 1000;
      if (reg === 11) this.ram.dutyCyclePct = val;
      if (reg === 5) this.ram.eccEnabled = val !== 0;
      this.reply('OK\r\n');
      return;
    }
    if (cmd === 'AT&W') {
      this.eeprom = { ...this.ram };
      this.reply('OK\r\n');
      return;
    }
    if (cmd === 'ATZ') {
      this.ram = { ...this.eeprom };
      this.inAtMode = false;
      this.reply('OK\r\n');
      return;
    }
    if (cmd === 'ATO') {
      this.inAtMode = false;
      this.reply('OK\r\n');
      return;
    }
    this.reply('ERROR\r\n');
  }
}

describe('SikAtTransport', () => {
  it('reads firmware version and S-registers and always exits AT command mode', async () => {
    const port = new MockSikRadioPort();
    port.includeOkAfterDump = false; // Verify idle-gap dump termination too.
    const transport = new SikAtTransport(port, { guardTimeMs: 1, commandTimeoutMs: 250, idleEndMs: 20 });

    const cfg = await transport.readRadioConfig();
    expect(cfg.version).toBe('SiK 2.2 on HM-TRP');
    expect(cfg.settings).toEqual(BASE_SETTINGS);
    expect(port.inAtMode).toBe(false);
    expect(transport.isInCommandMode).toBe(false);
    expect(port.commands.at(-1)).toBe('ATO\r');
  });

  it('applies validated config, verifies readback, saves with AT&W, and exits with ATO', async () => {
    const port = new MockSikRadioPort();
    const transport = new SikAtTransport(port, { guardTimeMs: 1, commandTimeoutMs: 250, idleEndMs: 20 });
    const next: SikSettings = { ...BASE_SETTINGS, netId: 42 };

    const result = await transport.applyRadioConfig(BASE_SETTINGS, next, {
      remote: next,
      operatorConfirmed: true,
    });

    expect(result.applied).toBe(true);
    expect(result.saved).toBe(true);
    expect(result.rebooted).toBe(false);
    expect(result.exitedCommandMode).toBe(true);
    expect(result.rollbackRequired).toBe(false);
    expect(result.commandsSent).toEqual(['ATS3=42', 'AT&W']);
    expect(port.eeprom.netId).toBe(42);
    expect(port.inAtMode).toBe(false);
    expect(port.commands.at(-1)).toBe('ATO\r');
  });

  it('blocks AT&W and returns rollback recovery details on readback mismatch while still sending ATO', async () => {
    const port = new MockSikRadioPort();
    port.corruptReadbackNetId = 9; // Simulated mismatch on ATI5 readback.
    const transport = new SikAtTransport(port, { guardTimeMs: 1, commandTimeoutMs: 250, idleEndMs: 20 });
    const next: SikSettings = { ...BASE_SETTINGS, netId: 42 };

    const result = await transport.applyRadioConfig(BASE_SETTINGS, next, {
      remote: next,
      operatorConfirmed: true,
    });

    expect(result.applied).toBe(false);
    expect(result.saved).toBe(false);
    expect(result.rollbackRequired).toBe(true);
    expect(result.exitedCommandMode).toBe(true);
    expect(result.mismatches).toEqual([{ field: 'netId', expected: 42, actual: 9 }]);
    expect(result.recovery?.unsavedRamChanges).toBe(true);
    expect(result.recovery?.revertCommands).toEqual(['ATS3=25']);
    expect(port.commands).not.toContain('AT&W\r');
    expect(port.eeprom.netId).toBe(25); // EEPROM untouched
    expect(port.inAtMode).toBe(false);
    expect(port.commands.at(-1)).toBe('ATO\r');
  });

  it('rejects incompatible endpoints or unconfirmed saves without entering command mode', async () => {
    const port = new MockSikRadioPort();
    const transport = new SikAtTransport(port, { guardTimeMs: 1, commandTimeoutMs: 250, idleEndMs: 20 });
    const next: SikSettings = { ...BASE_SETTINGS, netId: 42 };

    const mismatched = await transport.applyRadioConfig(BASE_SETTINGS, next, {
      remote: BASE_SETTINGS, // Remote still on netId 25!
      operatorConfirmed: true,
    });
    expect(mismatched.applied).toBe(false);
    expect(mismatched.gate.outcome).toBe('blocked');
    expect(port.commands).toHaveLength(0);

    const unconfirmed = await transport.applyRadioConfig(BASE_SETTINGS, next, {
      remote: next,
      operatorConfirmed: false,
    });
    expect(unconfirmed.applied).toBe(false);
    expect(unconfirmed.gate.outcome).toBe('blocked');
    expect(port.commands).toHaveLength(0);
  });

  it('fails clearly when +++ entry does not return OK', async () => {
    const port = new MockSikRadioPort();
    port.ignorePlusPlusPlus = true;
    const transport = new SikAtTransport(port, { guardTimeMs: 1, commandTimeoutMs: 60, idleEndMs: 20 });

    await expect(transport.readRadioConfig()).rejects.toMatchObject({ code: 'TIMEOUT' });
    expect(transport.isInCommandMode).toBe(false);
  });
});
