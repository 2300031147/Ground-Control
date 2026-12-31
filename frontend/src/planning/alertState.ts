import type { StatusText } from '../contracts.ts';
import { FRESH_STATUS_TEXT_MS } from './flightReadiness.ts';

// Three separate concerns that a single timestamp cutoff used to conflate:
// - notifications: displayed messages the operator has not acknowledged yet.
//   Clearing acknowledges exactly the displayed instances.
// - active faults: conditions with fresh controller evidence right now.
//   Acknowledgement never suppresses these, and they stop being active when
//   fresh evidence no longer reports them (stale text or healthy sensors).
// - history: everything else, retained for review but never shown as a
//   current fault.

export function warningKey(w: StatusText): string {
  return w.receivedAtMs + '|' + w.text;
}

export interface AlertPartition {
  notifications: StatusText[];
  activeFaults: StatusText[];
  history: StatusText[];
}

export function partitionWarnings(
  warnings: StatusText[],
  acknowledged: ReadonlySet<string>,
  nowMs: number,
): AlertPartition {
  const notifications: StatusText[] = [];
  const activeFaults: StatusText[] = [];
  const history: StatusText[] = [];
  for (const w of warnings) {
    if (!acknowledged.has(warningKey(w))) notifications.push(w);
    if (nowMs - w.receivedAtMs <= FRESH_STATUS_TEXT_MS) activeFaults.push(w);
    else history.push(w);
  }
  return { notifications, activeFaults, history };
}

/** Keys acknowledging exactly the currently displayed warning instances. */
export function acknowledgeWarnings(warnings: StatusText[]): Set<string> {
  return new Set(warnings.map(warningKey));
}
