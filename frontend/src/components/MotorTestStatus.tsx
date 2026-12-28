import React, { useEffect, useState } from 'react';
import { apiFetch, vehicleRequest } from '../api/gcsClient.ts';
import { auth } from '../api/operations.ts';

interface MotorTest {
  id: string;
  motor: number;
  vehicleKey: string;
  remainingMs: number;
  phase: 'pending' | 'active' | 'uncertain' | 'stopping';
}
interface Controls {
  flightCommands?: boolean;
  motorTests: MotorTest[];
  unavailable?: boolean;
}

// Poll independently of the selected vehicle and page. A failed poll must
// never clear the last known Stop button or imply that an output stopped.
export function useControlStatus(connected: boolean, motorsOpen: boolean) {
  const [status, set] = useState<Controls>({ motorTests: [] });
  useEffect(() => {
    let disposed = false;
    let timer: ReturnType<typeof setTimeout>;
    async function read() {
      let interval = motorsOpen ? 250 : 1200;
      try {
        const data = await apiFetch<Controls>('/api/controls/status');
        if (disposed) return;
        if (data.motorTests.length) interval = 200;
        set(old => !old.unavailable && !old.motorTests.length && !data.motorTests.length &&
          old.flightCommands === data.flightCommands ? old : data);
      } catch {
        if (!disposed) set(old => old.unavailable ? old : { motorTests: old.motorTests, unavailable: true });
      }
      if (!disposed) timer = setTimeout(read, interval);
    }
    if (connected) void read();
    return () => { disposed = true; clearTimeout(timer); };
  }, [connected, motorsOpen]);
  return connected ? status : { motorTests: status.motorTests, unavailable: true };
}

export function MotorTestStatus({ test, unavailable, notify }: {
  test: MotorTest;
  unavailable?: boolean;
  notify: (message: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function stop() {
    setBusy(true);
    try {
      await vehicleRequest(test.vehicleKey, 'setup/motor-stop', { auth, id: test.id });
      notify('Stop command accepted. Verify that the motor has stopped.');
    } catch {
      setError('Stop unconfirmed. Keep clear and check the motor.');
    } finally {
      setBusy(false);
    }
  }
  const phase = { pending: 'Awaiting response', active: 'Test window', uncertain: 'Motion unconfirmed', stopping: 'Stopping' };
  return (
    <section className="motor-test-status" role="alert">
      <div>
        <strong>Motor {test.motor} · {test.vehicleKey}</strong>
        <div>{unavailable ? 'Status unavailable. Keep clear.' :
          phase[test.phase] + ' · ' + Math.ceil(test.remainingMs / 1000) + ' s'}</div>
        {error && <div>{error}</div>}
      </div>
      <button className="btn-primary" disabled={busy || (!unavailable && test.phase === 'stopping')}
        onClick={stop}>Stop motor</button>
    </section>
  );
}
