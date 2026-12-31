import { describe, expect, it, vi } from 'vitest';
import {
  getBlockedRecoveryBoards,
  getHardwareBoardById,
  getHardwareDbSummary,
  hardwareCompatibilityDb,
  listHardwareBoards,
} from '../../src/services/firmware-flash/hardware-db.js';
import {
  blockedRecoveryBoards,
  inavTargetIdentity,
  recoveryImage,
  recoveryImages,
} from '../../src/services/firmware-flash/dfu-recovery.js';
import { fpvFirmware } from '../../src/api/fpvFirmware.js';
import { Recovery } from '../../src/api/recovery.js';
import type { GcsBackendApi } from '../../src/api/index.js';

const REQUIRED_MANUFACTURERS = [
  'CubePilot',
  'Holybro',
  'CUAV',
  'Matek',
  'SpeedyBee',
  'iFlight',
  'Foxeer',
  'HGLRC',
  'Flywoo',
  'Diatone',
];

describe('hardware compatibility database', () => {
  it('includes the FMUv2-v4pro PX4 reference boards and expanded Betaflight coverage (tasks 018/019)', () => {
    expect(getHardwareBoardById('px4:fmu-v2')?.targets.px4).toMatchObject({ target: 'px4_fmu-v2', boardId: 9 });
    expect(getHardwareBoardById('px4:fmu-v3')?.targets.px4).toMatchObject({ target: 'px4_fmu-v3', boardId: 9 });
    expect(getHardwareBoardById('px4:fmu-v4')?.targets.px4).toMatchObject({ target: 'px4_fmu-v4', boardId: 11 });
    expect(getHardwareBoardById('px4:fmu-v4pro')?.targets.px4).toMatchObject({ target: 'px4_fmu-v4pro', boardId: 13 });
    expect(hardwareCompatibilityDb.processors['STM32F469']).toMatchObject({ flashBytes: 2097152, firstSector: 32768 });
    expect(getHardwareBoardById('px4:fmu-v4pro')?.processor).toBe('STM32F469');
    const bfBoards = listHardwareBoards({ stack: 'betaflight' });
    expect(bfBoards.length).toBeGreaterThanOrEqual(20);
    for (const b of bfBoards) {
      expect(b.targets.betaflight?.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(b.targets.betaflight?.manufacturer).toHaveLength(4);
    }
    expect(getHardwareBoardById('happymodel:crazybee-f4fr')?.targets.betaflight).toMatchObject({
      target: 'CRAZYBEEF4FR', manufacturer: 'HAMO', mcu: 'STM32F411',
    });
    expect(getHardwareBoardById('happymodel:crazybee-f4sx1280')?.targets.betaflight).toMatchObject({
      target: 'CRAZYBEEF4SX1280', manufacturer: 'HAMO',
    });
    expect(hardwareCompatibilityDb.processors['STM32F411']).toMatchObject({ flashBytes: 524288, firstSector: 16384 });
  });

  it('covers all 10 target manufacturers with verified metadata', () => {
    const summary = getHardwareDbSummary();
    expect(summary.totalBoards).toBeGreaterThanOrEqual(80);
    expect(summary.supportedBoards).toBeGreaterThanOrEqual(75);
    expect(summary.blockedBoards).toBeGreaterThanOrEqual(3);

    for (const mfr of REQUIRED_MANUFACTURERS) {
      const boards = listHardwareBoards({ manufacturer: mfr });
      expect(boards.length, `expected boards for ${mfr}`).toBeGreaterThanOrEqual(2);
      for (const b of boards) {
        expect(b.revisions.length).toBeGreaterThan(0);
        expect(b.docsUrl).toMatch(/^https:\/\//);
        expect(b.bootloader.note.length).toBeGreaterThan(5);
      }
    }
  });

  it('keeps supported processors spanning F4, F7, and H7 and excludes blocked hardware from recoveryImages', () => {
    const cpus = new Set(recoveryImages.map((r) => r.cpu));
    for (const expected of [
      'STM32F405',
      'STM32F427',
      'STM32F722',
      'STM32F745',
      'STM32F765',
      'STM32F767',
      'STM32F777',
      'STM32H743',
      'STM32H757',
    ]) {
      expect(cpus.has(expected as never), `expected CPU ${expected}`).toBe(true);
    }

    const blockedIds = getBlockedRecoveryBoards().map((b) => b.id);
    expect(blockedIds).toContain('cubepilot:cube-red');
    expect(blockedIds).toContain('matek:h7a3');
    expect(blockedIds).toContain('iflight:blitz-atf435');

    for (const b of blockedRecoveryBoards) {
      expect(recoveryImages.some((r) => r.model === b.model)).toBe(false);
      expect(() =>
        recoveryImage({
          model: b.model,
          stack: 'inav',
          target: 'ANY',
          sha256: 'a'.repeat(64),
          flashBytes: b.flashBytes,
          firstSector: b.firstSector,
        }),
      ).toThrow(/blocked/i);
    }
  });

  it('prevents cross-family or mismatched layout lookups in recoveryImage', () => {
    const orange = getHardwareBoardById('cubepilot:cube-orange')!;
    const copter = orange.targets.ardupilot!.families[0]!;
    const found = recoveryImage({
      model: orange.model,
      stack: 'ardupilot',
      target: orange.targets.ardupilot!.target,
      sha256: copter.sha256,
      flashBytes: orange.flashBytes,
      firstSector: orange.firstSector,
    });
    expect(found.cpu).toBe('STM32H743');
    expect(found.boardId).toBe(140);

    // Wrong flash size rejected
    expect(() =>
      recoveryImage({
        model: orange.model,
        stack: 'ardupilot',
        target: orange.targets.ardupilot!.target,
        sha256: copter.sha256,
        flashBytes: 1048576,
        firstSector: orange.firstSector,
      }),
    ).toThrow(/No reviewed recovery image/i);

    // Verify IFLIGHT_BLITZ_F7_PRO is strictly F722 (512 KiB), distinct from BlitzF745 (F745, 1 MiB)
    const blitzPro = getHardwareBoardById('iflight:blitz-f7-pro')!;
    const blitz745 = getHardwareBoardById('iflight:blitz-f745')!;
    expect(blitzPro.processor).toBe('STM32F722');
    expect(blitzPro.flashBytes).toBe(524288);
    expect(blitz745.processor).toBe('STM32F745');
    expect(blitz745.flashBytes).toBe(1048576);
  });

  it('returns profiles, blockedBoards, and summary from fpvFirmware({ recovery: true })', async () => {
    const res = (await fpvFirmware({ recovery: true }, false)) as {
      profiles: typeof recoveryImages;
      blockedBoards: typeof blockedRecoveryBoards;
      summary: ReturnType<typeof getHardwareDbSummary>;
    };
    expect(res.profiles.length).toBe(recoveryImages.length);
    expect(res.blockedBoards.length).toBe(blockedRecoveryBoards.length);
    expect(res.summary.totalBoards).toBe(hardwareCompatibilityDb.boards.length);
  });

  it('enforces explicit revision confirmation on fpv-begin for boards requiring it', async () => {
    const usb = {
      suspend: vi.fn(async () => {}),
      resume: vi.fn(),
      releaseForFirmware: vi.fn(async () => {}),
      status: () => ({ ports: [] }),
      expectRestart: vi.fn(),
    };
    const gcs = {
      vehicles: { listVehicles: () => [] },
      connections: { listLinks: () => [] },
    } as unknown as GcsBackendApi;
    const rec = new Recovery(usb as never);

    const kakuteH7 = recoveryImages.find((r) => r.model === 'Kakute H7' && r.stack === 'inav')!;
    expect(kakuteH7.requiresRevisionConfirm).toBe(true);
    const baseApproval = {
      model: kakuteH7.model,
      stack: kakuteH7.stack,
      target: kakuteH7.target,
      sha256: kakuteH7.sha256,
      flashBytes: kakuteH7.flashBytes,
      firstSector: kakuteH7.firstSector,
      serial: '3756335A3236',
      backupHash: 'c'.repeat(64),
      state: 'blank' as const,
      confirmModel: true as const,
    };

    // Missing confirmRevision MUST fail
    await expect(
      rec.handle(gcs, 'POST fpv-begin', { writing: true, confirmBench: true, recovery: baseApproval }),
    ).rejects.toThrow(/revision confirmation/i);

    // With confirmRevision MUST succeed
    const { session } = (await rec.handle(gcs, 'POST fpv-begin', {
      writing: true,
      confirmBench: true,
      recovery: { ...baseApproval, confirmRevision: true, revision: kakuteH7.revisions[0] },
    })) as { session: string };
    await rec.handle(gcs, 'POST fpv-check', {
      session,
      recovery: { ...baseApproval, confirmRevision: true, revision: kakuteH7.revisions[0] },
    });
    await rec.handle(gcs, 'POST fpv-end', { session, verifiedSerial: baseApproval.serial });
    expect(usb.resume).toHaveBeenCalled();

    // Board with requiresRevisionConfirm=false (Durandal V1) does not require confirmRevision
    const durandal = recoveryImages.find((r) => r.model === 'Durandal V1' && r.stack === 'ardupilot')!;
    expect(durandal.requiresRevisionConfirm).toBe(false);
    const dRes = (await rec.handle(gcs, 'POST fpv-begin', {
      writing: true,
      confirmBench: true,
      recovery: {
        model: durandal.model,
        stack: durandal.stack,
        target: durandal.target,
        sha256: durandal.sha256,
        flashBytes: durandal.flashBytes,
        firstSector: durandal.firstSector,
        serial: '3756335A3236',
        backupHash: 'd'.repeat(64),
        state: 'blank',
        confirmModel: true,
        confirmBootloader: true,
      },
    })) as { session: string };
    await rec.handle(gcs, 'POST fpv-end', { session: dRes.session });
  });
});

describe('INAV board identifiers from official target definitions', () => {
  it('records TARGET_BOARD_IDENTIFIER for most INAV targets and threads it into recovery images', () => {
    const inavBoards = hardwareCompatibilityDb.boards.filter((b) => b.targets.inav);
    const withId = inavBoards.filter((b) => b.targets.inav?.boardIdentifier);
    expect(withId.length).toBeGreaterThanOrEqual(40);
    for (const board of withId) {
      expect(board.targets.inav?.boardIdentifier).toMatch(/^[A-Z0-9]{4}$/);
    }
    expect(inavTargetIdentity('MATEKF405TE')).toEqual({ boardIdentifier: 'MF4T', manufacturer: 'Matek' });
    const image = recoveryImages.find((r) => r.stack === 'inav' && r.target === 'MATEKF405TE');
    expect(image?.boardIdentifier).toBe('MF4T');
    expect(image?.manufacturer).toBe('Matek');
    expect(inavTargetIdentity('NOSUCHTARGET')).toEqual({});
  });
});
