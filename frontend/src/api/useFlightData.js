import { useEffect, useState } from 'react';
import { gcsApi, vehicleRequest } from './gcsClient.js';

export function controllers({ vehicles = [], activeVehicleKey }) {
  const list = vehicles.filter((v) => v.identity.componentId === 1 && v.identity.autopilotCode !== 8);
  const connected = list.filter((v) => v.connectionStatus === 'connected' && v.heartbeatAgeMs < 4000);
  const selected = list.find((v) => v.identity.vehicleKey === activeVehicleKey);
  return {
    list,
    key: selected?.identity.vehicleKey ?? (connected.length === 1 ? connected[0].identity.vehicleKey : null),
  };
}

export function current(m) {
  return m?.freshness === 'current' && m.validity === 'valid' ? m.value : null;
}

export function useFlightData(key, connected) {
  const [data, setData] = useState(null);
  useEffect(() => {
    setData(null);
    if (!key || !connected) return;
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
        if (cancelled) break;
        await vehicleRequest(key, 'telemetry/rate', { msgId, hz }).catch(() => {});
      }
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      clearTimeout(start);
    };
  }, [key, connected]);
  return connected && key && data?.vehicleKey === key ? data : null;
}
