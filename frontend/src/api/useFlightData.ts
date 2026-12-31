import type { Measurement, Snapshot } from '../contracts.ts';
import { useEffect, useRef, useState } from 'react';
import { gcsApi, vehicleRequest } from './gcsClient.ts';
import { shouldCommitTelemetry } from '../planning/telemetryDisplay.ts';

export { controllers } from './controllers.ts';

export function current<T = any>(m?: Measurement<T> | Record<string, any> | null) {
  return m?.freshness === 'current' && m.validity === 'valid' ? m.value : null;
}

// Stop scheduling measurement requests before a manual link close.
const rateSessions = new Map<string, { stopped: boolean }>();
export function cancelRates(key: string) {
  const session = rateSessions.get(key);
  if (session) session.stopped = true;
}
// displayHz throttles only React state commits; polling stays at 300 ms so
// no telemetry is discarded. Undefined/0 commits every poll, as before.
export function useFlightData(
  key: string | null,
  connected: boolean,
  backendStreams: boolean,
  displayHz?: number,
) {
  const [data, setData] = useState<Snapshot | null>(null);
  const displayHzRef = useRef(displayHz);
  displayHzRef.current = displayHz;
  useEffect(() => {
    setData(null);
    if (!key || !connected) return;
    const session = { stopped: false };
    rateSessions.set(key, session);
    let cancelled = false,
      timer: ReturnType<typeof setTimeout>;
    let committed: Snapshot | null = null;
    async function poll() {
      try {
        const snapshot = await gcsApi.telemetry(key!);
        if (!cancelled && snapshot.vehicleKey === key) {
          if (shouldCommitTelemetry(committed, snapshot, displayHzRef.current)) {
            committed = snapshot;
            setData(snapshot);
          }
        }
      } catch {
        committed = null;
        if (!cancelled) setData(null);
      }
      if (!cancelled) timer = setTimeout(poll, 300);
    }
    poll();
    // Request only live measurements. No parameter writes or calibration on connect.
    const start = setTimeout(async () => {
      if (backendStreams) return;
      for (const [msgId, hz] of [
        [1, 1],
        [30, 4],
        [116, 3],
        [27, 2],
        [65, 2],
        [147, 1],
        [74, 2],
        [33, 1],
        [24, 1],
      ]) {
        if (cancelled || session.stopped) break;
        try {
          await vehicleRequest(key, 'telemetry/rate', { msgId, hz });
        } catch {
          if (session.stopped || cancelled) break;
        }
      }
    }, 300);
    return () => {
      cancelled = true;
      if (rateSessions.get(key) === session) rateSessions.delete(key);
      clearTimeout(timer);
      clearTimeout(start);
    };
  }, [key, connected, backendStreams]);
  return connected && key && data?.vehicleKey === key ? data : null;
}
