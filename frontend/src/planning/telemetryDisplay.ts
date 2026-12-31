// Pure commit/defer decision for telemetry display updates.
//
// Polling continues at the hook's poll rate regardless of this decision, so
// no telemetry is discarded: a deferred snapshot is simply not committed to
// React state yet, and the next poll after the display interval commits the
// then-current snapshot. Updates that must never wait for the interval —
// the first snapshot, new/changed status texts, and armed/connection
// changes — always commit immediately.

export interface TelemetryStatusTextLike {
  text: string;
  severity?: number;
  receivedAtMs?: number;
}

export interface TelemetryDisplaySnapshotLike {
  vehicleKey?: string;
  capturedAtMs?: number;
  recentStatusTexts?: readonly TelemetryStatusTextLike[] | null;
  flight?: { armed?: boolean | null } | null;
  connectionStatus?: string | null;
  connection?: string | null;
  vehicle?: { connectionStatus?: string | null } | null;
  [key: string]: unknown;
}

export type TelemetryCommitReason =
  | 'first'
  | 'status-text'
  | 'armed'
  | 'connection'
  | 'interval'
  | 'unthrottled'
  | 'defer';

export interface TelemetryCommitDecision {
  commit: boolean;
  reason: TelemetryCommitReason;
}

function statusTextKey(texts: readonly TelemetryStatusTextLike[] | null | undefined): string {
  return (texts ?? [])
    .map((t) => `${t.receivedAtMs ?? ''}|${t.severity ?? ''}|${t.text ?? ''}`)
    .join('\n');
}

function connectionState(snapshot: TelemetryDisplaySnapshotLike): string {
  return (
    snapshot.connectionStatus ??
    snapshot.connection ??
    snapshot.vehicle?.connectionStatus ??
    ''
  );
}

export function telemetryCommitDecision(
  previous: TelemetryDisplaySnapshotLike | null | undefined,
  next: TelemetryDisplaySnapshotLike,
  displayHz?: number | null,
  nowMs?: number,
): TelemetryCommitDecision {
  // The first snapshot always commits so the display has state to show.
  if (!previous) return { commit: true, reason: 'first' };

  // Unset/zero/invalid displayHz means "commit every poll" (prior behaviour).
  if (displayHz === undefined || displayHz === null || !(displayHz > 0))
    return { commit: true, reason: 'unthrottled' };

  // These changes are never deferred behind the display interval.
  if (statusTextKey(previous.recentStatusTexts) !== statusTextKey(next.recentStatusTexts))
    return { commit: true, reason: 'status-text' };
  if ((previous.flight?.armed ?? null) !== (next.flight?.armed ?? null))
    return { commit: true, reason: 'armed' };
  if (
    connectionState(previous) !== connectionState(next) ||
    (previous.vehicleKey ?? '') !== (next.vehicleKey ?? '')
  )
    return { commit: true, reason: 'connection' };

  const intervalMs = 1000 / displayHz;
  const lastCommitMs = previous.capturedAtMs;
  const atMs = nowMs ?? next.capturedAtMs ?? Date.now();
  if (lastCommitMs === undefined || atMs - lastCommitMs >= intervalMs)
    return { commit: true, reason: 'interval' };
  return { commit: false, reason: 'defer' };
}

export function shouldCommitTelemetry(
  previous: TelemetryDisplaySnapshotLike | null | undefined,
  next: TelemetryDisplaySnapshotLike,
  displayHz?: number | null,
  nowMs?: number,
): boolean {
  return telemetryCommitDecision(previous, next, displayHz, nowMs).commit;
}
