import type { Vehicle } from '../contracts.ts';
import React from 'react';
import { Search, Disc } from 'lucide-react';
import { ControllerScan } from './ControllerScan.tsx';
interface DockingSidebarProps {
  backendConnected: boolean;
  openConnections: () => void;
  searchQuery: string;
  onSearchChange: (value: string) => void;
  liveVehicles: Vehicle[];
  activeVehicleKey: string | null;
  onSelectLiveVehicle: (value: string) => void;
}

export default function DockingSidebar({
  backendConnected,
  openConnections,
  searchQuery,
  onSearchChange,
  liveVehicles,
  activeVehicleKey,
  onSelectLiveVehicle,
}: DockingSidebarProps) {
  const q = searchQuery.trim().toLowerCase();
  const matches = liveVehicles.filter((v) =>
    [v.identity.vehicleKey, v.identity.firmwareFamily, v.identity.firmwareVersion?.formatted]
      .join(' ')
      .toLowerCase()
      .includes(q),
  );
  return (
    <aside className="dock-sidebar" aria-label="Flight controllers">
      <ControllerScan disabled={!backendConnected} openConnections={openConnections} />
      <div className="search-box">
        <Search size={14} color="#6B7280" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="Search here..."
          aria-label="Search flight controllers"
        />
      </div>

      {liveVehicles.length > 0 && (
        <>
          <div className="sidebar-section-title" style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>MAVLink Vehicles</span>
            <span style={{ color: '#4ADE80', fontSize: 10 }}>
              {liveVehicles.filter((v) => v.connectionStatus === 'connected').length} LIVE
            </span>
          </div>
          {matches.map((v) => {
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
                    <span>
                      {v.identity.linkId?.startsWith('usb-radio-')
                        ? 'Radio · '
                        : v.identity.linkId?.startsWith('usb-')
                          ? 'USB · '
                          : ''}
                      Sys {v.identity?.systemId}:{v.identity?.componentId}
                    </span>
                  </div>
                  <span className="status-chip">
                    {v.identity.firmwareFamily || 'MAVLink'} {v.identity.firmwareVersion?.formatted}
                  </span>
                </div>
                <div className="station-meta-row">
                  <span style={{ fontSize: 10, color: '#9CA3AF' }}>{key}</span>
                  <span
                    style={{ fontSize: 10, color: v.connectionStatus === 'connected' ? '#4ADE80' : '#9CA3AF' }}
                  >
                    {v.connectionStatus === 'connected' ? 'LINKED' : 'OFFLINE'}
                  </span>
                </div>
                <div className="station-meta-row">
                  <span style={{ fontSize: 10, color: '#9CA3AF' }}>via {v.identity.linkId ?? '—'}</span>
                  <span style={{ fontSize: 10, color: v.armed ? '#F87171' : '#9CA3AF' }}>
                    {v.armed ? 'ARMED' : 'DISARMED'}
                  </span>
                  {isSelected && <span style={{ fontSize: 10, color: '#4ADE80' }}>OPERATING</span>}
                </div>
              </div>
            );
          })}
        </>
      )}

      {!matches.length && (
        <p className="sidebar-section-title">{q ? 'No matching controllers' : 'No controllers detected'}</p>
      )}
    </aside>
  );
}
