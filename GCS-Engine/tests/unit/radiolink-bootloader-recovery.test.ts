import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  fetchOfficialPx4Bootloader,
  getBootloaderRecoveryTarget,
  inspectBootloaderImage,
  listBootloaderRecoveryTargets,
  validateBoardGeometry,
  verifyRadioLinkHc32BootloaderFile,
} from '../../src/services/firmware-flash/bootloader-recovery.js';
import {
  assertUsbFirmwareTarget,
  radioLinkIdentity,
  usbFirmwareModel,
} from '../../src/services/firmware-flash/compatibility.js';
import { Recovery } from '../../src/api/recovery.js';
import type { GcsBackendApi } from '../../src/api/index.js';
import manifest from '../../src/services/firmware-flash/radiolink-bootloaders.json' with { type: 'json' };
import releasesManifest from '../../src/services/firmware-flash/radiolink-releases.json' with { type: 'json' };

const sha256 = (b: Buffer) => createHash('sha256').update(b).digest('hex');

function makeCrossRaceProBootloader(opts: {
  size?: number;
  sp?: number;
  reset?: number;
  board?: string;
  mcuSig?: string;
  appBase?: number;
} = {}) {
  const size = opts.size ?? 17648; // distinct from pinned 17652 B
  const buf = Buffer.alloc(size, 0x00);
  buf.writeUInt32LE(opts.sp ?? 0x20000600, 0);
  buf.writeUInt32LE(opts.reset ?? 0x080002e1, 4);
  buf.writeUInt32LE(0x47704770, 0x2e0);
  buf.writeUInt32LE(opts.appBase ?? 0x08060000, 0x350);
  const strings = [
    opts.mcuSig ?? 'STM32H743/753/750',
    'ArduPilot',
    '%BOARD%',
    opts.board ?? 'Crossrace-Pro',
  ].join('\0');
  buf.write(strings, 0x400, 'latin1');
  return buf;
}

function makeHc32Bootloader(opts: {
  size?: number;
  sp?: number;
  reset?: number;
  marker?: string;
  board?: string;
} = {}) {
  const size = opts.size ?? 29476;
  const buf = Buffer.alloc(size, 0x00);
  buf.writeUInt32LE(opts.sp ?? 0x1ffe0600, 0);
  buf.writeUInt32LE(opts.reset ?? 0x00000765, 4);
  buf.writeUInt32LE(0x47704770, 0x764);
  const strings = [opts.marker ?? 'HC32F4A0', '%BOARD%', opts.board ?? 'minipix-v2'].join('\0');
  buf.write(strings, 0x400, 'latin1');
  return buf;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('RadioLink separated STM32H743 and HC32F4A0 bootloader catalog', () => {
  it('separates all four supported RadioLink products by exact processor and memory geometry', () => {
    const rl = listBootloaderRecoveryTargets({ stack: 'radiolink' });
    expect(rl.map((t) => t.target).sort()).toEqual([
      'CrossFlight',
      'CrossFlight-CE',
      'CrossRace',
      'CrossRace-Pro',
    ]);

    const pro = getBootloaderRecoveryTarget('radiolink:crossrace-pro');
    expect(pro.mcu).toBe('STM32H743');
    expect(pro.mcuFamily).toBe('STM32H7');
    expect(pro.recoveryMethod).toBe('stm32-dfu');
    expect(pro.reviewStatus).toBe('reviewed');
    expect(pro.flashBytes).toBe(2 * 1024 * 1024);
    expect(pro.firstSector).toBe(131072);
    expect(pro.appOffset).toBe(393216); // 384 KiB (0x08060000)
    expect(pro.appMaxBytes).toBe(1703936);
    expect(pro.bootloaderUsbIds).toContain('1209:5741');
    expect(pro.bootloaderUsbIds).toContain('8836:1717');
    expect(pro.officialSource.downloadAvailable).toBe(true);
    expect(pro.officialSource.sha256).toBe(manifest.assets['CrossRace-Pro'].sha256);

    for (const id of ['radiolink:crossflight', 'radiolink:crossflight-ce', 'radiolink:crossrace'] as const) {
      const t = getBootloaderRecoveryTarget(id);
      expect(t.mcu).toBe('HC32F4A0');
      expect(t.mcuFamily).toBe('HC32F4A0');
      expect(t.recoveryMethod).toBe('vendor-utility');
      expect(t.bootloaderAddress).toBe(0x00000000);
      expect(t.firstSector).toBe(8192);
      expect(t.sectorCount).toBe(256);
      expect(t.bootloaderBytes).toBe(40960); // FLASH_USE_MAX_KB 40
      expect(t.appOffset).toBe(188416); // FLASH_BOOTLOADER_LOAD_KB 184
      expect(t.appMaxBytes).toBe(1908736);
      expect(t.officialSource.downloadAvailable).toBe(false);
    }
  });
});

describe('RadioLink STM32H743 (CrossRace Pro) validation and official fetch', () => {
  it('validates CrossRace Pro STM32H743 image and blocks HC32, foreign, and wrong RadioLink variants', () => {
    const okBin = makeCrossRaceProBootloader();
    const res = inspectBootloaderImage({
      targetId: 'radiolink:crossrace-pro',
      format: 'bin',
      mode: 'bootloader',
      sha256: sha256(okBin),
      base64: okBin.toString('base64'),
      flashBytes: 2 * 1024 * 1024,
      firstSector: 131072,
      sectorCount: 16,
      familyHint: 'STM32H7',
      dualBank: true,
    });
    expect(res.target).toBe('CrossRace-Pro');
    expect(res.appOffset).toBe(393216);
    expect(res.bootloaderUsbIds).toEqual(['1209:5741', '8836:1717']);

    // HC32F4A0 binary rejected for CrossRace Pro
    const hc32 = makeHc32Bootloader();
    expect(() =>
      inspectBootloaderImage({
        targetId: 'radiolink:crossrace-pro',
        format: 'bin',
        mode: 'bootloader',
        sha256: sha256(hc32),
        base64: hc32.toString('base64'),
      }),
    ).toThrow(/stack pointer|HC32/i);

    // Crossrace-H marker rejected
    const hVar = makeCrossRaceProBootloader({ board: 'Crossrace-H' });
    expect(() =>
      inspectBootloaderImage({
        targetId: 'radiolink:crossrace-pro',
        format: 'bin',
        mode: 'bootloader',
        sha256: sha256(hVar),
        base64: hVar.toString('base64'),
      }),
    ).toThrow(/Crossrace-H/i);

    // Plain Crossrace (non-Pro) STM32H7 marker rejected
    const plainRace = makeCrossRaceProBootloader({ board: 'Crossrace' });
    expect(() =>
      inspectBootloaderImage({
        targetId: 'radiolink:crossrace-pro',
        format: 'bin',
        mode: 'bootloader',
        sha256: sha256(plainRace),
        base64: plainRace.toString('base64'),
      }),
    ).toThrow(/non-Pro/i);

    // Wrong app base (0x08020000 instead of 0x08060000) rejected
    const wrongBase = makeCrossRaceProBootloader({ appBase: 0x08020000 });
    expect(() =>
      inspectBootloaderImage({
        targetId: 'radiolink:crossrace-pro',
        format: 'bin',
        mode: 'bootloader',
        sha256: sha256(wrongBase),
        base64: wrongBase.toString('base64'),
      }),
    ).toThrow(/0x8060000/);

    // PX4 bootloader rejected
    const px4 = makeCrossRaceProBootloader({ board: 'PX4 BL FMU v6C.x' });
    expect(() =>
      inspectBootloaderImage({
        targetId: 'radiolink:crossrace-pro',
        format: 'bin',
        mode: 'bootloader',
        sha256: sha256(px4),
        base64: px4.toString('base64'),
      }),
    ).toThrow(/non-RadioLink/i);

    // Exact official asset size with tampered SHA-256 rejected
    const tampered = makeCrossRaceProBootloader({ size: manifest.assets['CrossRace-Pro'].size });
    expect(() =>
      inspectBootloaderImage({
        targetId: 'radiolink:crossrace-pro',
        format: 'bin',
        mode: 'bootloader',
        sha256: sha256(tampered),
        base64: tampered.toString('base64'),
      }),
    ).toThrow(/SHA-256 differs/i);

    // Mismatched geometry rejected
    expect(() =>
      validateBoardGeometry(getBootloaderRecoveryTarget('radiolink:crossrace-pro'), {
        flashBytes: 1024 * 1024,
        firstSector: 16384,
        familyHint: 'STM32F4',
      }),
    ).toThrow(/Flash size mismatch/i);
  });

  it('pins CrossRace Pro official fetch to radiolinkW/ArduPilot-RL commit and blocks tampered bytes', async () => {
    const proMeta = manifest.assets['CrossRace-Pro'];
    const badBytes = makeCrossRaceProBootloader({ size: proMeta.size });
    const fetchSpy = vi.fn(async () => new Response(badBytes, { status: 200 }));
    vi.stubGlobal('fetch', fetchSpy);

    await expect(fetchOfficialPx4Bootloader({ targetId: 'radiolink:crossrace-pro' })).rejects.toThrow(
      /SHA-256 mismatch/i,
    );
    expect(fetchSpy).toHaveBeenCalledWith(
      `https://raw.githubusercontent.com/radiolinkW/ArduPilot-RL/${proMeta.commitSha}/${proMeta.assetPath}`,
      expect.objectContaining({ redirect: 'error' }),
    );
  });
});

describe('RadioLink HC32F4A0 separation, read-only verification, and minipix-v2 collision guard', () => {
  it('blocks HC32F4A0 targets from STM32 DFU inspection/fetch and rejects STM32/wrong-model files on read-only verify', async () => {
    await expect(fetchOfficialPx4Bootloader({ targetId: 'radiolink:crossflight' })).rejects.toThrow(
      /does not have a pinned/i,
    );
    expect(() =>
      inspectBootloaderImage({
        targetId: 'radiolink:crossflight',
        format: 'bin',
        mode: 'bootloader',
        sha256: 'a'.repeat(64),
        base64: makeHc32Bootloader().toString('base64'),
      }),
    ).toThrow(/HC32F4A0/);

    // STM32 binary rejected by HC32 verifier
    const stm32 = makeCrossRaceProBootloader();
    expect(() =>
      verifyRadioLinkHc32BootloaderFile({
        targetId: 'radiolink:crossflight',
        base64: stm32.toString('base64'),
      }),
    ).toThrow(/STM32/i);

    // CrossRace HC32 binary rejected for CrossFlight target
    const raceHc32 = makeHc32Bootloader({ board: 'Crossrace' });
    expect(() =>
      verifyRadioLinkHc32BootloaderFile({
        targetId: 'radiolink:crossflight',
        base64: raceHc32.toString('base64'),
      }),
    ).toThrow(/CrossRace/i);

    // CrossFlight HC32 binary rejected for CrossRace target
    const cfHc32 = makeHc32Bootloader({ board: 'minipix-v2' });
    expect(() =>
      verifyRadioLinkHc32BootloaderFile({
        targetId: 'radiolink:crossrace',
        base64: cfHc32.toString('base64'),
      }),
    ).toThrow(/Crossrace board marker/i);

    // Non-pinned SHA rejected
    expect(() =>
      verifyRadioLinkHc32BootloaderFile({
        targetId: 'radiolink:crossflight',
        base64: cfHc32.toString('base64'),
      }),
    ).toThrow(/does not match the pinned official/i);
  });

  it('never classifies minipix-v2-BL as upstream mini-pix and blocks generic ArduPilot installation', () => {
    const dev = {
      path: '/dev/ttyACM0',
      vendorId: '1209',
      productId: '5741',
      serialNumber: 'RL123456',
      friendlyName: 'ArduPilot minipix-v2-BL',
    };
    expect(usbFirmwareModel(dev)).toBe('CrossFlight');
    expect(radioLinkIdentity(dev)).toBe('CrossFlight');
    expect(() => assertUsbFirmwareTarget(dev, 3)).toThrow(/CrossFlight requires RadioLink/);
  });

  it('preserves CrossRace-Pro RadioLink lock via radioLinkModelHint on generic 1209:5741 port', async () => {
    const dev = {
      path: 'COM9',
      vendorId: '1209',
      productId: '5741',
      serialNumber: '3756335A3236',
      friendlyName: 'USB Serial Device (COM9)',
    };
    const usb = {
      suspend: vi.fn(async () => {}),
      resume: vi.fn(),
      releaseForFirmware: vi.fn(async () => {}),
      status: () => ({ ports: [], candidates: [], enabled: true, radios: false, error: '' }),
    };
    const identify = vi.fn(async () => ({
      boardId: 3,
      boardRev: 0,
      blRev: 5,
      flashSize: 1703936,
      crcVerified: false,
      radioLink: { usbModel: 'CrossRace-Pro', installedCrc: 0, blRev: 5 },
    }));
    const gcs = {
      vehicles: { listVehicles: () => [] },
      connections: { serialInUse: () => false, listSerialDevices: async () => [dev] },
      firmwareFlash: { identify },
    } as unknown as GcsBackendApi;
    const rec = new Recovery(usb as never);
    const { session } = (await rec.handle(gcs, 'POST begin', {
      port: dev.path,
      serial: dev.serialNumber,
      confirmBench: true,
      radioLinkModelHint: 'CrossRace-Pro',
    })) as { session: string };
    const probed = await rec.handle(gcs, 'POST probe', {
      session,
      port: dev.path,
      serial: dev.serialNumber,
      confirmBench: true,
    });
    expect(identify).toHaveBeenCalledWith('COM9', 'CrossRace-Pro');
    expect(probed).toMatchObject({ radioLink: { usbModel: 'CrossRace-Pro' } });
    rec.endSession();
  });
});

describe('RadioLink catalog preservation invariants (all four models)', () => {
  it('covers exactly the four models with bootloader/app regions that never overlap', async () => {
    const targets = await listBootloaderRecoveryTargets({ stack: 'radiolink' });
    expect(targets.map((t) => t.model).sort()).toEqual([
      'RadioLink CrossFlight',
      'RadioLink CrossFlight-CE',
      'RadioLink CrossRace',
      'RadioLink CrossRace Pro',
    ]);
    for (const target of targets) {
      // Recovery writes at most the bootloader region; the application slot (and any
      // reserved gap between them) is preserved by construction.
      expect(target.appOffset).toBeGreaterThanOrEqual(target.bootloaderBytes);
      expect(target.appOffset + (target.appMaxBytes ?? 0)).toBeLessThanOrEqual(target.flashBytes);
      expect(target.bootloaderUsbIds.length).toBeGreaterThan(0);
    }
  });

  it('pins every application release to its model capacity', async () => {
    const models = ['CrossFlight', 'CrossFlight-CE', 'CrossRace', 'CrossRace-Pro'] as const;
    const targets = await listBootloaderRecoveryTargets({ stack: 'radiolink' });
    const capacityByModel = new Map(
      targets.map((t) => [t.model.replace(/^RadioLink /, '').replace(/ /g, '-'), t.appMaxBytes ?? 0]),
    );
    for (const release of releasesManifest) {
      expect(models).toContain(release.model);
      expect(release.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(release.bytes).toBeGreaterThan(0);
      expect(release.bytes).toBeLessThanOrEqual(capacityByModel.get(release.model) ?? 0);
    }
    for (const model of models) {
      expect(releasesManifest.some((r) => r.model === model)).toBe(true);
    }
  });
});
