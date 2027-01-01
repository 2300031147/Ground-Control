import type { Fields } from '../contracts.ts';
import React from 'react';
import {
  Home,
  Settings,
  Briefcase,
  GitFork,
  Save,
  HelpCircle,
  SlidersHorizontal,
  PlayCircle,
  RadioTower,
  Bell,
  Sun,
  Moon,
  LogIn,
} from 'lucide-react';
import { getInitials } from './LoginModal.tsx';

function PlugIcon({ connected }: { connected: boolean }) {
  const color = connected ? '#22C55E' : '#EF4444';
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill={color}
      aria-hidden="true"
      style={{ display: 'block', transition: 'fill 0.15s ease' }}
    >
      <g transform="rotate(-45 12 12)">
        <g transform={connected ? 'translate(0.9 0)' : 'translate(-1.3 0)'}>
          <rect x="0.2" y="10.7" width="4.6" height="2.6" rx="0.6" />
          <path d="M9.6 6.7A5.3 5.3 0 0 0 9.6 17.3Z" />
          <rect x="9.6" y="8.5" width="3.7" height="2" rx="1" />
          <rect x="9.6" y="13.5" width="3.7" height="2" rx="1" />
        </g>
        <g transform={connected ? 'translate(-2.4 0)' : 'translate(1.2 0)'}>
          <path d="M14.4 6.7A5.3 5.3 0 0 1 14.4 17.3Z" />
          <rect x="19.2" y="10.7" width="4.6" height="2.6" rx="0.6" />
        </g>
      </g>
    </svg>
  );
}

const NAV_ITEMS = [
  { id: 'mission', label: 'Mission Control', icon: Home },
  { id: 'home', label: 'Fleet Overview', icon: Briefcase },
  { id: 'routes', label: 'Flight Routes & Waypoints', icon: GitFork },
  { id: 'calibration', label: 'Calibration & Setup', icon: SlidersHorizontal },
  { id: 'recordings', label: 'Recordings & Logs', icon: Save },
  { id: 'help', label: 'Diagnostics & Guide', icon: HelpCircle },
  { id: 'replay', label: 'Replay flight data', icon: PlayCircle },
  { id: 'tracker', label: 'Antenna Tracker', icon: RadioTower },
  { id: 'station', label: 'Application Settings', icon: Settings },
];

interface TopNavbarProps {
  activeTab: string;
  liveLabel: string;
  onSelectTab: (value: string) => void;
  hasConnections: boolean;
  onOpenConnectionDrawer: () => void;
  onOpenAlertsDrawer: () => void;
  alertCount: number;
  theme: string;
  onToggleTheme: () => void;
  operatorSession: Fields | null;
  onOpenLoginModal: () => void;
}

export default function TopNavbar({
  activeTab,
  liveLabel,
  onSelectTab,
  hasConnections,
  onOpenConnectionDrawer,
  onOpenAlertsDrawer,
  alertCount,
  theme,
  onToggleTheme,
  operatorSession,
  onOpenLoginModal,
}: TopNavbarProps) {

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
          <svg width="52" height="28" viewBox="0 0 120 60" fill="currentColor" aria-hidden="true">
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
              fontSize: 9.5,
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
                aria-label={item.label}
                aria-pressed={isActive}
              >
                <Icon size={20} strokeWidth={2} />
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
          {theme === 'dark' ? <Sun size={19} /> : <Moon size={19} />}
        </button>

        <button
          type="button"
          className="nav-icon-pill"
          onClick={onOpenConnectionDrawer}
          title={
            hasConnections
              ? 'Connected (Click to manage links)'
              : 'No active connections — Click to manage links'
          }
          aria-label={hasConnections ? 'Connections active' : 'No active connections'}
        >
          <PlugIcon connected={hasConnections} />
          <span className="status-dot" style={{ background: hasConnections ? '#22C55E' : '#EF4444' }} />
        </button>

        <button
          type="button"
          className="nav-icon-pill"
          onClick={onOpenAlertsDrawer}
          title="System Alerts & Diagnostics"
        >
          <Bell size={19} />
          {alertCount > 0 && <span className="status-dot" style={{ background: '#EF4444' }} />}
        </button>

        <div className="weather-pill tabular">
          <span>{liveLabel}</span>
        </div>

        {operatorSession ? (
          <button
            type="button"
            className="operator-pill-btn"
            onClick={onOpenLoginModal}
            title={`Signed in as ${operatorSession.name} (${operatorSession.role})`}
          >
            <span className="operator-pill-avatar">
              {operatorSession.avatarUrl ? (
                <img src={operatorSession.avatarUrl} alt={operatorSession.name} />
              ) : (
                getInitials(operatorSession.name)
              )}
            </span>
            <span className="operator-pill-meta">
              <span className="operator-pill-name">{operatorSession.callsign}</span>
              <span className="operator-pill-role">{operatorSession.role}</span>
            </span>
          </button>
        ) : (
          <button
            type="button"
            className="login-nav-btn"
            onClick={onOpenLoginModal}
            title="Log in to Aerovhyn Ground Control"
          >
            <LogIn size={16} />
            <span>Log in</span>
          </button>
        )}
      </div>
    </header>
  );
}
