import type { Fields } from '../contracts.ts';
import { station, useRead, useTask } from './Tools.tsx';
import { ControllerScan } from './ControllerScan.tsx';
import { localSerial } from '../api/browserUsb.ts';
function UsbStatus({ links }: { links: any }) {
  const { data, error } = useRead('usb', 1300);
  const { run, feedback, busy } = useTask();
  const set = (enabled: boolean, radios = data?.radios) =>
    run(async () => {
      await station('usb', { enabled, radios });
      return enabled ? 'Scanning for controllers' : 'Scanning paused. Existing connections stay open.';
    });
  return (
    <section className="station-card tools" style={{ display: 'grid', gap: 8, cursor: 'default' }}>
      <div className="usb-scan-heading">
        <strong>USB controllers and telemetry radios</strong>
        <ControllerScan discovery={data && {
          runtime: data.runtime, enabled: data.enabled, ports: data.ports, candidates: data.candidates ?? [],
        }} />
      </div>
      {data && (
        <>
          <label>
            <span>
              <input
                type="checkbox"
                checked={data.enabled}
                disabled={busy}
                onChange={(e) => set(e.target.checked)}
              />{' '}
              Connect automatically when plugged in
            </span>
          </label>
          <label>
            <input
              type="checkbox"
              checked={!!data.radios}
              disabled={busy || !data.enabled || data.radios === undefined}
              onChange={(e) => set(data.enabled, e.target.checked)}
            />{' '}
            Detect telemetry radios and common USB serial adapters
          </label>
          <small>
            Listens for an autopilot heartbeat before sending. Disable radio scanning for unrelated serial
            equipment. For a rapid swap on one radio, disconnect the old aircraft and start a new session
            before powering the next one.
          </small>
          {data.enabled &&
            data.candidates?.map((device: { id: string; path: string; label: string }) => (
              <div key={device.id}>
                <p>
                  {device.path} · {device.label || 'Unrecognized USB device'}
                </p>
                <button
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      if (
                        !confirm(
                          'Is ' +
                            device.path +
                            ' your flight controller? Scan this port for a MAVLink heartbeat only if it is.',
                        )
                      )
                        return;
                      await station('usb/scan-controller', { id: device.id });
                      return 'Scanning ' + device.path + ' for a controller';
                    })
                  }
                >
                  Scan as flight controller
                </button>
              </div>
            ))}
          {data.ports.map((p: any) => (
            <div key={p.path}>
              {p.path} · {p.radio ? 'Radio adapter' : 'USB'} · {p.baudRate} baud ·{' '}
              {p.state === 'connected'
                ? 'Controller connected'
                : p.state === 'waiting'
                  ? 'Waiting for aircraft heartbeat'
                  : p.state}
              {p.state === 'waiting' && (
                <p>
                  {links.find((l: any) => l.linkId === p.linkId)?.bytesReceived > 0
                    ? 'Receiving serial data. Checking for MAVLink.'
                    : !p.radio
                      ? 'Scanning USB baud rates automatically.'
                      : 'Scanning baud rates. Check that the paired air radio and controller are powered.'}
                </p>
              )}
              <small style={{ display: 'block' }}>{p.linkId}</small>
              {p.accessDenied && window.requestSerialAccess && /^\/dev\/tty(?:ACM|USB)\d+$/.test(p.path) && (
                <div>
                  <p>Linux blocked this port before the controller could respond.</p>
                  <button
                    className="btn-primary"
                    disabled={busy || !data.enabled}
                    onClick={() => run(() => window.requestSerialAccess!(p.path))}
                  >
                    Set up USB access
                  </button>
                  <small style={{ display: 'block' }}>
                    Choose temporary access or one-time setup where supported. Linux will ask for
                    administrator approval.
                  </small>
                </div>
              )}
              {!p.accessDenied && data.enabled && (!p.radio || data.radios) && p.baudRate && (
                <button
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      if (
                        !confirm(
                          'Disconnect this session and forget its active trust? Only continue with the aircraft disarmed.',
                        )
                      )
                        return;
                      await station('usb/switch', { linkId: p.linkId });
                      return 'Listening for a new controller';
                    })
                  }
                >
                  Start new controller session
                </button>
              )}
              <p>{p.detail}</p>
            </div>
          ))}
          {data.enabled && !data.ports.length && !data.candidates?.length && (
            data.runtime === 'docker' ? (
              localSerial() ? <p>Docker uses the selected browser port for MAVLink. Firmware requires the native desktop app.</p> :
              <p>For USB, open localhost:5173 in Chrome or Edge, or run <code>start-docker-windows.cmd</code> on Windows.</p>
            ) : <p>Waiting for USB controller or radio</p>
          )}
          {data.ports.some((p: any) => ['retry', 'paused'].includes(p.state)) && (
            <button onClick={() => set(true)}>Retry USB connections</button>
          )}
          {data.error && <p role="alert">{data.error}</p>}
        </>
      )}
      {error && <small>USB discovery unavailable · {error}</small>}
      {feedback}
    </section>
  );
}
import React, { useState } from 'react';
import { X, Plus, Trash2, AlertTriangle, ChevronRight } from 'lucide-react';
import { gcsApi } from '../api/gcsClient.ts';
import { SITL_PRESETS, findSitlPreset, sitlLinkConfig } from '../planning/sitlPresets.ts';

interface ConnectionDrawerProps {
  mode: any;
  onClose: () => void;
  backendStatus: string;
  links: any;
  onAddLink: (config: Fields) => void;
  onConnectLink: (value: string) => void;
  onDisconnectLink: (value: string) => void;
  onRemoveLink: (value: string) => void;
  alerts: any;
  onClearAlerts?: () => void;
  onAlertClick?: (alert: Fields) => void;
  getAlertLabel?: (alert: Fields) => string;
}

export default function ConnectionDrawer({
  mode, // 'connection' | 'alerts'
  onClose,
  backendStatus,
  links,
  onAddLink,
  onConnectLink,
  onDisconnectLink,
  onRemoveLink,
  alerts,
  onClearAlerts,
  onAlertClick,
  getAlertLabel,
}: ConnectionDrawerProps) {
  const [newLinkId, setNewLinkId] = useState('udp-link');
  const [newLinkType, setNewLinkType] = useState('udp');
  const [newPort, setNewPort] = useState('14550');

  const [devices, setDevices] = useState<Fields[]>([]);
  const [path, setPath] = useState('');
  React.useEffect(() => {
    if (newLinkType === 'serial')
      gcsApi
        .serialDevices()
        .then((r) => setDevices(r.devices))
        .catch(() => setDevices([]));
  }, [newLinkType]);

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <div className="drawer-panel" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <h3 style={{ fontSize: 15, fontWeight: 600 }}>
            {mode === 'alerts' ? 'System Alerts & Status Text' : 'GCS-Engine Connection & Links'}
          </h3>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {mode === 'alerts' && alerts.length > 0 && onClearAlerts && (
              <button
                type="button"
                className="btn-ghost"
                onClick={onClearAlerts}
                title="Clear all notifications and warnings"
                style={{ padding: '4px 9px', fontSize: 11 }}
              >
                <Trash2 size={12} /> Clear all
              </button>
            )}
            <button type="button" className="nav-icon-pill" onClick={onClose}>
              <X size={16} />
            </button>
          </div>
        </div>

        {mode === 'alerts' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {alerts.length === 0 ? (
              <div className="station-card" style={{ color: '#9CA3AF' }}>
                No active warnings or diagnostic alerts.
              </div>
            ) : (
              alerts.map((a: any, idx: number) => {
                const targetLabel = getAlertLabel?.(a);
                return (
                  <button
                    key={idx}
                    type="button"
                    className="station-card alert-item-btn"
                    onClick={() => onAlertClick?.(a)}
                    title={targetLabel ? `Go to ${targetLabel}` : 'Open related page'}
                  >
                    <AlertTriangle
                      size={15}
                      color={a.level === 'error' ? '#EF4444' : '#F59E0B'}
                      style={{ flexShrink: 0, marginTop: 1 }}
                    />
                    <div style={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
                      <div style={{ fontWeight: 600, fontSize: 11.5 }}>{a.title}</div>
                      <div style={{ color: '#9CA3AF', fontSize: 11, marginTop: 2 }}>{a.message}</div>
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 8,
                          marginTop: 5,
                        }}
                      >
                        <span style={{ color: '#6B7280', fontSize: 10 }}>{a.time}</span>
                        {targetLabel && (
                          <span className="alert-target-hint">
                            Open {targetLabel} <ChevronRight size={11} />
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        ) : (
          <>
            {backendStatus === 'connected' && <UsbStatus links={links} />}
            <div
              className="station-card"
              style={{ cursor: 'default', display: 'flex', flexDirection: 'column', gap: 10 }}
            >
              <div style={{ fontWeight: 600, fontSize: 12 }}>Transport Links ({links.length})</div>
              {links.length === 0 ? (
                <div style={{ fontSize: 11, color: '#6B7280' }}>
                  No transport links registered on GCS-Engine yet.
                </div>
              ) : (
                links.map((link: any) => (
                  <div
                    key={link.linkId}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '6px 8px',
                      background: '#111317',
                      borderRadius: 8,
                      border: '1px solid rgba(255,255,255,0.06)',
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 11.5 }}>{link.linkId}</div>
                      <div style={{ fontSize: 10, color: '#9CA3AF' }}>
                        {link.linkId.startsWith('usb-') && link.state === 'connected'
                          ? 'Port open'
                          : link.state}{' '}
                        · RX {link.bytesReceived ?? 0}B
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      {link.state === 'connected' ? (
                        <button
                          type="button"
                          className="btn-ghost"
                          onClick={() => onDisconnectLink(link.linkId)}
                        >
                          Disconnect
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn-ghost"
                          onClick={() => onConnectLink(link.linkId)}
                        >
                          Connect
                        </button>
                      )}
                      <button type="button" className="btn-ghost" onClick={() => onRemoveLink(link.linkId)}>
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>
                ))
              )}

              <div
                style={{
                  borderTop: '1px solid rgba(255,255,255,0.07)',
                  paddingTop: 10,
                  display: 'grid',
                  gridTemplateColumns: '1fr 80px 70px',
                  gap: 6,
                }}
              >
                <div className="param-pill">
                  <input
                    className="param-input"
                    value={newLinkId}
                    onChange={(e) => setNewLinkId(e.target.value)}
                    placeholder="link-id"
                  />
                </div>
                <select
                  className="site-select"
                  style={{ padding: '4px 8px', fontSize: 11 }}
                  value={newLinkType}
                  onChange={(e) => {
                    const t = e.target.value;
                    setNewLinkType(t);
                    setNewPort(t === 'serial' ? '115200' : '14550');
                    setNewLinkId(t === 'serial' ? 'serial-link' : t + '-link');
                  }}
                >
                  <option value="serial">Serial</option>
                  <option value="udp">UDP</option>
                  <option value="tcp">TCP</option>
                </select>
                <div className="param-pill">
                  <input
                    className="param-input"
                    aria-label={newLinkType === 'serial' ? 'Baud rate' : 'Port'}
                    list={newLinkType === 'serial' ? 'serial-rates' : undefined}
                    value={newPort}
                    onChange={(e) => setNewPort(e.target.value)}
                    placeholder="14550"
                  />
                </div>
              </div>
              <label style={{ display: 'grid', gap: 4, fontSize: 11, color: '#9CA3AF' }}>
                Connect a simulated vehicle (SITL)
                <select
                  className="site-select"
                  style={{ padding: '4px 8px', fontSize: 11 }}
                  value=""
                  onChange={(e) => {
                    const preset = findSitlPreset(e.target.value);
                    if (!preset) return;
                    setNewLinkId(preset.link.id);
                    setNewLinkType(preset.link.type);
                    setNewPort(String(preset.link.port));
                    onAddLink(sitlLinkConfig(preset));
                  }}
                >
                  <option value="">Start a simulator preset…</option>
                  {SITL_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label} · {p.link.type.toUpperCase()} {p.link.mode === 'server' ? `:${p.link.port}` : `→ ${p.link.host ?? '127.0.0.1'}:${p.link.port}`}
                    </option>
                  ))}
                </select>
                <span>
                  Run the simulator first (e.g. <code>{findSitlPreset('sitl-ardupilot-copter')?.command}</code>), then
                  pick its preset here; the link is added and connects automatically.
                </span>
              </label>
              {newLinkType === 'serial' && (
                <label>
                  Serial device · manual baud rate above
                  <datalist id="serial-rates">
                    {[115200, 57600, 230400, 460800, 921600, 38400, 19200, 9600].map((rate) => (
                      <option key={rate} value={rate} />
                    ))}
                  </datalist>
                  <input
                    className="param-input"
                    value={path}
                    list="device-list"
                    placeholder="/dev/ttyUSB0"
                    onChange={(e) => setPath(e.target.value)}
                  />
                  <datalist id="device-list">
                    {devices.map((d) => (
                      <option key={d.path} value={d.path} />
                    ))}
                  </datalist>
                </label>
              )}
              <button
                type="button"
                className="btn-ghost"
                disabled={newLinkType === 'serial' && !path}
                onClick={() =>
                  onAddLink({
                    id: newLinkId,
                    type: newLinkType,
                    ...(newLinkType === 'serial'
                      ? { path, baudRate: Number(newPort) }
                      : newLinkType === 'udp'
                        ? { mode: 'server', localPort: Number(newPort) }
                        : { mode: 'client', host: '127.0.0.1', port: Number(newPort) }),
                    autoConnect: true,
                  })
                }
              >
                <Plus size={13} /> Add &amp; Connect Link
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
