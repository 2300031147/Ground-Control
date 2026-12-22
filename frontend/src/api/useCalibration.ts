import { useCallback, useEffect, useState } from 'react';
import { gcsApi, loadSetup } from './gcsClient.ts';
import type { Fields, Setup } from '../contracts.ts';

interface CalibrationContext {
  key: string | null;
  isLive: boolean;
  parametersOpen: boolean;
  resetEditors: (data: Setup) => void;
  onShowToast: (message: string) => void;
}

export function useCalibration({ key, isLive, parametersOpen, onShowToast, resetEditors }: CalibrationContext) {
  const [setup, setSetup] = useState<Setup | null>(null);
  const [session, setSession] = useState<Fields | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [motorPropsRemoved, setMotorPropsRemoved] = useState(false);
  const [escPropsRemoved, setEscPropsRemoved] = useState(false);

  const active = session?.endedAtMs === null;
  const readSetup = useCallback(
    (data: Setup) => {
      if (data.vehicle.identity.vehicleKey !== key) throw Error('Controller changed. Refresh setup.');
      setSetup(data);
      resetEditors(data);
      setSession(data.sessions.at(-1) ?? null);
    },
    [key, resetEditors],
  );
  useEffect(() => {
    let stale = false;
    if (!isLive || !key) {
      setSyncing(false);
      setSetup(null);
      setSession(null);
      setMotorPropsRemoved(false);
      setEscPropsRemoved(false);
      return;
    }
    if (parametersOpen) return;
    setSyncing(true);
    setError('');
    loadSetup(key)
      .then((data) => {
        if (!stale) readSetup(data);
      })
      .catch((e) => {
        if (!stale) setError(e.message);
      })
      .finally(() => {
        if (!stale) setSyncing(false);
      });
    return () => {
      stale = true;
    };
  }, [key, isLive, parametersOpen, readSetup]);
  const sessionId = session?.sessionId;
  useEffect(() => {
    if (!isLive || busy || !active || !sessionId) return;

    let cancelled = false,
      timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const s = await gcsApi.getCalibrationSession(sessionId);
        if (!cancelled && s.vehicleKey === key && s.sessionId === sessionId) setSession(s);
      } catch (cause) {
        const e = cause instanceof Error ? cause : new Error(String(cause));

        if (!cancelled) setError(e.message);
      }
      if (!cancelled) timer = setTimeout(poll, 500);
    }
    poll();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isLive, key, busy, sessionId, active]);
  const run = async (fn: () => Promise<unknown>) => {
    if (busy || !isLive) return;
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (cause) {
      const e = cause instanceof Error ? cause : new Error(String(cause));

      setError(e.message);
      onShowToast(e.message);
    } finally {
      setBusy(false);
    }
  };
  return {
    setup,
    session,
    setSession,
    error,
    busy,
    syncing,
    motorPropsRemoved,
    setMotorPropsRemoved,
    escPropsRemoved,
    setEscPropsRemoved,
    active,
    readSetup,
    run,
  };
}
