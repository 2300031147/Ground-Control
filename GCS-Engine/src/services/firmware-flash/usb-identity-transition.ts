/**
 * Shared USB identity transition tracking (Task 024, used by Tasks 004/007).
 *
 * A flight controller re-enumerates across application, serial-bootloader,
 * DFU and restarted-application modes, and may present a different USB
 * serial number after flashing. This service records every observed mode
 * identity for one installation session and decides whether a newly seen
 * device may be treated as the same controller. It never qualifies a
 * device on operator confirmation alone: a replacement serial needs fresh
 * hardware evidence (board identity or bootloader evidence) and must be
 * the only candidate.
 */

export type UsbDeviceMode = 'application' | 'serial-bootloader' | 'dfu' | 'restarted-application';

export interface UsbDeviceObservation {
  /** USB serial number as reported by the OS at enumeration time. */
  serialNumber: string;
  vendorId?: string;
  productId?: string;
  /** OS path / port name (may change across re-enumeration). */
  path?: string;
  mode: UsbDeviceMode;
  /** Board identity evidence from a fresh probe, when available. */
  boardId?: number;
  /** PX4 USB product id evidence, when available. */
  px4ProductId?: number;
  observedAtMs: number;
}

export type UsbTransitionDecision =
  | { outcome: 'same-device'; serialNumber: string; reason: 'serial-match' | 'verified-alias' }
  | { outcome: 'blocked'; reason: 'ambiguous-candidates' | 'no-board-evidence' | 'confirmation-required' | 'different-board' | 'not-recorded' };

export interface UsbIdentityRecord {
  sessionId: string;
  observations: UsbDeviceObservation[];
  /** Backend-confirmed serial aliases bound to this session. */
  serialAliases: string[];
  applicationSerial?: string;
  bootloaderSerial?: string;
}

const normalize = (s: string) => s.trim().toLowerCase();

export class UsbIdentityTransitionService {
  private readonly records = new Map<string, UsbIdentityRecord>();

  /** Begin tracking for an installation session; idempotent per session. */
  beginSession(sessionId: string, initial: UsbDeviceObservation): UsbIdentityRecord {
    const existing = this.records.get(sessionId);
    if (existing) {
      this.record(sessionId, initial);
      return existing;
    }
    const record: UsbIdentityRecord = {
      sessionId,
      observations: [initial],
      serialAliases: [initial.serialNumber],
      ...(initial.mode === 'application' ? { applicationSerial: initial.serialNumber } : {}),
      ...(initial.mode === 'serial-bootloader' ? { bootloaderSerial: initial.serialNumber } : {}),
    };
    this.records.set(sessionId, record);
    return record;
  }

  record(sessionId: string, observation: UsbDeviceObservation): UsbIdentityRecord {
    const record = this.records.get(sessionId);
    if (!record) throw new Error(`Unknown USB identity session: ${sessionId}`);
    record.observations.push(observation);
    if (!record.serialAliases.some((s) => normalize(s) === normalize(observation.serialNumber))) {
      // A new serial is only added as an alias when a qualification decision
      // confirmed it; bare recording does not qualify it.
    }
    if (observation.mode === 'application' && record.applicationSerial === undefined)
      record.applicationSerial = observation.serialNumber;
    if (observation.mode === 'serial-bootloader' && record.bootloaderSerial === undefined)
      record.bootloaderSerial = observation.serialNumber;
    return record;
  }

  get(sessionId: string): UsbIdentityRecord | undefined {
    return this.records.get(sessionId);
  }

  /**
   * Decide whether `candidate` is the tracked controller. `allCandidates`
   * is every currently enumerated device the caller could see; more than
   * one plausible candidate blocks replacement-serial qualification.
   */
  qualify(
    sessionId: string,
    candidate: UsbDeviceObservation,
    allCandidates: UsbDeviceObservation[],
    opts: { operatorConfirmedReplacement?: boolean } = {},
  ): UsbTransitionDecision {
    const record = this.records.get(sessionId);
    if (!record) return { outcome: 'blocked', reason: 'not-recorded' };
    const serial = candidate.serialNumber;
    if (record.serialAliases.some((s) => normalize(s) === normalize(serial)))
      return { outcome: 'same-device', serialNumber: serial, reason: 'serial-match' };

    // Replacement serial: needs fresh board evidence agreeing with the
    // recorded identity, operator confirmation, and uniqueness.
    const recordedBoardIds = new Set(
      record.observations.flatMap((o) => (o.boardId !== undefined ? [o.boardId] : [])),
    );
    const recordedPx4Ids = new Set(
      record.observations.flatMap((o) => (o.px4ProductId !== undefined ? [o.px4ProductId] : [])),
    );
    const candidateBoard = candidate.boardId;
    const candidatePx4 = candidate.px4ProductId;
    if (candidateBoard !== undefined && recordedBoardIds.size > 0 && !recordedBoardIds.has(candidateBoard))
      return { outcome: 'blocked', reason: 'different-board' };
    if (candidatePx4 !== undefined && recordedPx4Ids.size > 0 && !recordedPx4Ids.has(candidatePx4))
      return { outcome: 'blocked', reason: 'different-board' };
    const boardEvidence =
      (candidateBoard !== undefined && recordedBoardIds.has(candidateBoard)) ||
      (candidatePx4 !== undefined && recordedPx4Ids.has(candidatePx4));
    if (!boardEvidence) return { outcome: 'blocked', reason: 'no-board-evidence' };
    if (allCandidates.length !== 1)
      return { outcome: 'blocked', reason: 'ambiguous-candidates' };
    if (!opts.operatorConfirmedReplacement) return { outcome: 'blocked', reason: 'confirmation-required' };
    record.serialAliases.push(serial);
    record.observations.push(candidate);
    return { outcome: 'same-device', serialNumber: serial, reason: 'verified-alias' };
  }

  /** Serial aliases confirmed for a session (for API responses). */
  aliasesFor(sessionId: string): string[] {
    return [...(this.records.get(sessionId)?.serialAliases ?? [])];
  }

  /**
   * Re-seed tracking from persisted session identities (e.g. after an app
   * restart) without erasing observations already collected in this process.
   */
  hydrateSession(
    sessionId: string,
    serials: readonly string[],
    opts: { boardId?: number; px4ProductId?: number; observedAtMs?: number; mode?: UsbDeviceMode } = {},
  ): UsbIdentityRecord | undefined {
    const clean = serials.map((s) => s.trim()).filter(Boolean);
    if (!clean.length) return this.records.get(sessionId);
    const observedAtMs = opts.observedAtMs ?? Date.now();
    const mode = opts.mode ?? 'serial-bootloader';
    let rec = this.records.get(sessionId);
    if (!rec) {
      rec = {
        sessionId,
        observations: [{
          serialNumber: clean[0]!,
          mode,
          ...(opts.boardId !== undefined ? { boardId: opts.boardId } : {}),
          ...(opts.px4ProductId !== undefined ? { px4ProductId: opts.px4ProductId } : {}),
          observedAtMs,
        }],
        serialAliases: [clean[0]!],
        ...(mode === 'application' ? { applicationSerial: clean[0]! } : {}),
        ...(mode === 'serial-bootloader' ? { bootloaderSerial: clean[0]! } : {}),
      };
      this.records.set(sessionId, rec);
    }
    for (const s of clean.slice(1)) {
      if (!rec.serialAliases.some((a) => normalize(a) === normalize(s))) {
        rec.serialAliases.push(s);
      }
      if (!rec.observations.some((o) => normalize(o.serialNumber) === normalize(s))) {
        rec.observations.push({
          serialNumber: s,
          mode: 'application',
          ...(opts.boardId !== undefined ? { boardId: opts.boardId } : {}),
          ...(opts.px4ProductId !== undefined ? { px4ProductId: opts.px4ProductId } : {}),
          observedAtMs,
        });
      }
    }
    return rec;
  }

  /** Release tracking state for a closed/expired session to prevent unbounded growth. */
  removeSession(sessionId: string): void {
    this.records.delete(sessionId);
  }
}
