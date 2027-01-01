import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  bootloaderRecoveryTargets,
  fetchOfficialPx4Bootloader,
  getBootloaderRecoveryTarget,
  inspectBootloaderImage,
  isValidTargetSramPointer,
  listBootloaderRecoveryTargets,
  updateVehicleBootloader,
  validateBoardGeometry,
  validateBootloaderRecoveryApproval,
} from '../../src/services/firmware-flash/bootloader-recovery.js';
import { selectFirmwareAdapter } from '../../src/firmware/index.js';
import { Recovery } from '../../src/api/recovery.js';
import type { GcsBackendApi } from '../../src/api/index.js';

function makeSyntheticBootloader(opts: {
  size?: number;
  sp?: number;
  reset?: number;
  marker?: string;
  mcuSig?: string;
  blVersion?: string;
} = {}) {
  const size = opts.size ?? 46500; // non-1024-multiple synthetic size (distinct from pinned release size)
  const buf = Buffer.alloc(size, 0x00);
  buf.writeUInt32LE(opts.sp ?? 0x24001f62, 0); // Real PX4 v1.18.0 H7 SP alignment (ends in 0x2)
  buf.writeUInt32LE(opts.reset ?? 0x080002fd, 4);
  buf.writeUInt32LE(0x47704770, 0x2fc); // Thumb bx lr at reset handler
  const strings = [
    opts.blVersion ?? 'PX4BLv1.18.0g',
    opts.marker ?? 'PX4 BL FMU v6C.x',
    opts.mcuSig ?? 'STM32H7[4|5]x',
  ].join('\0');
  buf.write(strings, 0x400, 'latin1');
  return buf;
}

function makeIntelHex(records: Array<{ type: number; addr: number; data: Buffer }>): Buffer {
  const lines = records.map(({ type, addr, data }) => {
    const rec = Buffer.alloc(5 + data.length);
    rec[0] = data.length;
    rec.writeUInt16BE(addr, 1);
    rec[3] = type;
    data.copy(rec, 4);
    const sum = rec.subarray(0, -1).reduce((a, b) => (a + b) & 0xff, 0);
    rec[rec.length - 1] = (-sum) & 0xff;
    return ':' + rec.toString('hex').toUpperCase();
  });
  return Buffer.from(lines.join('\n') + '\n', 'ascii');
}

const sha256 = (b: Buffer) => createHash('sha256').update(b).digest('hex');

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('reviewed PX4 bootloader compatibility catalog', () => {
  it('contains unique, reviewed entries with complete memory layouts and recovery interfaces', () => {
    const ids = new Set<string>();
    const px4 = listBootloaderRecoveryTargets({ stack: 'px4' });
    expect(px4.length).toBeGreaterThanOrEqual(20);
    for (const t of bootloaderRecoveryTargets) {
      expect(ids.has(t.id), `duplicate id ${t.id}`).toBe(false);
      ids.add(t.id);
      expect(t.hardwareRevision.length).toBeGreaterThan(3);
      expect(t.flashBytes).toBeGreaterThan(0);
      expect(t.firstSector).toBeGreaterThan(0);
      expect(t.sectorCount).toBeGreaterThan(0);
      expect(t.appOffset).toBeGreaterThanOrEqual(t.bootloaderBytes > t.appOffset ? 0 : t.bootloaderBytes);
      expect(t.appMaxBytes).toBeGreaterThan(0);
      expect(t.recoveryInterfaces.length).toBeGreaterThan(0);
      expect(t.officialSource.docsUrl).toMatch(/^https:\/\//);
      if (t.recoveryMethod === 'stm32-dfu') {
        expect(t.sramRanges.length).toBeGreaterThan(0);
        expect(t.bootloaderAddress).toBe(0x08000000);
        expect(t.dfuUsbId).toBe('0483:df11');
      }
      if (t.officialSource.downloadAvailable) {
        expect(t.reviewStatus).toBe('reviewed');
        expect(t.officialSource.sha256).toMatch(/^[a-f0-9]{64}$/);
        expect(t.officialSource.assetSize).toBeGreaterThan(256);
        expect(t.officialSource.embeddedMarker).toBeTruthy();
        expect(t.officialSource.mcuSignature).toBeTruthy();
      }
    }
  });

  it('tracks accurate PX4 v1.18.0 USB bootloader IDs and Matek/Kakute quirks', () => {
    expect(getBootloaderRecoveryTarget('px4:kakuteh7').bootloaderUsbIds).toEqual(['3162:0050']);
    expect(getBootloaderRecoveryTarget('px4:kakuteh7').reservedTailBytes).toBe(131072);
    expect(getBootloaderRecoveryTarget('px4:matekh743').officialSource.embeddedMarker).toBe('Matek H743-slim');
    expect(getBootloaderRecoveryTarget('px4:matekh743-slim').officialSource.embeddedMarker).toBe('MatekH743');
    expect(getBootloaderRecoveryTarget('px4:matekh743-slim').bootloaderUsbIds).toEqual(['1209:1013']);
    expect(getBootloaderRecoveryTarget('px4:fmu-v5').officialSource.downloadAvailable).toBe(false);
    expect(getBootloaderRecoveryTarget('px4:fmu-v2').officialSource.downloadAvailable).toBe(false);
    for (const id of ['px4:cuav-7-nano', 'px4:cuav-x25-evo', 'px4:cuav-x25-super', 'px4:cuav-x25-mega']) {
      const t = getBootloaderRecoveryTarget(id);
      expect(t.officialSource.downloadAvailable).toBe(true);
      expect(t.bootloaderUsbIds).toEqual(['3163:004c']);
      expect(t.requiresRevisionConfirm).toBe(true);
    }
  });
});

describe('processor, geometry, SRAM, marker, and HEX validation', () => {
  it('accepts real PX4 v1.18.0 H7 SP alignment and blocks cross-family SRAM pointers', () => {
    const h7 = getBootloaderRecoveryTarget('px4:fmu-v6c');
    const f4 = getBootloaderRecoveryTarget('px4:fmu-v2');
    const f7 = getBootloaderRecoveryTarget('px4:fmu-v5');

    expect(isValidTargetSramPointer(0x24001f62, h7)).toBe(true);
    expect(isValidTargetSramPointer(0x24001f63, h7)).toBe(false); // odd SP rejected
    expect(isValidTargetSramPointer(0x24001f62, f4)).toBe(false); // H7 AXI SRAM rejected on F427
    expect(isValidTargetSramPointer(0x24001f62, f7)).toBe(false); // H7 AXI SRAM rejected on F765
    expect(isValidTargetSramPointer(0x30001000, f4)).toBe(false); // H7 SRAM1 rejected on F427
    expect(isValidTargetSramPointer(0x20020000, f4)).toBe(true);
    expect(isValidTargetSramPointer(0x20080000, f4)).toBe(false); // exceeds F427 192 KiB SRAM
    expect(isValidTargetSramPointer(0x20080000, f7)).toBe(true); // within F765 512 KiB SRAM
  });

  it('validates matching PX4 bootloader image and rejects wrong target, foreign firmware, or wrong geometry', () => {
    const bin = makeSyntheticBootloader();
    const ok = inspectBootloaderImage({
      targetId: 'px4:fmu-v6c',
      format: 'bin',
      mode: 'bootloader',
      sha256: sha256(bin),
      base64: bin.toString('base64'),
      flashBytes: 2 * 1024 * 1024,
      firstSector: 131072,
      sectorCount: 16,
      familyHint: 'STM32H7',
      dualBank: true,
    });
    expect(ok.target).toBe('px4_fmu-v6c_bootloader');
    expect(ok.stackPointer).toBe('0x24001f62');
    expect(ok.sectorsCovered).toBe(1);
    expect(ok.eraseEndAddress).toBe(0x08020000);

    // Wrong marker (v6X binary fed as v6C)
    const v6x = makeSyntheticBootloader({ marker: 'PX4 BL FMU v6X.x' });
    expect(() =>
      inspectBootloaderImage({
        targetId: 'px4:fmu-v6c',
        format: 'bin',
        mode: 'bootloader',
        sha256: sha256(v6x),
        base64: v6x.toString('base64'),
      }),
    ).toThrow(/marker mismatch/i);

    // Wrong MCU family geometry
    expect(() =>
      validateBoardGeometry(getBootloaderRecoveryTarget('px4:fmu-v6c'), {
        flashBytes: 2 * 1024 * 1024,
        firstSector: 131072,
        familyHint: 'STM32F7',
      }),
    ).toThrow(/Processor family mismatch/i);

    // Foreign Betaflight firmware rejected
    const bf = makeSyntheticBootloader({ marker: 'Betaflight\0' });
    expect(() =>
      inspectBootloaderImage({
        targetId: 'px4:fmu-v6c',
        format: 'bin',
        mode: 'bootloader',
        sha256: sha256(bf),
        base64: bf.toString('base64'),
      }),
    ).toThrow(/non-PX4/i);

    // Exact official asset size with wrong SHA-256 rejected
    const v6c = getBootloaderRecoveryTarget('px4:fmu-v6c');
    const tampered = makeSyntheticBootloader({ size: v6c.officialSource.assetSize });
    expect(() =>
      inspectBootloaderImage({
        targetId: 'px4:fmu-v6c',
        format: 'bin',
        mode: 'bootloader',
        sha256: sha256(tampered),
        base64: tampered.toString('base64'),
      }),
    ).toThrow(/SHA-256 differs/i);
  });

  it('rejects Intel HEX targeting option bytes or containing overlapping records', () => {
    const optBytes = makeIntelHex([
      { type: 4, addr: 0, data: Buffer.from([0x1f, 0xff]) }, // 0x1FFFxxxx option bytes
      { type: 0, addr: 0xc000, data: Buffer.alloc(16, 0xaa) },
      { type: 1, addr: 0, data: Buffer.alloc(0) },
    ]);
    expect(() =>
      inspectBootloaderImage({
        targetId: 'px4:fmu-v6c',
        format: 'hex',
        mode: 'bootloader',
        sha256: sha256(optBytes),
        base64: optBytes.toString('base64'),
      }),
    ).toThrow(/Option bytes|outside STM32/i);

    const overlap = makeIntelHex([
      { type: 4, addr: 0, data: Buffer.from([0x08, 0x00]) },
      { type: 0, addr: 0x0000, data: Buffer.alloc(16, 0x11) },
      { type: 0, addr: 0x0008, data: Buffer.alloc(16, 0x22) },
      { type: 1, addr: 0, data: Buffer.alloc(0) },
    ]);
    expect(() =>
      inspectBootloaderImage({
        targetId: 'px4:fmu-v6c',
        format: 'hex',
        mode: 'bootloader',
        sha256: sha256(overlap),
        base64: overlap.toString('base64'),
      }),
    ).toThrow(/overlapping/i);
  });

  it('requires revision confirmation and blocks non-missing/non-damaged states on approval', () => {
    const target = getBootloaderRecoveryTarget('px4:fmu-v6c');
    expect(() =>
      validateBootloaderRecoveryApproval({
        mode: 'bootloader',
        targetId: target.id,
        stack: 'px4',
        target: target.target,
        sha256: target.officialSource.sha256!,
        serial: '3756335A3236',
        backupHash: 'a'.repeat(64),
        state: 'missing',
        flashBytes: target.flashBytes,
        firstSector: target.firstSector,
        confirmModel: true,
        confirmBootloader: true,
      }),
    ).toThrow(/revision confirmation/i);
  });
});

describe('official PX4 bootloader fetch and recovery session gating', () => {
  it('enforces redirect host, exact size, and pinned SHA-256 on official download', async () => {
    const target = getBootloaderRecoveryTarget('px4:fmu-v6c');

    // Reject untrusted redirect host
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 302, headers: { location: 'https://evil.example/bl.bin' } })),
    );
    await expect(fetchOfficialPx4Bootloader({ targetId: target.id })).rejects.toThrow(/host/i);

    // Reject checksum mismatch even from release-assets host
    const wrongBytes = makeSyntheticBootloader({ size: target.officialSource.assetSize });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL) => {
        if (String(url).startsWith('https://github.com/')) {
          return new Response(null, {
            status: 302,
            headers: { location: 'https://release-assets.githubusercontent.com/test/px4_fmu-v6c_bootloader.bin' },
          });
        }
        return new Response(wrongBytes, { status: 200 });
      }),
    );
    await expect(fetchOfficialPx4Bootloader({ targetId: target.id })).rejects.toThrow(/SHA-256 mismatch/i);

    // Reject legacy target without pinned release asset
    await expect(fetchOfficialPx4Bootloader({ targetId: 'px4:fmu-v5' })).rejects.toThrow(/does not have a pinned/i);
  });

  it('blocks blocked/bootloader-present states in fpv-begin and calls expectRestart for verified PX4 recovery', async () => {
    const expectRestart = vi.fn();
    const usb = { suspend: vi.fn(), resume: vi.fn(), releaseForFirmware: vi.fn(), status: () => ({ ports: [] }), expectRestart };
    const gcs = {
      vehicles: { listVehicles: () => [] },
      connections: { listLinks: () => [] },
    } as unknown as GcsBackendApi;
    const rec = new Recovery(usb as never);
    const target = getBootloaderRecoveryTarget('px4:fmu-v6c');

    const baseApproval = {
      mode: 'bootloader' as const,
      targetId: target.id,
      stack: 'px4' as const,
      target: target.target,
      sha256: target.officialSource.sha256!,
      serial: '3756335A3236',
      backupHash: 'b'.repeat(64),
      flashBytes: target.flashBytes,
      firstSector: target.firstSector,
      sectorCount: 16,
      familyHint: 'STM32H7' as const,
      dualBank: false,
      confirmModel: true as const,
      confirmRevision: true as const,
      confirmBootloader: true as const,
    };

    // Blocked / bootloader-present rejected by schema
    await expect(
      rec.handle(gcs, 'POST fpv-begin', { writing: true, confirmBench: true, recovery: { ...baseApproval, state: 'blocked' } }),
    ).rejects.toThrow();
    await expect(
      rec.handle(gcs, 'POST fpv-begin', { writing: true, confirmBench: true, recovery: { ...baseApproval, state: 'bootloader-present' } }),
    ).rejects.toThrow();

    // Valid missing PX4 recovery session -> check -> end calls expectRestart
    const { session } = (await rec.handle(gcs, 'POST fpv-begin', {
      writing: true,
      confirmBench: true,
      recovery: { ...baseApproval, state: 'missing' },
    })) as { session: string };
    await rec.handle(gcs, 'POST fpv-check', { session, recovery: { ...baseApproval, state: 'missing' } });
    await rec.handle(gcs, 'POST fpv-end', { session, verifiedSerial: baseApproval.serial });
    expect(expectRestart).toHaveBeenCalledWith(baseApproval.serial);
  });
});

describe('ArduPilot bootloader update over MAVLink (MAV_CMD_FLASH_BOOTLOADER)', () => {
  const auth = { authorized: true as const, actor: 'ops' };
  const connected = {
    connectionStatus: 'connected',
    armed: false,
    identity: { trusted: true, autopilotCode: 3 },
  };
  function fakeGcs(vehicle: Record<string, unknown>, send = vi.fn()) {
    return {
      gcs: {
        vehicles: { getVehicle: () => vehicle },
        commands: { sendCommand: send },
      } as unknown as GcsBackendApi,
      send,
    };
  }

  it('only advertises the MAVLink bootloader update for ArduPilot with the param5 magic number', () => {
    const apm = selectFirmwareAdapter(3).getBootloaderUpdateSpec();
    expect(apm.supported).toBe(true);
    expect(apm.command).toBe(42650);
    expect(apm.params[4]).toBe(290876);
    expect(selectFirmwareAdapter(12).getBootloaderUpdateSpec().supported).toBe(false);
    expect(selectFirmwareAdapter(0).getBootloaderUpdateSpec().supported).toBe(false);
  });

  it('rejects untrusted, armed, disconnected and non-ArduPilot vehicles before sending', async () => {
    const untrusted = fakeGcs({ ...connected, identity: { ...connected.identity, trusted: false } });
    await expect(updateVehicleBootloader(untrusted.gcs, 'v:1:1', auth)).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    const armed = fakeGcs({ ...connected, armed: true });
    await expect(updateVehicleBootloader(armed.gcs, 'v:1:1', auth)).rejects.toMatchObject({ code: 'PRECONDITION_FAILED' });
    const offline = fakeGcs({ ...connected, connectionStatus: 'disconnected' });
    await expect(updateVehicleBootloader(offline.gcs, 'v:1:1', auth)).rejects.toMatchObject({ code: 'PRECONDITION_FAILED' });
    const px4 = fakeGcs({ ...connected, identity: { ...connected.identity, autopilotCode: 12 } });
    await expect(updateVehicleBootloader(px4.gcs, 'v:1:1', auth)).rejects.toMatchObject({ code: 'UNSUPPORTED' });
    expect(untrusted.send).not.toHaveBeenCalled();
    expect(armed.send).not.toHaveBeenCalled();
    expect(offline.send).not.toHaveBeenCalled();
    expect(px4.send).not.toHaveBeenCalled();
  });

  it('sends MAV_CMD_FLASH_BOOTLOADER with param5=290876 and reports acknowledgement', async () => {
    const send = vi.fn(async () => ({ accepted: true, resultCode: 0, resultName: 'ACCEPTED' }));
    const { gcs } = fakeGcs(connected, send);
    const result = await updateVehicleBootloader(gcs, 'v:1:1', auth);
    expect(send).toHaveBeenCalledWith(
      'v:1:1',
      { command: 42650, params: [0, 0, 0, 0, 290876, 0, 0], timeoutMs: 8000 },
      auth,
    );
    expect(result.acknowledged).toBe(true);
    expect(result.fallbackRequired).toBe(false);
    expect(result.firmwareFamily).toBe('ardupilot');
  });

  it('flags fallback on rejection and tolerates a reboot-induced link drop', async () => {
    const rejected = fakeGcs(connected, vi.fn(async () => ({ accepted: false, resultCode: 4, resultName: 'FAILED' })));
    const rejection = await updateVehicleBootloader(rejected.gcs, 'v:1:1', auth);
    expect(rejection.acknowledged).toBe(false);
    expect(rejection.fallbackRequired).toBe(true);
    expect(rejection.reason).toContain('FAILED');

    const reset = fakeGcs(connected, vi.fn(async () => {
      throw Error('command timeout waiting for ACK');
    }));
    const dropped = await updateVehicleBootloader(reset.gcs, 'v:1:1', auth);
    expect(dropped.acknowledged).toBe(false);
    expect(dropped.fallbackRequired).toBe(false);
    expect(dropped.reason).toMatch(/restart/i);
  });
});
