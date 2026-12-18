import React from 'react';
import { Search, MoreVertical, Disc } from 'lucide-react';
import { FRAME_LINES, formatDurationMs } from '../data/mockMissionData.js';

function DroneQuadIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
      <circle cx="6" cy="6" r="2.5" />
      <circle cx="18" cy="6" r="2.5" />
      <circle cx="6" cy="18" r="2.5" />
      <circle cx="18" cy="18" r="2.5" />
      <path d="M8 8l8 8M16 8l-8 8" strokeLinecap="round" />
      <rect x="9.5" y="9.5" width="5" height="5" rx="1.2" fill="currentColor" stroke="none" />
    </svg>
  );
}

function BatteryIndicator({ pct }) {
  const color = pct > 40 ? '#4ADE80' : pct > 20 ? '#F59E0B' : '#EF4444';
  return (
    <div className="battery-pill tabular">
      <div className="battery-icon-box">
        <div
          className="battery-fill"
          style={{ width: `${Math.max(8, Math.min(100, pct))}%`, background: color }}
        />
      </div>
      <span>{Math.round(pct)}%</span>
    </div>
  );
}

export default function DockingSidebar({
  stations,
  selectedStationId,
  onSelectStation,
  searchQuery,
  onSearchChange,
  onChangeFrameLine,
  liveVehicles,
  activeVehicleKey,
  onSelectLiveVehicle,
}) {
  const q = searchQuery.trim().toLowerCase();
  const filteredStations = stations.filter(
    (s) =>
      !q ||
      s.name.toLowerCase().includes(q) ||
      s.drone.name.toLowerCase().includes(q),
  );

  return (
    <aside className="dock-sidebar" aria-label="Docking Stations & Fleet">
      <div className="search-box">
        <Search size={14} color="#6B7280" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="Search here..."
          aria-label="Search docking stations or drones"
        />
      </div>

      {liveVehicles.length > 0 && (
        <>
          <div className="sidebar-section-title" style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>MAVLink Vehicles</span>
            <span style={{ color: '#4ADE80', fontSize: 10 }}>{liveVehicles.filter(v=>v.connectionStatus==='connected').length} LIVE</span>
          </div>
          {liveVehicles.map((v) => {
            const key = v.identity?.vehicleKey;
            const isSelected = key === activeVehicleKey;
            return (
              <div
                key={key}
                className={`station-card ${isSelected ? 'selected' : ''}`}
                onClick={() => onSelectLiveVehicle(key)}
              >
                <div className="station-header">
                  <div className="station-title-row">
                    <Disc size={14} color={v.connectionStatus === 'connected' ? '#4ADE80' : '#F59E0B'} />
                    <span>Sys {v.identity?.systemId}:{v.identity?.componentId}</span>
                  </div>
                  <span className="status-chip">{v.identity.firmwareFamily || 'MAVLink'}</span>
                </div>
                <div className="station-meta-row">
                  <span style={{ fontSize: 10, color: '#9CA3AF' }}>{key}</span>
                  <span style={{ fontSize: 10, color: v.connectionStatus === 'connected' ? '#4ADE80' : '#9CA3AF' }}>
                    {v.connectionStatus === 'connected' ? 'LINKED' : 'OFFLINE'}
                  </span>
                </div>
              </div>
            );
          })}
        </>
      )}

      <div className="sidebar-section-title">{activeVehicleKey ? 'Live controller selected' : 'Docking Station'}</div>

      {filteredStations.map((station) => {
        const isSelected = station.id === selectedStationId;
        const d = station.drone;
        return (
          <React.Fragment key={station.id}>
            <div
              className={`station-card ${isSelected ? 'selected' : ''}`}
              onClick={() => onSelectStation(station.id)}
            >
              <div className="station-header">
                <div className="station-title-row">
                  <DroneQuadIcon />
                  <span>{station.name}</span>
                </div>
                <MoreVertical size={14} color="#6B7280" />
              </div>
              <div className="station-meta-row">
                <span className="status-chip">{station.status}</span>
                <BatteryIndicator pct={station.batteryPct} />
              </div>
            </div>

            {isSelected && (
              <div className="drone-detail-card">
                <div className="drone-detail-top">
                  <div>
                    <div className="drone-name">{d.name}</div>
                    <div className="drone-mah tabular">
                      {d.mahUsed}/{d.mahTotal} Mah
                    </div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div className="spec-label" style={{ marginBottom: 4 }}>BATTERY</div>
                    <BatteryIndicator pct={d.batteryPct} />
                  </div>
                </div>

                <div className="drone-specs-grid tabular">
                  <div className="spec-col">
                    <div>
                      <div className="spec-label">SPEED</div>
                      <div className="spec-val">{d.speedMS} m/s</div>
                    </div>
                    <div>
                      <div className="spec-label">FLIGHT TIME</div>
                      <div className="spec-val">{formatDurationMs(d.flightTimeSec)}</div>
                    </div>
                    <div>
                      <div className="spec-label">HEIGHT</div>
                      <div className="spec-val">{d.heightM} m</div>
                    </div>
                    <div>
                      <div className="spec-label">ZONE</div>
                      <div className="spec-val">
                        <span
                          className="zone-dot"
                          style={{
                            background: d.zone === 'Green' ? '#4ADE80' : '#F59E0B',
                          }}
                        />
                        {d.zone}
                      </div>
                    </div>
                  </div>

                  <div className="spec-col">
                    <div>
                      <div className="spec-label">LENS</div>
                      <div className="spec-val">{d.lensMm} mm</div>
                    </div>
                    <div>
                      <div className="spec-label">ISO</div>
                      <div className="spec-val">{d.iso}</div>
                    </div>
                    <div>
                      <div className="spec-label">SHUTTER</div>
                      <div className="spec-val">{d.shutter}</div>
                    </div>
                    <div>
                      <div className="spec-label">Weight</div>
                      <div className="spec-val">{d.weightKg} kg</div>
                    </div>
                  </div>

                  <div className="spec-col">
                    <div>
                      <div className="spec-label" style={{ marginBottom: 4 }}>FRAME LINE</div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                        {FRAME_LINES.map((fl) => (
                          <button
                            key={fl}
                            type="button"
                            className={`frame-line-btn ${d.frameLine === fl ? 'active' : ''}`}
                            onClick={() => onChangeFrameLine(station.id, fl)}
                          >
                            {fl}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </React.Fragment>
        );
      })}
    </aside>
  );
}
