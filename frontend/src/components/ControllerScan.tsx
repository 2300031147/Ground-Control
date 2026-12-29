import React, { useState } from 'react';
import { ScanLine } from 'lucide-react';
import { apiFetch } from '../api/gcsClient.ts';

interface Discovery {
  enabled: boolean;
  runtime?: string;
  error?: string;
  ports: { path: string; state: string; accessDenied?: boolean }[];
  candidates: { path: string }[];
}

function scanMessage({ ports, candidates, runtime }: Discovery) {
  const denied = ports.find(p => p.accessDenied);
  if (denied) return 'Access denied on ' + denied.path + '. Close other ground stations and check permissions.';
  if (candidates.length) return 'Select an unrecognized port in Connections to check its heartbeat.';
  if (!ports.length) return runtime === 'docker'
    ? 'No USB port in Docker. On Windows, launch start-docker-windows.cmd on the host.'
    : 'No controller port found. Check the USB data cable and driver.';
  return ports.map(p => p.path + ' · ' + (p.state === 'connected' ? 'Controller connected' :
    p.state === 'waiting' ? 'Waiting for heartbeat' : p.state)).join(', ');
}

export function ControllerScan({ disabled, openConnections }: {
  disabled?: boolean;
  openConnections?: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  async function scan() {
    if (busy || disabled) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      let status = await apiFetch<Discovery>('/api/usb/scan', { method: 'POST', body: '{}' });
      if (!status.enabled) {
        if (!confirm('USB discovery is paused. Enable automatic connections and scan now?')) return;
        status = await apiFetch<Discovery>('/api/usb', { method: 'POST', body: JSON.stringify({ enabled: true }) });
      }
      if (status.error) throw Error(status.error);
      setMessage(scanMessage(status));
      if (status.candidates.length || status.ports.some(p => p.accessDenied || p.state === 'paused')) openConnections?.();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'USB scan failed');
    } finally {
      setBusy(false);
    }
  }
  React.useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(''), 6500);
    return () => clearTimeout(timer);
  }, [message]);
  return (
    <div className="controller-scan">
      <button type="button" className="btn-primary" onClick={scan} disabled={disabled || busy}
        title={disabled ? 'Connect to GCS-Engine first' : 'Scan USB ports for a flight controller or telemetry radio'}>
        <ScanLine size={15} /> {busy ? 'Scanning…' : 'Scan for FC'}
      </button>
      {message && <small role="status">{message}</small>}
      {error && <small role="alert">{error}</small>}
    </div>
  );
}
