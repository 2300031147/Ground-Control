import type { Fields, Vehicle, Link } from '../contracts.ts';
import { useCallback, useEffect, useRef, useState } from 'react';
import { controllers, isLive } from './controllers.ts';
import { connectGcsEvents, gcsApi } from './gcsClient.ts';
import { createRefreshQueue, subscribeWithRetry } from './connection.ts';

async function readSnapshot() {
  await gcsApi.health();
  const [linksRes, vehiclesRes, recRes] = await Promise.all([
    gcsApi.links().catch(() => ({ links: [] })),
    gcsApi.vehicles(),
    gcsApi.recordings().catch(() => ({ recordings: [] })),
  ]);

  return { linksRes, vehiclesRes, recRes };
}

export function useBackend() {
  const [backendStatus, setBackendStatus] = useState('disconnected');
  const [backendError, setBackendError] = useState('');
  const [links, setLinks] = useState<Link[]>([]);
  const [liveVehicles, setLiveVehicles] = useState<Vehicle[]>([]);
  const [activeVehicleKey, setActiveVehicleKey] = useState<string | null>(null);
  const [recordings, setRecordings] = useState<Fields[]>([]);
  const [connectionVersion, reconnect] = useState(0);
  const [alerts, setAlerts] = useState<Fields[]>([]);

  const session = useRef<ReturnType<typeof createRefreshQueue> | null>(null);
  const bootstrapBackend = useCallback(() => session.current?.refresh(), []);
  useEffect(() => {
    const queue = createRefreshQueue(
      readSnapshot,
      ({ linksRes, vehiclesRes, recRes }) => {
        setLinks(linksRes.links || []);
        const { list, key } = controllers(vehiclesRes);
        setLiveVehicles(list);
        setActiveVehicleKey((prev) =>
          list.some((v) => v.identity.vehicleKey === prev && isLive(v)) ? prev : key,
        );
        setRecordings(recRes.recordings || []);
        setBackendStatus('connected');
        setBackendError('');
      },
      (err) => {
        setBackendStatus('disconnected');
        setLiveVehicles([]);
        setBackendError(err instanceof Error ? err.message : 'Unable to reach GCS-Engine');
      },
    );
    session.current = queue;
    queue.refresh();
    const disconnectWs = subscribeWithRetry(
      connectGcsEvents,
      (evt) => {
        if (!evt?.type) return;
        if (evt.type === 'VehicleDiscovered' || evt.type === 'VehicleDisconnected') {
          queue.refresh();
        } else if (evt.type === 'DiagnosticRaised') {
          setAlerts((prev) => [
            {
              title: evt.payload?.code || 'Diagnostic Alert',
              message: evt.payload?.message || 'Check vehicle state',
              level: 'warn',
              time: new Date().toLocaleTimeString(),
            },
            ...prev.slice(0, 19),
          ]);
        }
      },
      (status, msg) => {
        if (status === 'connected') {
          setBackendStatus('connected');
          setBackendError('');
          queue.refresh();
        } else if (status === 'error' || status === 'disconnected') {
          setBackendStatus('disconnected');
          if (msg) setBackendError(msg);
        }
      },
    );

    const timer = setInterval(() => queue.poll(), 2000);
    return () => {
      clearInterval(timer);
      disconnectWs();
      queue.dispose();
      session.current = null;
    };
  }, [connectionVersion]);

  useEffect(() => setAlerts([]), [activeVehicleKey]);
  return {
    backendStatus,
    backendError,
    links,
    liveVehicles,
    activeVehicleKey,
    setActiveVehicleKey,
    recordings,
    setRecordings,
    connectionVersion,
    reconnect,
    alerts,
    setAlerts,
    bootstrapBackend,
  };
}
