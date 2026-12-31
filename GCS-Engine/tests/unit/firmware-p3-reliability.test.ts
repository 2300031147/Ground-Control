import { describe, expect, it, vi } from 'vitest';
import {
  describeOfflinePackageConflict,
  evaluateBackupHardwareIdentity,
  findOfflinePackageConflicts,
  offlinePackageIdentityKey,
} from '../../src/services/firmware-flash/compatibility.js';
import {
  checkBoardRevisionRequirement,
  getHardwareBoardByTarget,
  getHardwareBoardsByBoardId,
  hardwareCompatibilityDb,
  listBoardAvailableVersions,
  listBoardInstallationMethods,
} from '../../src/services/firmware-flash/hardware-db.js';
import {
  compatibilityDashboardRows,
} from '../../src/services/firmware-flash/compatibility-dashboard.js';
import {
  downgradeWarning,
  isDowngradeFromReviewed,
  normalizeHistoricalReleaseMetadata,
} from '../../src/services/firmware-flash/catalog-history.js';
import {
  FirmwareInstallSessionService,
  firmwareInstallRecoveryGuidance,
  type FirmwareInstallSessionRecord,
  type FirmwareInstallSessionRepository,
  type FirmwareInstallSessionView,
} from '../../src/services/firmware-flash/install-sessions.js';

function inMemorySessionRepo(): FirmwareInstallSessionRepository & {
  store: Map<string, FirmwareInstallSessionView>;
} {
  const store = new Map<string, FirmwareInstallSessionView>();
  return {
    store,
    saveFirmwareInstallSession(rec) {
      store.set(rec.sessionId, { ...rec });
    },
    updateFirmwareInstallSession(sessionId, patch) {
      const cur = store.get(sessionId);
      if (!cur) throw new Error(`missing ${sessionId}`);
      store.set(sessionId, { ...cur, ...patch });
    },
    getFirmwareInstallSession(sessionId) {
      const rec = store.get(sessionId);
      return rec ? ({ ...rec } as FirmwareInstallSessionRecord) : null;
    },
    listFirmwareInstallSessions(opts) {
      return [...store.values()]
        .filter((r) => !opts?.incompleteOnly || !['completed-verified', 'failed-before-erase', 'cleared'].includes(r.phase))
        .map((r) => ({ ...r }) as FirmwareInstallSessionRecord);
    },
    deleteFirmwareInstallSession(sessionId) {
      store.delete(sessionId);
    },
  };
}

describe('Task 010 offline package conflict detection', () => {
  const sha = 'a'.repeat(64);
  it('preserves records sharing SHA-256 with conflicting metadata and reports exact fields', () => {
    const a = {
      packageId: 'pkg-a', sha256: sha, stack: 'ardupilot', target: 'Pixhawk4', version: '4.7.0',
      manufacturer: 'Holybro', boardId: 50,
    };
    const b = {
      packageId: 'pkg-b', sha256: sha, stack: 'ardupilot', target: 'Pixhawk4', version: '4.6.0',
      manufacturer: 'CUAV', boardId: 50,
    };
    expect(offlinePackageIdentityKey(a)).not.toBe(offlinePackageIdentityKey(b));
    const groups = findOfflinePackageConflicts([a, b]);
    expect(groups).toHaveLength(1);
    expect(groups[0]!.records).toHaveLength(2);
    expect(groups[0]!.conflictingFields).toEqual(['version', 'manufacturer']);
    const desc = describeOfflinePackageConflict([a, b]);
    expect(desc.conflictingFields).toEqual(['version', 'manufacturer']);
    expect(desc.summary).toContain('pkg-a');
    expect(desc.summary).toContain('pkg-b');
  });

  it('does not flag true metadata duplicates', () => {
    const a = { packageId: 'pkg-1', sha256: sha, stack: 'ardupilot', target: 'Pixhawk4', version: '4.7.0' };
    const b = { packageId: 'pkg-2', sha256: sha, stack: 'ardupilot', target: 'pixhawk4', version: '4.7.0' };
    expect(findOfflinePackageConflicts([a, b])).toEqual([]);
  });
});

describe('Task 015 persisted reboot outcomes & Task 024 USB identity transition wiring', () => {
  it('persists bootRequested/bootAcknowledged/rebootOutcome/bootError on setPhase and reflects them in guidance', () => {
    const repo = inMemorySessionRepo();
    const svc = new FirmwareInstallSessionService(repo, () => 1000);
    const rec = svc.begin({
      kind: 'serial',
      stack: 'ardupilot',
      target: 'Pixhawk4',
      boardId: 50,
      controllerSerial: 'BL-1',
      firmwareSha256: 'b'.repeat(64),
      firmwareVersion: '4.7.3',
    });

    svc.setPhase(rec.sessionId, 'restart-requested', {
      verificationStatus: 'flash-readback-verified',
      bootRequested: true,
      bootAcknowledged: false,
      rebootOutcome: 'requested',
      bootError: 'port disappeared before ACK',
    });
    const stored = repo.store.get(rec.sessionId)!;
    expect(stored.bootRequested).toBe(true);
    expect(stored.bootAcknowledged).toBe(false);
    expect(stored.rebootOutcome).toBe('requested');
    expect(stored.bootError).toBe('port disappeared before ACK');
    expect(firmwareInstallRecoveryGuidance(stored)).toMatch(/did not acknowledge before disconnect/i);

    svc.setPhase(rec.sessionId, 'restart-requested', {
      bootRequested: true,
      bootAcknowledged: true,
      rebootOutcome: 'acknowledged',
    });
    expect(firmwareInstallRecoveryGuidance(repo.store.get(rec.sessionId)!)).toMatch(/acknowledged before disconnect/i);

    svc.setPhase(rec.sessionId, 'restart-requested', {
      bootRequested: false,
      bootAcknowledged: false,
      rebootOutcome: 'failed',
      bootError: 'write EIO',
    });
    expect(firmwareInstallRecoveryGuidance(repo.store.get(rec.sessionId)!)).toMatch(/could not be sent \(write EIO\)/i);
  });

  it('qualifies USB identity transitions through install sessions and persists verified aliases', () => {
    const repo = inMemorySessionRepo();
    const svc = new FirmwareInstallSessionService(repo, () => 2000);
    const rec = svc.begin({
      kind: 'serial',
      stack: 'ardupilot',
      target: 'Pixhawk4',
      boardId: 50,
      controllerSerial: 'BL-ORIG',
      firmwareSha256: 'c'.repeat(64),
      firmwareVersion: '4.7.3',
    });

    // Simulate process restart with a fresh service instance sharing the same repo.
    const restarted = new FirmwareInstallSessionService(repo, () => 3000);
    const replacement = { serialNumber: 'APP-NEW', mode: 'restarted-application' as const, boardId: 50, observedAtMs: 3000 };
    const other = { serialNumber: 'OTHER', mode: 'application' as const, boardId: 99, observedAtMs: 3000 };

    expect(restarted.qualifyUsbTransition(rec.sessionId, replacement, [replacement, other], { operatorConfirmedReplacement: true }))
      .toEqual({ outcome: 'blocked', reason: 'ambiguous-candidates' });
    expect(restarted.qualifyUsbTransition(rec.sessionId, other, [other], { operatorConfirmedReplacement: true }))
      .toEqual({ outcome: 'blocked', reason: 'different-board' });
    expect(restarted.qualifyUsbTransition(rec.sessionId, replacement, [replacement], { operatorConfirmedReplacement: true }))
      .toEqual({ outcome: 'same-device', serialNumber: 'APP-NEW', reason: 'verified-alias' });

    expect(restarted.serialIdentitiesFor(rec.sessionId)).toContain('APP-NEW');
    expect(restarted.serialIdentitiesFor(rec.sessionId)).toContain('BL-ORIG');
  });
});

describe('Task 016 fail-closed backup hardware identity & revision checks', () => {
  it('fails closed on missing or mismatched boardId, px4BoardId, revision, or model', () => {
    expect(evaluateBackupHardwareIdentity({ boardId: 50 }, {}).code).toBe('identity-missing');
    expect(evaluateBackupHardwareIdentity({ boardId: 50 }, { boardId: 51 }).code).toBe('board-mismatch');
    expect(evaluateBackupHardwareIdentity({ px4BoardId: 50 }, {}).code).toBe('identity-missing');
    expect(evaluateBackupHardwareIdentity({ px4BoardId: 50 }, { px4BoardId: 140 }).code).toBe('px4-board-mismatch');
    expect(evaluateBackupHardwareIdentity({ hardwareRevision: 'rev2' }, {}).code).toBe('identity-missing');
    expect(evaluateBackupHardwareIdentity({ hardwareRevision: 'rev2' }, { hardwareRevision: 'rev3' }).code).toBe('revision-mismatch');
    expect(evaluateBackupHardwareIdentity({ model: 'Pixhawk4' }, {}).code).toBe('identity-missing');
    expect(evaluateBackupHardwareIdentity({ model: 'Pixhawk4' }, { model: 'Pixhawk4Mini' }).code).toBe('model-mismatch');
    expect(evaluateBackupHardwareIdentity({ requiresRevisionConfirm: true }, {}).code).toBe('identity-missing');
    expect(evaluateBackupHardwareIdentity(
      { boardId: 50, hardwareRevision: 'rev2', model: 'Pixhawk4', requiresRevisionConfirm: true },
      { boardId: 50, hardwareRevision: 'rev2', model: 'Pixhawk4' },
    )).toEqual({ ok: true });
  });

  it('checks board revision confirmation requirements against hardware DB', () => {
    const revBoard = hardwareCompatibilityDb.boards.find((b) => b.requiresRevisionConfirm);
    if (revBoard) {
      expect(checkBoardRevisionRequirement(revBoard, undefined).ok).toBe(false);
      expect(checkBoardRevisionRequirement(revBoard, 'unknown-rev-xyz').ok).toBe(false);
      expect(checkBoardRevisionRequirement(revBoard, revBoard.revisions[0]).ok).toBe(true);
    }
    expect(checkBoardRevisionRequirement('NonExistentBoard', undefined).ok).toBe(true);
  });
});

describe('Task 020 historical release normalization', () => {
  it('ranks prereleases and handles legacy RadioLink and invalid publication dates', () => {
    const norm = normalizeHistoricalReleaseMetadata({
      stack: 'radiolink',
      version: '4.3.7.6',
      channel: 'RadioLink',
      legacy: true,
      publishedAtMs: Number.NaN,
    });
    expect(norm.isDowngrade).toBe(true);
    expect(norm.downgradeWarning).toMatch(/legacy radiolink release/i);
    expect('publishedAtMs' in norm).toBe(false);

    const valid = normalizeHistoricalReleaseMetadata({
      stack: 'px4',
      version: '1.15.0',
      channel: 'Previous',
      publishedAtMs: 1700000000000,
    });
    expect(valid.publishedAtMs).toBe(1700000000000);
    expect(isDowngradeFromReviewed('ardupilot', '4.6.3')).toBe(true);
    expect(downgradeWarning('radiolink', '4.3.7.6', 'RadioLink', true)).toMatch(/legacy/i);
  });
});

describe('Tasks 025/026 canonical DB lookups & compatibility dashboard details', () => {
  it('resolves targets and board IDs canonically without duplicate installationMethods', () => {
    const px4Board = hardwareCompatibilityDb.boards.find((b) => b.targets.px4);
    if (px4Board) {
      expect(getHardwareBoardByTarget('px4', px4Board.targets.px4!.target.toLowerCase())?.id).toBe(px4Board.id);
      expect(getHardwareBoardsByBoardId(px4Board.targets.px4!.boardId).some((b) => b.id === px4Board.id)).toBe(true);
    }
    for (const board of hardwareCompatibilityDb.boards) {
      const methods = listBoardInstallationMethods(board);
      expect(new Set(methods).size).toBe(methods.length);
      expect(methods).not.toContain('usb-installation');
      const versions = listBoardAvailableVersions(board);
      for (const v of versions) {
        expect(['pinned', 'reviewed-catalog']).toContain(v.source);
      }
    }
    const rows = compatibilityDashboardRows();
    expect(rows.every((r) => Array.isArray(r.availableVersions) && typeof r.bootloaderNote === 'string')).toBe(true);
  });
});
