import React, { useState, useSyncExternalStore } from 'react';
import { ScanLine } from 'lucide-react';
import { apiFetch } from '../api/gcsClient.ts';
import { useRead } from '../api/useRead.ts';
import {
  browserUsbState, subscribeBrowserUsb, localSerial, connectBrowserUsb, disconnectBrowserUsb,
} from '../api/browserUsb.ts';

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
    ? 'Open localhost:5173 in Chrome or Edge for browser USB, or run start-docker-windows.cmd on Windows.'
    : 'No controller port found. Check the USB data cable and driver.';
  return ports.map(p => p.path + ' · ' + (p.state === 'connected' ? 'Controller connected' :
    p.state === 'waiting' ? 'Waiting for heartbeat' : p.state)).join(', ');
}

export function ControllerScan({ disabled, openConnections, discovery }: {
  disabled?: boolean;
  openConnections?: () => void;
  discovery?: Discovery;
}) {
  const { data } = useRead(disabled || discovery ? null : 'usb');
  const [scanned, setScanned] = useState<Discovery>();
  const status = discovery ?? scanned ?? data;
  const browser = useSyncExternalStore(subscribeBrowserUsb, browserUsbState, browserUsbState);
  const docker = status?.runtime === 'docker';
  const browserReady = docker && !!localSerial();
  const direct = browserReady && !status?.ports?.length && !status?.candidates?.length;
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  async function scan() {
    if (busy || disabled) return;
    if (direct) {
      setError('');
      setMessage('');
      return connectBrowserUsb();
    }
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
      setScanned(status);
      if (status.runtime === 'docker' && !status.ports.length && !status.candidates.length && localSerial()) {
        setMessage('Select Scan for FC to choose a USB port on this computer.');
        return;
      }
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
  if (browser.phase !== 'idle') {
    const labels = {
      choosing: 'Choose your controller in the browser.',
      opening: 'Opening browser USB…',
      waiting: 'USB open · Waiting for a MAVLink heartbeat',
      connected: 'Controller connected · Browser USB',
      closing: 'Closing browser USB…',
    };
    return (
      <div className="controller-scan">
        <small role="status">{labels[browser.phase]}</small>
        {['waiting', 'connected'].includes(browser.phase) &&
          <button className="btn-ghost" onClick={disconnectBrowserUsb}>Disconnect browser USB</button>}
      </div>
    );
  }
  return (
    <div className="controller-scan">
      <button type="button" className="btn-primary" onClick={scan} disabled={disabled || busy}
        title={disabled ? 'Connect to GCS-Engine first' : direct ? 'Choose a local USB port' : 'Scan USB ports for a flight controller or telemetry radio'}>
        <ScanLine size={15} /> {busy ? 'Scanning…' : direct && discovery ? 'Connect via browser USB' : 'Scan for FC'}
      </button>
      {direct && <small>Choose the FC’s COM port in your browser. Keep this tab open.</small>}
      {browserReady && !direct && <button className="btn-ghost" disabled={disabled || busy}
        onClick={connectBrowserUsb}>Connect via browser USB</button>}
      {browser.error && <small role="alert">{browser.error}</small>}
      {message && <small role="status">{message}</small>}
      {error && <small role="alert">{error}</small>}
    </div>
  );
}
