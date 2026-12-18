import React, { useState } from 'react';
import { X, Wifi, Plus, Trash2, RefreshCw, AlertTriangle } from 'lucide-react';
import { gcsApi, getGcsConfig, saveGcsConfig } from '../api/gcsClient.js';

export default function ConnectionDrawer({
  mode, // 'connection' | 'alerts'
  onClose,
  backendStatus,
  backendError,
  links,
  onReconnect,
  onAddLink,
  onConnectLink,
  onDisconnectLink,
  onRemoveLink,
  alerts,
}) {
  const cfg = getGcsConfig();
  const [baseUrl, setBaseUrl] = useState(cfg.baseUrl);
  const [token, setToken] = useState(cfg.token);
  const [newLinkId, setNewLinkId] = useState('udp-sitl');
  const [newLinkType, setNewLinkType] = useState('udp');
  const [newPort, setNewPort] = useState('14550');

  const [devices,setDevices] = useState([]);
  const [path,setPath] = useState('');
  React.useEffect(()=>{
    if(newLinkType==='serial') gcsApi.serialDevices().then(r=>setDevices(r.devices)).catch(()=>setDevices([]));
  },[newLinkType]);

  const handleSave = (e) => {
    e.preventDefault();
    saveGcsConfig(baseUrl, token);
    onReconnect();
  };

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <div className="drawer-panel" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <h3 style={{ fontSize: 15, fontWeight: 600 }}>
            {mode === 'alerts' ? 'System Alerts & StatusText' : 'GCS-Engine Connection & Links'}
          </h3>
          <button type="button" className="nav-icon-pill" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        {mode === 'alerts' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {alerts.length === 0 ? (
              <div className="station-card" style={{ color: '#9CA3AF' }}>
                No active warnings or diagnostic alerts.
              </div>
            ) : (
              alerts.map((a, idx) => (
                <div key={idx} className="station-card" style={{ display: 'flex', gap: 10 }}>
                  <AlertTriangle size={15} color={a.level === 'error' ? '#EF4444' : '#F59E0B'} />
                  <div>
                    <div style={{ fontWeight: 600, fontSize: 11.5 }}>{a.title}</div>
                    <div style={{ color: '#9CA3AF', fontSize: 11, marginTop: 2 }}>{a.message}</div>
                    <div style={{ color: '#6B7280', fontSize: 10, marginTop: 3 }}>{a.time}</div>
                  </div>
                </div>
              ))
            )}
          </div>
        ) : (
          <>
            <div className="station-card" style={{ cursor: 'default' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
                  <Wifi size={15} color={backendStatus === 'connected' ? '#4ADE80' : '#F59E0B'} />
                  Backend Status
                </span>
                <span
                  className="status-chip"
                  style={{
                    color: backendStatus === 'connected' ? '#4ADE80' : '#F59E0B',
                  }}
                >
                  {backendStatus === 'connected' ? 'CONNECTED' : 'SIMULATION FALLBACK'}
                </span>
              </div>
              {backendError && (
                <div style={{ marginTop: 6, fontSize: 10.5, color: '#9CA3AF' }}>
                  {backendError}. Start backend with <code>npm run start:server</code> inside <code>GCS-Engine</code>.
                </div>
              )}
            </div>

            <form onSubmit={handleSave} className="station-card" style={{ cursor: 'default', display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ fontWeight: 600, fontSize: 12 }}>API Endpoint &amp; Bearer Token</div>
              <div>
                <div className="spec-label" style={{ marginBottom: 4 }}>HTTP BASE URL</div>
                <div className="param-pill">
                  <input
                    className="param-input"
                    value={baseUrl}
                    onChange={(e) => setBaseUrl(e.target.value)}
                    placeholder="Same-origin (/api) or http://127.0.0.1:48080"
                  />
                </div>
              </div>
              <div>
                <div className="spec-label" style={{ marginBottom: 4 }}>GCS_API_TOKEN</div>
                <div className="param-pill">
                  <input
                    className="param-input"
                    type="password"
                    value={token}
                    onChange={(e) => setToken(e.target.value)}
                  />
                </div>
              </div>
              <button type="submit" className="btn-primary">
                <RefreshCw size={13} /> Save &amp; Reconnect
              </button>
            </form>

            <div className="station-card" style={{ cursor: 'default', display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ fontWeight: 600, fontSize: 12 }}>Transport Links ({links.length})</div>
              {links.length === 0 ? (
                <div style={{ fontSize: 11, color: '#6B7280' }}>
                  No transport links registered on GCS-Engine yet.
                </div>
              ) : (
                links.map((link) => (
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
                        {link.state} · RX {link.bytesReceived ?? 0}B
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      {link.state === 'connected' ? (
                        <button type="button" className="btn-ghost" onClick={() => onDisconnectLink(link.linkId)}>
                          Disconnect
                        </button>
                      ) : (
                        <button type="button" className="btn-ghost" onClick={() => onConnectLink(link.linkId)}>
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

              <div style={{ borderTop: '1px solid rgba(255,255,255,0.07)', paddingTop: 10, display: 'grid', gridTemplateColumns: '1fr 80px 70px', gap: 6 }}>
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
                  onChange={(e) => {const t=e.target.value; setNewLinkType(t); setNewPort(t==='serial'?'57600':'14550'); setNewLinkId(t==='serial'?'radio':t+'-sitl');}}
                >
                  <option value="serial">Serial</option><option value="udp">UDP</option>
                  <option value="tcp">TCP</option>
                </select>
                <div className="param-pill">
                  <input
                    className="param-input"
                    value={newPort}
                    onChange={(e) => setNewPort(e.target.value)}
                    placeholder="14550"
                  />
                </div>
              </div>
              {newLinkType==='serial' && <label>Serial device · baud rate above
                <input className="param-input" value={path} list="device-list" placeholder="/dev/ttyUSB0" onChange={e=>setPath(e.target.value)}/>
                <datalist id="device-list">{devices.map(d=><option key={d.path} value={d.path}/>)}</datalist>
              </label>}
              <button type="button" className="btn-ghost" disabled={newLinkType==='serial'&&!path}
                onClick={() =>
                  onAddLink({
                    id: newLinkId,
                    type: newLinkType,
                    ...(newLinkType==='serial'?{path,baudRate:Number(newPort)}:
                      newLinkType==='udp'?{mode:'server',localPort:Number(newPort)}:{mode:'client',host:'127.0.0.1',port:Number(newPort)}),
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
