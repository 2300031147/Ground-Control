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
});

describe('complete', () => {
  it('marks completed-verified then clears the record', () => {
    const { repo, service } = makeService();
    const rec = service.begin(baseInput);
    const result = service.complete(rec.sessionId, 'crc32-verified');
    expect(result).toEqual({ cleared: true, sessionId: rec.sessionId });
    expect(repo.getFirmwareInstallSession(rec.sessionId)).toBeNull();
    expect(service.listIncomplete().map((r) => r.sessionId)).not.toContain(rec.sessionId);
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
    expect(marked[0]?.recoveryGuidance).toMatch(/PARTIAL \/ INTERRUPTED/i);
    expect(repo.getFirmwareInstallSession(stale.sessionId)?.phase).toBe('interrupted');
    expect(repo.getFirmwareInstallSession(fresh.sessionId)?.phase).toBe('prepared');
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

      expect(service.complete(rec.sessionId, 'crc32-verified')).toEqual({ cleared: true, sessionId: rec.sessionId });
      expect(repos.getFirmwareInstallSession(rec.sessionId)).toBeNull();
    } finally {
      storage.stop();
    }
  });
});
