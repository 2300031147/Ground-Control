import { describe, expect, it } from 'vitest';
import {
  FirmwareInstallSessionService,
  type FirmwareInstallSessionRepository,
} from '../../src/services/firmware-flash/install-sessions.js';
import type { FirmwareInstallSessionRecord } from '../../src/storage/repositories/index.js';
import { StorageRepositories } from '../../src/storage/repositories/index.js';
import { StorageDatabase } from '../../src/storage/database/index.js';
import { GcsError } from '../../src/models/index.js';

const SHA = 'a'.repeat(64);
const SHA_UPPER = 'A'.repeat(64);

class FakeRepo implements FirmwareInstallSessionRepository {
  records = new Map<string, FirmwareInstallSessionRecord>();

  saveFirmwareInstallSession(rec: FirmwareInstallSessionRecord): void {
    this.records.set(rec.sessionId, { ...rec });
  }

  updateFirmwareInstallSession(
    sessionId: string,
    patch: {
      phase?: string;
      verificationStatus?: string | null;
      lastError?: string | null;
      interruptedFromPhase?: string | null;
      applicationSerial?: string | null;
      flashVerifiedAtMs?: number | null;
      updatedAtMs?: number;
    },
  ): void {
    const existing = this.records.get(sessionId);
    if (!existing) return;
    this.records.set(sessionId, {
      ...existing,
      ...(patch.phase !== undefined ? { phase: patch.phase } : {}),
      ...(patch.verificationStatus !== undefined ? { verificationStatus: patch.verificationStatus } : {}),
      ...(patch.lastError !== undefined ? { lastError: patch.lastError } : {}),
      ...(patch.interruptedFromPhase !== undefined ? { interruptedFromPhase: patch.interruptedFromPhase } : {}),
      ...(patch.applicationSerial !== undefined ? { applicationSerial: patch.applicationSerial } : {}),
      ...(patch.flashVerifiedAtMs !== undefined ? { flashVerifiedAtMs: patch.flashVerifiedAtMs } : {}),
      updatedAtMs: patch.updatedAtMs ?? existing.updatedAtMs,
    });
  }

  getFirmwareInstallSession(sessionId: string): FirmwareInstallSessionRecord | null {
    const rec = this.records.get(sessionId);
    return rec ? { ...rec } : null;
  }

  listFirmwareInstallSessions(opts?: { incompleteOnly?: boolean }): FirmwareInstallSessionRecord[] {
    const all = [...this.records.values()].map((r) => ({ ...r }));
    if (!opts?.incompleteOnly) return all;
    return all.filter((r) => !['completed-verified', 'failed-before-erase', 'cleared'].includes(r.phase));
  }

  deleteFirmwareInstallSession(sessionId: string): void {
    this.records.delete(sessionId);
  }
}

function makeService(repo = new FakeRepo(), nowMs = 1_000_000) {
  let seq = 0;
  const service = new FirmwareInstallSessionService(repo, {
    now: () => nowMs,
    newSessionId: () => `session-${++seq}`,
  });
  return { repo, service };
}

const baseInput = {
  kind: 'serial',
  stack: 'px4',
  target: 'FMUV6',
  boardId: '9',
  controllerSerial: 'abc123',
  firmwareSha256: SHA,
  firmwareVersion: 'v1.14.0',
};

describe('FirmwareInstallSessionService.begin', () => {
  it('creates a prepared session with normalized sha256', () => {
    const { service } = makeService();
    const rec = service.begin({ ...baseInput, firmwareSha256: SHA_UPPER });
    expect(rec.phase).toBe('prepared');
    expect(rec.firmwareSha256).toBe(SHA);
    expect(rec.sessionId).toBe('session-1');
    expect(rec.createdAtMs).toBe(1_000_000);
    expect(rec.updatedAtMs).toBe(1_000_000);
  });

  it('rejects a non-64-hex sha256', () => {
    const { service } = makeService();
    expect(() => service.begin({ ...baseInput, firmwareSha256: 'xyz' })).toThrowError(
      expect.objectContaining({ code: 'VALIDATION_ERROR' }),
    );
    expect(() => service.begin({ ...baseInput, firmwareSha256: 'g'.repeat(64) })).toThrow(GcsError);
  });

  it('defaults absent identity/version fields to null', () => {
    const { service } = makeService();
    const rec = service.begin({ kind: 'serial', stack: 'ardupilot', firmwareSha256: SHA });
    expect(rec.target).toBeNull();
    expect(rec.boardId).toBeNull();
    expect(rec.controllerSerial).toBeNull();
    expect(rec.firmwareVersion).toBeNull();
    expect(rec.manufacturer).toBeNull();
    expect(rec.hardwareRevision).toBeNull();
    expect(rec.applicationSerial).toBeNull();
  });

  it('records the application-mode serial alongside the bootloader serial', () => {
    const { repo, service } = makeService();
    const rec = service.begin({ ...baseInput, controllerSerial: 'DFU-SER-1' });
    service.noteApplicationSerial(rec.sessionId, 'APP-SER-2');
    const stored = repo.getFirmwareInstallSession(rec.sessionId)!;
    expect(stored.controllerSerial).toBe('DFU-SER-1');
    expect(stored.applicationSerial).toBe('APP-SER-2');
    // Either identity matches for recovery; a third serial conflicts.
    expect(service.assertResumable(rec.sessionId, { controllerSerial: 'APP-SER-2' }).sessionId).toBe(rec.sessionId);
    expect(() => service.assertResumable(rec.sessionId, { controllerSerial: 'OTHER-3' })).toThrow(GcsError);
  });

  it('persists manufacturer and hardware revision from the reviewed package', () => {
    const { repo, service } = makeService();
    const rec = service.begin({
      ...baseInput,
      manufacturer: 'CubePilot',
      hardwareRevision: 'rev3',
    });
    expect(rec.manufacturer).toBe('CubePilot');
    expect(rec.hardwareRevision).toBe('rev3');
    const stored = repo.getFirmwareInstallSession(rec.sessionId)!;
    expect(stored.manufacturer).toBe('CubePilot');
    expect(stored.hardwareRevision).toBe('rev3');
  });
});

describe('phase transitions', () => {
  it('setPhase persists and returns the updated record', () => {
    const { repo, service } = makeService();
    const rec = service.begin(baseInput);
    const updated = service.setPhase(rec.sessionId, 'programming');
    expect(updated.phase).toBe('programming');
    expect(repo.getFirmwareInstallSession(rec.sessionId)?.phase).toBe('programming');
  });

  it('fail distinguishes before-erase from after-erase', () => {
    const { service } = makeService();
    const before = service.begin(baseInput);
    expect(service.fail(before.sessionId, new Error('no sync'), true).phase).toBe('failed-before-erase');

    const after = service.begin(baseInput);
    service.setPhase(after.sessionId, 'programming');
    const failed = service.fail(after.sessionId, 'usb pulled', false);
    expect(failed.phase).toBe('failed-after-erase');
    expect(failed.lastError).toBe('usb pulled');
  });

  it('setPhase on an unknown session throws', () => {
    const { service } = makeService();
    expect(() => service.setPhase('missing', 'erasing')).toThrow(GcsError);
  });

  it('entering restart-requested stamps the programming completion time', () => {
    const { repo, service } = makeService(new FakeRepo(), 5_000_000);
    const rec = service.begin(baseInput);
    expect(rec.flashVerifiedAtMs).toBeNull();
    service.setPhase(rec.sessionId, 'programming');
    expect(repo.getFirmwareInstallSession(rec.sessionId)?.flashVerifiedAtMs).toBeNull();
    service.setPhase(rec.sessionId, 'restart-requested', { verificationStatus: 'flash-readback-verified' });
    expect(repo.getFirmwareInstallSession(rec.sessionId)?.flashVerifiedAtMs).toBe(5_000_000);
  });

  it('re-posting restart-requested preserves the original programming-completion timestamp', () => {
    const { repo, service } = makeService(new FakeRepo(), 5_000_000);
    const rec = service.begin(baseInput);
    service.setPhase(rec.sessionId, 'restart-requested', { verificationStatus: 'flash-readback-verified' });
    expect(repo.getFirmwareInstallSession(rec.sessionId)?.flashVerifiedAtMs).toBe(5_000_000);
    // A later restart acknowledgement re-posting the same phase must not
    // overwrite the original readback completion time.
    repo.updateFirmwareInstallSession(rec.sessionId, { flashVerifiedAtMs: 4_000_000 });
    service.setPhase(rec.sessionId, 'restart-requested', { verificationStatus: 'flash-readback-verified' });
    expect(repo.getFirmwareInstallSession(rec.sessionId)?.flashVerifiedAtMs).toBe(4_000_000);
  });

  it('setPhase cannot forge completion', () => {
    const { repo, service } = makeService();
    const rec = service.begin(baseInput);
    expect(() => service.setPhase(rec.sessionId, 'completed-verified'))
      .toThrowError(expect.objectContaining({ code: 'VALIDATION_ERROR' }));
    expect(() => service.setPhase(rec.sessionId, 'restart-requested', { verificationStatus: 'startup-verified:msp' }))
      .toThrowError(expect.objectContaining({ code: 'VALIDATION_ERROR' }));
    // Neither attempt changed the stored record.
    expect(repo.getFirmwareInstallSession(rec.sessionId)?.phase).toBe('prepared');
    expect(service.listIncomplete().map((r) => r.sessionId)).toContain(rec.sessionId);
  });
});

describe('complete', () => {
  it('marks completed-verified and retains the record for restore binding', () => {
    const { repo, service } = makeService();
    const rec = service.begin(baseInput);
    const result = service.complete(rec.sessionId, 'startup-verified:telemetry');
    expect(result).toEqual({ cleared: true, sessionId: rec.sessionId });
    const stored = repo.getFirmwareInstallSession(rec.sessionId)!;
    expect(stored.phase).toBe('completed-verified');
    expect(stored.verificationStatus).toBe('startup-verified:telemetry');
    expect(service.listIncomplete().map((r) => r.sessionId)).not.toContain(rec.sessionId);
  });

  it('rejects flash-readback evidence: completion requires startup verification', () => {
    const { repo, service } = makeService();
    const rec = service.begin(baseInput);
    service.setPhase(rec.sessionId, 'restart-requested', { verificationStatus: 'flash-readback-verified' });
    expect(() => service.complete(rec.sessionId, 'crc32-verified')).toThrowError(
      expect.objectContaining({ code: 'VALIDATION_ERROR' }),
    );
    expect(() => service.complete(rec.sessionId, 'dfu-readback-verified')).toThrow(GcsError);
    // The session survives as restart-requested, not completed.
    expect(repo.getFirmwareInstallSession(rec.sessionId)?.phase).toBe('restart-requested');
  });

  it('completeWithStartupVerification rejects a different controller and accepts the intended one', () => {
    const { service } = makeService();
    const rec = service.begin(baseInput);
    expect(() =>
      service.completeWithStartupVerification(rec.sessionId, { controllerSerial: 'other999' }, 'startup-verified:msp'),
    ).toThrowError(expect.objectContaining({ code: 'CONFLICT' }));
    expect(
      service.completeWithStartupVerification(rec.sessionId, { controllerSerial: 'ABC123' }, 'startup-verified:msp'),
    ).toEqual({ cleared: true, sessionId: rec.sessionId });
  });
});

describe('dismiss', () => {
  it('clears the record as unverified, never as completed', () => {
    const { repo, service } = makeService();
    const rec = service.begin(baseInput);
    service.setPhase(rec.sessionId, 'programming');
    const cleared = service.dismiss(rec.sessionId, { controllerSerial: 'abc123' }, 'operator inspected; reinstalling via wizard');
    expect(cleared.phase).toBe('cleared');
    expect(cleared.verificationStatus).toBe('operator-cleared-unverified');
    expect(repo.getFirmwareInstallSession(rec.sessionId)?.phase).toBe('cleared');
    expect(service.listIncomplete().map((r) => r.sessionId)).not.toContain(rec.sessionId);
  });

  it('refuses to dismiss against a different controller', () => {
    const { service } = makeService();
    const rec = service.begin(baseInput);
    expect(() => service.dismiss(rec.sessionId, { controllerSerial: 'nope' })).toThrowError(
      expect.objectContaining({ code: 'CONFLICT' }),
    );
  });
});

describe('assessRecovery', () => {
  it('restart-requested with the intended controller may complete only via startup verification', () => {
    const { service } = makeService();
    const rec = service.begin(baseInput);
    service.setPhase(rec.sessionId, 'restart-requested', { verificationStatus: 'flash-readback-verified' });
    const a = service.assessRecovery(rec.sessionId, { controllerSerial: 'abc123' });
    expect(a.identityStatus).toBe('matched');
    expect(a.action).toBe('verify-startup');
    expect(a.canCompleteOnStartupVerification).toBe(true);
    expect(a.neverResumeErase).toBe(true);
    expect(a.steps.join(' ')).toMatch(/never|fresh confirmation/i);
  });

  it('mid-programming interruption requires controlled reinstall, never resume', () => {
    const { service } = makeService();
    const rec = service.begin(baseInput);
    service.setPhase(rec.sessionId, 'programming');
    const a = service.assessRecovery(rec.sessionId, { controllerSerial: 'abc123' });
    expect(a.action).toBe('controlled-reinstall');
    expect(a.canCompleteOnStartupVerification).toBe(false);
    expect(a.steps.join(' ')).toMatch(/never resumed/i);
  });

  it('prepared sessions inspect-then-fresh-install; before-erase failure records no erase', () => {
    const { service } = makeService();
    const rec = service.begin(baseInput);
    expect(service.assessRecovery(rec.sessionId, { controllerSerial: 'abc123' }).action).toBe(
      'inspect-then-fresh-install',
    );
  });

  it('blocks a different controller and requires identity presentation when a serial is recorded', () => {
    const { service } = makeService();
    const rec = service.begin(baseInput);
    const blocked = service.assessRecovery(rec.sessionId, { controllerSerial: 'other999' });
    expect(blocked.identityStatus).toBe('mismatch');
    expect(blocked.action).toBe('blocked-different-controller');
    expect(blocked.canCompleteOnStartupVerification).toBe(false);
    const unconfirmed = service.assessRecovery(rec.sessionId, {});
    expect(unconfirmed.identityStatus).toBe('unconfirmed');
    expect(unconfirmed.action).toBe('identity-confirmation-required');
  });

  it('operator-confirmed changed serial resolves to confirmed-changed; unconfirmed change and board mismatch still block', () => {
    const { service } = makeService();
    const rec = service.begin(baseInput);
    service.setPhase(rec.sessionId, 'restart-requested', { verificationStatus: 'flash-readback-verified' });
    const confirmed = service.assessRecovery(rec.sessionId, {
      controllerSerial: 'newserial1', operatorConfirmedSerial: true,
    });
    expect(confirmed.identityStatus).toBe('confirmed-changed');
    expect(confirmed.action).toBe('verify-startup');
    expect(confirmed.canCompleteOnStartupVerification).toBe(true);
    // Without the explicit confirmation flag the change stays blocked.
    expect(service.assessRecovery(rec.sessionId, { controllerSerial: 'newserial1' }).identityStatus).toBe('mismatch');
    // Board mismatch blocks even with serial confirmation.
    const boardBlocked = service.assessRecovery(rec.sessionId, {
      controllerSerial: 'newserial1', operatorConfirmedSerial: true, boardId: '9999',
    });
    expect(boardBlocked.identityStatus).toBe('mismatch');
    expect(boardBlocked.action).toBe('blocked-different-controller');
  });

  it('records without a serial are not-recorded and still classify by phase', () => {
    const repo = new FakeRepo();
    const { service } = makeService(repo);
    const rec = service.begin({ kind: 'serial', stack: 'px4', firmwareSha256: SHA });
    service.setPhase(rec.sessionId, 'programming');
    const a = service.assessRecovery(rec.sessionId, {});
    expect(a.identityStatus).toBe('not-recorded');
    expect(a.action).toBe('controlled-reinstall');
  });
});

describe('listIncomplete', () => {
  it('excludes completed-verified, failed-before-erase and cleared; includes guidance', () => {
    const { repo, service } = makeService();
    const active = service.begin(baseInput);
    const failedBefore = service.begin(baseInput);
    service.fail(failedBefore.sessionId, new Error('no sync'), true);

    const mk = (sessionId: string, phase: string): FirmwareInstallSessionRecord => ({
      sessionId,
      kind: 'serial',
      stack: 'px4',
      target: null,
      boardId: null,
      controllerSerial: null,
      firmwareSha256: SHA,
      firmwareVersion: null,
      phase,
      verificationStatus: null,
      lastError: null,
      createdAtMs: 1,
      updatedAtMs: 1,
    });
    repo.saveFirmwareInstallSession(mk('done-1', 'completed-verified'));
    repo.saveFirmwareInstallSession(mk('cleared-1', 'cleared'));

    const incomplete = service.listIncomplete();
    const ids = incomplete.map((r) => r.sessionId);
    expect(ids).toContain(active.sessionId);
    expect(ids).not.toContain(failedBefore.sessionId);
    expect(ids).not.toContain('done-1');
    expect(ids).not.toContain('cleared-1');
    const activeRow = incomplete.find((r) => r.sessionId === active.sessionId);
    expect(activeRow?.recoveryGuidance).toMatch(/before erase/i);
  });

  it('listInterrupted excludes recently-touched active sessions but includes stale and interrupted ones', () => {
    const { repo, service } = makeService(new FakeRepo(), 10_000_000);
    const running = service.begin(baseInput);
    service.setPhase(running.sessionId, 'programming');
    const awaitingVerify = service.begin(baseInput);
    service.setPhase(awaitingVerify.sessionId, 'restart-requested');
    // Recently touched active sessions are running installs, not recovery.
    let ids = service.listInterrupted().map((r) => r.sessionId);
    expect(ids).not.toContain(running.sessionId);
    expect(ids).not.toContain(awaitingVerify.sessionId);
    // Aged past the stale threshold they become interrupted candidates.
    repo.updateFirmwareInstallSession(running.sessionId, { updatedAtMs: 10_000_000 - 31 * 60 * 1000 });
    ids = service.listInterrupted().map((r) => r.sessionId);
    expect(ids).toContain(running.sessionId);
    // Phase 'interrupted' (startup-scan marked) always qualifies.
    repo.updateFirmwareInstallSession(awaitingVerify.sessionId, {
      phase: 'interrupted', interruptedFromPhase: 'restart-requested',
    });
    ids = service.listInterrupted().map((r) => r.sessionId);
    expect(ids).toContain(awaitingVerify.sessionId);
  });

  it('after-erase failures remain listed as incomplete with reinstall guidance', () => {
    const { service } = makeService();
    const rec = service.begin(baseInput);
    service.setPhase(rec.sessionId, 'programming');
    service.fail(rec.sessionId, new Error('crc mismatch'), false);
    const [row] = service.listIncomplete();
    expect(row?.phase).toBe('failed-after-erase');
    expect(row?.recoveryGuidance).toMatch(/PARTIAL \/ INTERRUPTED/i);
  });
});

describe('assertResumable', () => {
  it('rejects a different controller serial', () => {
    const { service } = makeService();
    const rec = service.begin(baseInput);
    expect(() => service.assertResumable(rec.sessionId, { controllerSerial: 'other999' })).toThrowError(
      expect.objectContaining({ code: 'CONFLICT' }),
    );
  });

  it('rejects a different board id (string or number)', () => {
    const { service } = makeService();
    const rec = service.begin(baseInput);
    expect(() => service.assertResumable(rec.sessionId, { boardId: '12' })).toThrowError(
      expect.objectContaining({ code: 'CONFLICT' }),
    );
    expect(() => service.assertResumable(rec.sessionId, { boardId: 12 })).toThrow(GcsError);
  });

  it('accepts matching identity and identity-free presentation', () => {
    const { service } = makeService();
    const rec = service.begin(baseInput);
    expect(service.assertResumable(rec.sessionId, { controllerSerial: 'ABC123', boardId: 9 }).sessionId).toBe(
      rec.sessionId,
    );
    expect(service.assertResumable(rec.sessionId, {}).sessionId).toBe(rec.sessionId);
  });
});

describe('resumeGuidance', () => {
  it('before-erase phases are inspect-first', () => {
    const { service } = makeService();
    const rec = service.begin(baseInput);
    expect(service.resumeGuidance(rec.sessionId, {}).action).toBe('inspect-first');
    service.fail(rec.sessionId, new Error('no sync'), true);
    expect(service.resumeGuidance(rec.sessionId, {}).action).toBe('inspect-first');
  });

  it('erasing/programming/verifying require reinstall with read-back compare guidance', () => {
    const { service } = makeService();
    for (const phase of ['erasing', 'programming', 'verifying'] as const) {
      const rec = service.begin(baseInput);
      service.setPhase(rec.sessionId, phase);
      const guidance = service.resumeGuidance(rec.sessionId, { controllerSerial: 'abc123' });
      expect(guidance.action).toBe('reinstall-required');
      expect(guidance.guidance).toMatch(/read back/i);
      expect(guidance.guidance).toMatch(/never auto-resume/i);
    }
  });

  it('rejects resume guidance for a different controller', () => {
    const { service } = makeService();
    const rec = service.begin(baseInput);
    expect(() => service.resumeGuidance(rec.sessionId, { controllerSerial: 'nope' })).toThrow(GcsError);
  });
});

describe('detectInterrupted', () => {
  it('marks stale prepared sessions interrupted and persists the phase', () => {
    const repo = new FakeRepo();
    const t0 = 5_000_000;
    let seq = 0;
    const service = new FirmwareInstallSessionService(repo, {
      now: () => t0,
      newSessionId: () => `s-${++seq}`,
    });
    const stale = service.begin(baseInput);
    const fresh = service.begin(baseInput);
    // Age only the first session beyond the threshold.
    repo.updateFirmwareInstallSession(stale.sessionId, { updatedAtMs: t0 - 60 * 60 * 1000 });

    const marked = service.detectInterrupted(t0, 30 * 60 * 1000);
    expect(marked.map((r) => r.sessionId)).toEqual([stale.sessionId]);
    expect(marked[0]?.phase).toBe('interrupted');
    expect(marked[0]?.interruptedFromPhase).toBe('prepared');
    expect(marked[0]?.recoveryGuidance).toMatch(/stopped before erase in phase "prepared"/);
    expect(repo.getFirmwareInstallSession(stale.sessionId)?.phase).toBe('interrupted');
    expect(repo.getFirmwareInstallSession(fresh.sessionId)?.phase).toBe('prepared');
  });

  it('begin stores exact version and vehicle type', () => {
    const { service } = makeService();
    const rec = service.begin({ ...baseInput, firmwareVersion: '4.7.0', vehicleType: 'Copter' });
    expect(rec.firmwareVersion).toBe('4.7.0');
    expect(rec.vehicleType).toBe('Copter');
    expect(rec.interruptedFromPhase).toBeNull();
  });

  it('restart interruption preserves the reached phase for guidance and assessment', () => {
    const repo = new FakeRepo();
    const t0 = 6_000_000;
    const service = new FirmwareInstallSessionService(repo, { now: () => t0 });
    const programmed = service.begin(baseInput);
    service.setPhase(programmed.sessionId, 'restart-requested', { verificationStatus: 'flash-readback-verified' });
    const partial = service.begin(baseInput);
    service.setPhase(partial.sessionId, 'programming');
    service.detectInterruptedOnFirstScan(t0);
    const programmedRec = repo.getFirmwareInstallSession(programmed.sessionId)!;
    expect(programmedRec.phase).toBe('interrupted');
    expect(programmedRec.interruptedFromPhase).toBe('restart-requested');
    expect(service.assessRecovery(programmed.sessionId, { controllerSerial: 'abc123' }).action).toBe('verify-startup');
    const partialRec = repo.getFirmwareInstallSession(partial.sessionId)!;
    expect(partialRec.interruptedFromPhase).toBe('programming');
    expect(service.assessRecovery(partial.sessionId, { controllerSerial: 'abc123' }).action).toBe('controlled-reinstall');
    expect(service.listIncomplete().find((r) => r.sessionId === programmed.sessionId)?.recoveryGuidance)
      .toMatch(/written and verified/);
  });

  it('first scan after restart marks any active-phase leftover interrupted regardless of age, exactly once', () => {
    const repo = new FakeRepo();
    const t0 = 5_000_000;
    const service = new FirmwareInstallSessionService(repo, { now: () => t0 });
    const fresh = service.begin(baseInput);
    service.setPhase(fresh.sessionId, 'programming');
    const marked = service.detectInterruptedOnFirstScan(t0);
    expect(marked.map((r) => r.sessionId)).toEqual([fresh.sessionId]);
    expect(repo.getFirmwareInstallSession(fresh.sessionId)?.phase).toBe('interrupted');
    // A second scan must not mark sessions begun after the restart.
    const live = service.begin(baseInput);
    expect(service.detectInterruptedOnFirstScan(t0)).toEqual([]);
    expect(repo.getFirmwareInstallSession(live.sessionId)?.phase).toBe('prepared');
  });

  it('leaves failed-after-erase sessions untouched', () => {
    const repo = new FakeRepo();
    const t0 = 5_000_000;
    const service = new FirmwareInstallSessionService(repo, { now: () => t0 });
    const rec = service.begin(baseInput);
    service.setPhase(rec.sessionId, 'programming');
    service.fail(rec.sessionId, new Error('boom'), false);
    repo.updateFirmwareInstallSession(rec.sessionId, { updatedAtMs: t0 - 60 * 60 * 1000 });
    expect(service.detectInterrupted(t0, 1000)).toEqual([]);
    expect(repo.getFirmwareInstallSession(rec.sessionId)?.phase).toBe('failed-after-erase');
  });
});

describe('persistence round-trip through real migrations + repositories', () => {
  it('migration v2 applies on a fresh in-memory DB and sessions survive service calls', () => {
    const storage = new StorageDatabase(':memory:');
    storage.start();
    try {
      const repos = new StorageRepositories(storage);
      const service = new FirmwareInstallSessionService(repos);
      const rec = service.begin({ ...baseInput, boardId: 9 });
      expect(rec.boardId).toBe('9');
      service.setPhase(rec.sessionId, 'programming');

      expect(repos.getFirmwareInstallSession(rec.sessionId)?.phase).toBe('programming');
      expect(repos.listFirmwareInstallSessions({ incompleteOnly: true }).map((r) => r.sessionId)).toContain(
        rec.sessionId,
      );

      const listed = service.listIncomplete();
      expect(listed.find((r) => r.sessionId === rec.sessionId)?.recoveryGuidance).toMatch(/INTERRUPTED/i);

      expect(service.complete(rec.sessionId, 'startup-verified:telemetry')).toEqual({ cleared: true, sessionId: rec.sessionId });
      expect(repos.getFirmwareInstallSession(rec.sessionId)?.phase).toBe('completed-verified');
    } finally {
      storage.stop();
    }
  });
});
