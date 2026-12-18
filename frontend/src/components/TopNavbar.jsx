import React from 'react';
import {
  Home,
  Briefcase,
  GitFork,
  Save,
  Settings,
  HelpCircle,
  SlidersHorizontal,
  Wifi,
  WifiOff,
  Bell,
  CloudSun,
  ChevronDown,
  Sun,
  Moon,
} from 'lucide-react';

const NAV_ITEMS = [
  { id: 'home', label: 'Fleet Overview', icon: Home },
  { id: 'mission', label: 'Mission Control', icon: Briefcase },
  { id: 'routes', label: 'Flight Routes & Waypoints', icon: GitFork },
  { id: 'recordings', label: 'Recordings & Logs', icon: Save },
  { id: 'settings', label: 'Engine & Parameters', icon: Settings },
  { id: 'help', label: 'Diagnostics & Guide', icon: HelpCircle },
  { id: 'calibration', label: 'Calibration & Setup', icon: SlidersHorizontal },
];

export default function TopNavbar({
  activeTab,
  onSelectTab,
  backendStatus,
  onOpenConnectionDrawer,
  onOpenAlertsDrawer,
  alertCount,
  sites,
  activeSiteId,
  onSelectSite,
  theme,
  onToggleTheme,
}) {
  const activeSite = sites.find((s) => s.id === activeSiteId) || sites[0];
  const isConnected = backendStatus === 'connected';

  return (
    <header className="top-navbar">
      <div className="nav-left">
        <div
          className="brand-logo"
          onClick={() => onSelectTab('mission')}
          title="Aerovhyn Ground Control Station"
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 2,
            color: theme === 'light' ? '#0E2239' : '#F3F4F6',
          }}
        >
          <svg width="44" height="24" viewBox="0 0 120 60" fill="currentColor" aria-hidden="true">
            {/* Center A Chevron */}
            <path d="M58.4 4.2C59.1 2.7 60.9 2.7 61.6 4.2L81.4 55.2C81.8 56.2 80.7 57.1 79.8 56.4L60 40.2L40.2 56.4C39.3 57.1 38.2 56.2 38.6 55.2L58.4 4.2Z" />
            {/* Left Wing Bars */}
            <path d="M9.5 17.5H45.8C48.4 17.5 49.6 19.6 48.2 22.1L46.4 25.4H18.2C13.6 25.4 10.6 22.3 9.5 17.5Z" />
            <path d="M17.2 28.4H44.6C46.8 28.4 47.4 30.3 46.2 32.8L44.5 36.1H24.2C20.2 36.1 18.0 33.2 17.2 28.4Z" />
            <path d="M24.2 39.1H41.6C43.4 39.1 43.7 41.0 42.6 43.2L40.9 46.4H30.2C26.8 46.4 25.0 43.6 24.2 39.1Z" />
            {/* Right Wing Bars */}
            <path d="M110.5 17.5H74.2C71.6 17.5 70.4 19.6 71.8 22.1L73.6 25.4H101.8C106.4 25.4 109.4 22.3 110.5 17.5Z" />
            <path d="M102.8 28.4H75.4C73.2 28.4 72.6 30.3 73.8 32.8L75.5 36.1H95.8C99.8 36.1 102.0 33.2 102.8 28.4Z" />
            <path d="M95.8 39.1H78.4C76.6 39.1 76.3 41.0 77.4 43.2L79.1 46.4H89.8C93.2 46.4 95.0 43.6 95.8 39.1Z" />
          </svg>
          <span
            style={{
              fontSize: 8.5,
              fontWeight: 800,
              letterSpacing: '0.16em',
              lineHeight: 1,
            }}
          >
            AEROVHYN
          </span>
        </div>

        <nav className="nav-tabs" aria-label="Primary Navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                className={`nav-tab-btn ${isActive ? 'active' : ''}`}
                onClick={() => onSelectTab(item.id)}
                title={item.label}
              >
                <Icon size={16} strokeWidth={2} />
              </button>
            );
          })}
        </nav>
      </div>

      <div className="nav-right">
        <button
          type="button"
          className="nav-icon-pill"
          onClick={onToggleTheme}
          title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          aria-label="Toggle Light/Dark Mode"
        >
          {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
        </button>

        <button
          type="button"
          className="nav-icon-pill"
          onClick={onOpenConnectionDrawer}
          title={isConnected ? 'GCS-Engine Connected (Click to manage links)' : 'Simulation Mode — Click to connect GCS-Engine'}
        >
          {isConnected ? <Wifi size={16} color="#4ADE80" /> : <WifiOff size={16} />}
          <span
            className="status-dot"
            style={{ background: isConnected ? '#4ADE80' : '#F59E0B' }}
          />
        </button>

        <button
          type="button"
          className="nav-icon-pill"
          onClick={onOpenAlertsDrawer}
          title="System Alerts & Diagnostics"
        >
          <Bell size={16} />
          {alertCount > 0 && (
            <span className="status-dot" style={{ background: '#EF4444' }} />
          )}
        </button>

        <div className="weather-pill tabular">
          <div className="weather-temp">
            <CloudSun size={15} color="var(--text-secondary)" />
            <span>{activeSite.tempC}°C</span>
          </div>
          <div className="weather-meta">
            <span>
              Precipitation <strong>{activeSite.precipPct}%</strong>
            </span>
            <span>
              Humidity <strong>{activeSite.humidityPct}%</strong>
            </span>
          </div>
        </div>

        <div className="site-select-wrap">
          <select
            className="site-select"
            value={activeSiteId}
            onChange={(e) => onSelectSite(e.target.value)}
            aria-label="Active Flight Site"
          >
            {sites.map((site) => (
              <option key={site.id} value={site.id}>
                {site.name}
              </option>
            ))}
          </select>
          <ChevronDown
            size={13}
            style={{
              position: 'absolute',
              right: 9,
              pointerEvents: 'none',
              color: '#9CA3AF',
            }}
          />
        </div>

        <button
          type="button"
          className="avatar-btn"
          onClick={onOpenConnectionDrawer}
          title="Operator Profile & Backend Token"
        >
          AG
        </button>
      </div>
    </header>
  );
}
