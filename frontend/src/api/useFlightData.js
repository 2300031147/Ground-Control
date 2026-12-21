import { useEffect, useState } from 'react';
import { gcsApi, vehicleRequest } from './gcsClient.js';

export function controllers({ vehicles = [], activeVehicleKey }) {
  const candidates = vehicles.filter((v) => v.identity.componentId === 1 && v.identity.autopilotCode !== 8);
  // Each plug gets a new identity. Keep historical USB sessions out of the live picker.
  const previousUsb = candidates.filter(
    (v) => v.identity.linkId?.startsWith('usb-') && v.connectionStatus === 'disconnected',
  );
  const list = candidates.filter((v) => !previousUsb.includes(v));
  if (!list.length && previousUsb.length) list.push(previousUsb.at(-1));
  const connected = list.filter((v) => v.connectionStatus === 'connected' && v.heartbeatAgeMs < 4000);
  const selected = connected.find((v) => v.identity.vehicleKey === activeVehicleKey);
  return {
    list,
    key:
      selected?.identity.vehicleKey ??
      (connected.length === 1
        ? connected[0].identity.vehicleKey
        : (list.find((v) => v.identity.vehicleKey === activeVehicleKey)?.identity.vehicleKey ??
          (list.length === 1 ? list[0].identity.vehicleKey : null))),
  };
}

export function current(m) {
  return m?.freshness === 'current' && m.validity === 'valid' ? m.value : null;
}

// Stop scheduling measurement requests before a manual link close.
const rateSessions = new Map();
export function cancelRates(key) {
  const session = rateSessions.get(key);
  if (session) session.stopped = true;
}
export function useFlightData(key, connected, backendStreams) {
  const [data, setData] = useState(null);
  useEffect(() => {
    setData(null);
    if (!key || !connected) return;
    const session = { stopped: false };
    rateSessions.set(key, session);
    let cancelled = false,
      timer;
    async function poll() {
      try {
        const snapshot = await gcsApi.telemetry(key);
        if (!cancelled && snapshot.vehicleKey === key) setData(snapshot);
      } catch {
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
