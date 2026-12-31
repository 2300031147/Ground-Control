// Onboard-log retention policy.
//
// There is no verified, safe MAVLink path for deleting an onboard log after
// transfer, and automatic deletion is never authorised here. When the
// operator turns "retain local" off, the GCS still saves and size-verifies
// the local copy first, then retains the onboard copy and says so: deletion
// would require explicit per-log operator confirmation AND a
// backend-supported deletion capability, neither of which exists today.
// This policy therefore never returns a 'delete' action.

export type LogRetentionAction = 'retain' | 'blocked-no-deletion-path';

export interface LogRetentionOptions {
  /** True when the operator explicitly pinned this log. */
  pinned?: boolean;
  /** True when this log is protected (e.g. incident/audit log). */
  protected?: boolean;
}

export interface LogRetentionDecision {
  action: LogRetentionAction;
  /** Always true: the onboard copy is never deleted by this policy. */
  retainOnboard: true;
  /** Always false: no deletion path is implemented or authorised. */
  deleteOnboard: false;
  /** Always true: local copies are never deleted automatically by this policy. */
  retainLocalCopy: true;
  /** True when the log is pinned or protected from cleanup. */
  protected: boolean;
  verifiedSaved: boolean;
  reason: string;
  message: string;
}

export const ONBOARD_LOG_DELETION_AVAILABLE = false;

export function retainLocalPolicy(
  retainLocal: boolean | undefined | null,
  verifiedSaved: boolean,
  options?: LogRetentionOptions,
): LogRetentionDecision {
  const isProtected = options?.pinned === true || options?.protected === true;
  if (isProtected) {
    return {
      action: 'retain',
      retainOnboard: true,
      deleteOnboard: false,
      retainLocalCopy: true,
      protected: true,
      verifiedSaved,
      reason: 'Log is pinned or protected, so both local and onboard copies are preserved.',
      message: 'Pinned/protected log preserved; nothing was deleted.',
    };
  }
  if (retainLocal !== false) {
    return {
      action: 'retain',
      retainOnboard: true,
      deleteOnboard: false,
      retainLocalCopy: true,
      protected: false,
      verifiedSaved,
      reason: 'Retain local is on, so onboard logs are kept on the vehicle as requested.',
      message:
        'Local copy saved and verified; onboard copy retained (retain local is on).',
    };
  }
  if (!verifiedSaved) {
    return {
      action: 'blocked-no-deletion-path',
      retainOnboard: true,
      deleteOnboard: false,
      retainLocalCopy: true,
      protected: false,
      verifiedSaved,
      reason:
        'The local copy has not been verified saved, and no verified onboard-deletion path exists, so the onboard copy is retained.',
      message:
        'Local copy not verified saved; onboard copy retained and nothing was deleted (no verified deletion path).',
    };
  }
  return {
    action: 'blocked-no-deletion-path',
    retainOnboard: true,
    deleteOnboard: false,
    retainLocalCopy: true,
    protected: false,
    verifiedSaved,
    reason:
      'Retain local is off, but there is no verified deletion path or deletion authorisation for onboard logs, so the onboard copy is retained instead of being deleted.',
    message:
      'Local copy verified saved; onboard copy retained because no verified deletion path is available (onboard logs are never deleted automatically).',
  };
}

export interface LocalLogRecord {
  id: string;
  savedAtMs: number;
  sizeBytes: number;
  pinned?: boolean;
  protected?: boolean;
}

export interface LocalRetentionPlan {
  /** Logs that must always be kept (including all pinned/protected logs). */
  keep: LocalLogRecord[];
  /** Non-protected logs exceeding retention hints, surfaced for manual review only. */
  candidatesForReview: LocalLogRecord[];
  protectedIds: string[];
  /** Always false: local files are never deleted automatically. */
  autoDelete: false;
}

/**
 * Evaluate local retention preferences without ever deleting files or
 * nominating pinned/protected logs for cleanup.
 */
export function planLocalRetention(
  logs: readonly LocalLogRecord[],
  opts: { retainLocal?: boolean | null; maxCount?: number | null; maxAgeMs?: number | null; nowMs?: number } = {},
): LocalRetentionPlan {
  const protectedIds: string[] = [];
  const keep: LocalLogRecord[] = [];
  const candidatesForReview: LocalLogRecord[] = [];

  if (opts.retainLocal !== false) {
    for (const log of logs) {
      if (log.pinned || log.protected) protectedIds.push(log.id);
      keep.push(log);
    }
    return { keep, candidatesForReview, protectedIds, autoDelete: false };
  }

  const nowMs = opts.nowMs ?? Date.now();
  const maxAgeMs =
    opts.maxAgeMs != null && Number.isFinite(opts.maxAgeMs) && opts.maxAgeMs >= 0 ? opts.maxAgeMs : null;
  const maxCount =
    opts.maxCount != null && Number.isInteger(opts.maxCount) && opts.maxCount >= 0 ? opts.maxCount : null;

  const sorted = [...logs].sort((a, b) => b.savedAtMs - a.savedAtMs);
  let nonProtectedKept = 0;

  for (const log of sorted) {
    if (log.pinned || log.protected) {
      protectedIds.push(log.id);
      keep.push(log);
      continue;
    }
    const tooOld = maxAgeMs !== null && nowMs - log.savedAtMs > maxAgeMs;
    const overCount = maxCount !== null && nonProtectedKept >= maxCount;
    if (tooOld || overCount) {
      candidatesForReview.push(log);
    } else {
      keep.push(log);
      nonProtectedKept++;
    }
  }

  return { keep, candidatesForReview, protectedIds, autoDelete: false };
}
