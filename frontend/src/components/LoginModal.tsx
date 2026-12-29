import { regionalFormat } from '../api/locale.ts';
import type { Fields } from '../contracts.ts';
import React, { useRef, useState } from 'react';
import { X, LogIn, UserPlus, LogOut, ShieldCheck, Eye, EyeOff, Server, Camera, Trash2 } from 'lucide-react';
import { getGcsConfig, saveGcsConfig } from '../api/gcsClient.ts';

function resizeImageToAvatar(file: File, size = 192): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Unsupported image format.'));
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas unavailable.'));
          return;
        }
        const side = Math.min(img.width, img.height);
        const sx = (img.width - side) / 2;
        const sy = (img.height - side) / 2;
        ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
        resolve(canvas.toDataURL('image/jpeg', 0.86));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

const USERS_KEY = 'aerovhyn_operators';
const SESSION_KEY = 'aerovhyn_session';

function loadOperators() {
  try {
    const raw = localStorage.getItem(USERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed.filter((u) => u.id !== 'pilot-demo') : [];
  } catch {
    return [];
  }
}

export function loadOperatorSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    const session = raw ? JSON.parse(raw) : null;
    return session?.id === 'pilot-demo' ? null : session;
  } catch {
    return null;
  }
}

export function saveOperatorSession(session: any) {
  if (session) {
    localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } else {
    localStorage.removeItem(SESSION_KEY);
  }
}

export function getInitials(name = '') {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'OP';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return (parts[0]!.charAt(0) + parts[parts.length - 1]!.charAt(0)).toUpperCase();
}

interface LoginModalProps {
  session: any;
  onLogin: (session: Fields) => void;
  onUpdateSession?: (session: Fields, notice?: string) => void;
  onLogout: () => void;
  onClose: () => void;
  onOpenConnectionDrawer: () => void;
  backendStatus: string;
}

export default function LoginModal({
  session,
  onLogin,
  onUpdateSession,
  onLogout,
  onClose,
  onOpenConnectionDrawer,
  backendStatus,
}: LoginModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [tab, setTab] = useState('signin'); // 'signin' | 'register'
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [callsign, setCallsign] = useState('');
  const [role, setRole] = useState('Pilot-in-Command');
  const [showPassword, setShowPassword] = useState(false);
  const [apiToken, setApiToken] = useState(() => getGcsConfig().token);
  const [showTokenField, setShowTokenField] = useState(false);
  const [error, setError] = useState('');

  const completeSignIn = (user: any) => {
    const cfg = getGcsConfig();
    if (apiToken.trim() && apiToken.trim() !== cfg.token) {
      saveGcsConfig(cfg.baseUrl, apiToken.trim());
    }
    const nextSession = {
      id: user.id,
      name: user.name,
      callsign: user.callsign || user.name.toUpperCase().replace(/\s+/g, '-'),
      email: user.email,
      role: user.role,
      avatarUrl: user.avatarUrl ?? null,
      signedInAt: new Date().toLocaleTimeString(regionalFormat, { hour: '2-digit', minute: '2-digit' }),
    };
    saveOperatorSession(nextSession);
    onLogin(nextSession);
    onClose();
  };

  const persistAvatar = (avatarUrl: string | null, notice: string) => {
    if (!session) return;
    const nextSession = { ...session, avatarUrl };
    saveOperatorSession(nextSession);
    const operators = loadOperators();
    const updatedOps = operators.map((u) => (u.id === session.id ? { ...u, avatarUrl } : u));
    localStorage.setItem(USERS_KEY, JSON.stringify(updatedOps));
    if (onUpdateSession) onUpdateSession(nextSession, notice);
    else onLogin(nextSession);
  };

  const handleAvatarSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Please select a valid image file (PNG, JPG, WebP).');
      return;
    }
    try {
      setError('');
      const dataUrl = await resizeImageToAvatar(file, 192);
      persistAvatar(dataUrl, 'Profile photo updated');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not update profile photo.');
    }
  };

  const handleSignIn = (e: any) => {
    e.preventDefault();
    setError('');
    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail || !password) {
      setError('Enter both email/operator ID and password.');
      return;
    }
    const operators = loadOperators();
    const match = operators.find(
      (u) =>
        (u.email.toLowerCase() === trimmedEmail || u.callsign?.toLowerCase() === trimmedEmail) &&
        u.password === password,
    );
    if (!match) {
      setError('Invalid credentials. Check your details or register a new operator.');
      return;
    }
    completeSignIn(match);
  };

  const handleRegister = (e: any) => {
    e.preventDefault();
    setError('');
    const cleanName = name.trim();
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanName || !cleanEmail || password.length < 4) {
      setError('Provide name, valid email, and a password of at least 4 characters.');
      return;
    }
    const operators = loadOperators();
    if (operators.some((u) => u.email.toLowerCase() === cleanEmail)) {
      setError('An operator with this email is already registered.');
      return;
    }
    const newOp = {
      id: `op-${Date.now()}`,
      name: cleanName,
      callsign: (callsign.trim() || cleanName.split(' ')[0]!).toUpperCase(),
      email: cleanEmail,
      password,
      role,
    };
    localStorage.setItem(USERS_KEY, JSON.stringify([...operators, newOp]));
    completeSignIn(newOp);
  };

  return (
    <div className="drawer-backdrop" style={{ alignItems: 'center', justifyContent: 'center' }} onClick={onClose}>
      <div
        className="login-modal"
        role="dialog"
        aria-modal="true"
        aria-label={session ? 'Operator Session' : 'Operator Log In'}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
            <div className="login-badge-icon">
              <ShieldCheck size={16} color="#3B82F6" />
            </div>
            <div>
              <h3 style={{ fontSize: 15, fontWeight: 700 }}>
                {session ? 'Operator Account' : 'Aerovhyn GCS Log In'}
              </h3>
              <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                {session
                  ? 'Authenticated operator session active'
                  : 'Sign in to authorize flight & mission operations'}
              </div>
            </div>
          </div>
          <button type="button" className="nav-icon-pill" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>

        {session ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {error && (
              <div
                style={{
                  padding: '8px 10px',
                  borderRadius: 8,
                  background: 'rgba(239, 68, 68, 0.12)',
                  border: '1px solid rgba(239, 68, 68, 0.35)',
                  color: '#FCA5A5',
                  fontSize: 11,
                }}
              >
                {error}
              </div>
            )}
            <div
              className="station-card"
              style={{ cursor: 'default', padding: 14, display: 'flex', alignItems: 'center', gap: 14 }}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                style={{ display: 'none' }}
                onChange={handleAvatarSelected}
              />
              <button
                type="button"
                className="profile-avatar-picker"
                onClick={() => fileInputRef.current?.click()}
                title="Change profile photo"
                aria-label="Change profile photo"
              >
                {session.avatarUrl ? (
                  <img src={session.avatarUrl} alt={session.name} />
                ) : (
                  <span>{getInitials(session.name)}</span>
                )}
                <span className="profile-avatar-badge" aria-hidden="true">
                  <Camera size={11} />
                </span>
              </button>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: 13.5 }}>{session.name}</div>
                <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>{session.email}</div>
                <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
                  <span className="status-chip" style={{ color: '#60A5FA', fontWeight: 600 }}>
                    {session.role}
                  </span>
                  <span className="status-chip tabular">Signed in {session.signedInAt}</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8 }}>
                  <button
                    type="button"
                    className="btn-ghost"
                    style={{ padding: '4px 9px', fontSize: 10.5 }}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <Camera size={11} /> {session.avatarUrl ? 'Change photo' : 'Upload photo'}
                  </button>
                  {session.avatarUrl && (
                    <button
                      type="button"
                      className="btn-ghost"
                      style={{ padding: '4px 8px', fontSize: 10.5 }}
                      onClick={() => persistAvatar(null, 'Profile photo removed')}
                    >
                      <Trash2 size={11} /> Remove
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div
              className="station-card"
              style={{
                cursor: 'default',
                padding: 12,
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <div>
                <div className="spec-label">AUDIT ACTOR ID</div>
                <div style={{ fontFamily: 'var(--font-mono)', fontSize: 11.5, marginTop: 2 }}>
                  {session.callsign} ({session.email})
                </div>
              </div>
              <span
                className="status-chip"
                style={{ color: backendStatus === 'connected' ? '#4ADE80' : '#F59E0B' }}
              >
                {backendStatus === 'connected' ? 'ENGINE LINKED' : 'LOCAL SESSION'}
              </span>
            </div>

            <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
              <button
                type="button"
                className="btn-ghost"
                style={{ flex: 1 }}
                onClick={() => {
                  onClose();
                  onOpenConnectionDrawer();
                }}
              >
                <Server size={13} /> Engine &amp; Links
              </button>
              <button
                type="button"
                className="btn-primary"
                style={{ flex: 1, background: '#DC2626' }}
                onClick={() => {
                  saveOperatorSession(null);
                  onLogout();
                  onClose();
                }}
              >
                <LogOut size={13} /> Log out
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="seg-control" style={{ padding: 3 }}>
              <button
                type="button"
                className={`seg-btn ${tab === 'signin' ? 'active' : ''}`}
                style={{ padding: '6px 10px', fontSize: 11.5 }}
                onClick={() => {
                  setTab('signin');
                  setError('');
                }}
              >
                Sign In
              </button>
              <button
                type="button"
                className={`seg-btn ${tab === 'register' ? 'active' : ''}`}
                style={{ padding: '6px 10px', fontSize: 11.5 }}
                onClick={() => {
                  setTab('register');
                  setError('');
                }}
              >
                Register Operator
              </button>
            </div>

            {error && (
              <div
                style={{
                  padding: '8px 10px',
                  borderRadius: 8,
                  background: 'rgba(239, 68, 68, 0.12)',
                  border: '1px solid rgba(239, 68, 68, 0.35)',
                  color: '#FCA5A5',
                  fontSize: 11,
                }}
              >
                {error}
              </div>
            )}

            <form
              onSubmit={tab === 'signin' ? handleSignIn : handleRegister}
              style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
            >
              {tab === 'register' && (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 0.7fr', gap: 8 }}>
                  <div>
                    <div className="spec-label" style={{ marginBottom: 4 }}>
                      FULL NAME
                    </div>
                    <div className="param-pill" style={{ padding: '6px 10px' }}>
                      <input
                        className="param-input"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Full name"
                      />
                    </div>
                  </div>
                  <div>
                    <div className="spec-label" style={{ marginBottom: 4 }}>
                      CALLSIGN
                    </div>
                    <div className="param-pill" style={{ padding: '6px 10px' }}>
                      <input
                        className="param-input"
                        value={callsign}
                        onChange={(e) => setCallsign(e.target.value)}
                        placeholder="Callsign"
                      />
                    </div>
                  </div>
                </div>
              )}

              <div>
                <div className="spec-label" style={{ marginBottom: 4 }}>
                  {tab === 'signin' ? 'EMAIL OR CALLSIGN' : 'OPERATOR EMAIL'}
                </div>
                <div className="param-pill" style={{ padding: '6px 10px' }}>
                  <input
                    className="param-input"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="operator@example.com"
                    autoFocus
                  />
                </div>
              </div>

              <div>
                <div className="spec-label" style={{ marginBottom: 4 }}>
                  PASSWORD
                </div>
                <div className="param-pill" style={{ padding: '6px 10px', gap: 6 }}>
                  <input
                    className="param-input"
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((s) => !s)}
                    style={{
                      background: 'transparent',
                      border: 'none',
                      cursor: 'pointer',
                      color: 'var(--text-muted)',
                      display: 'flex',
                    }}
                    aria-label="Toggle Password Visibility"
                  >
                    {showPassword ? <EyeOff size={13} /> : <Eye size={13} />}
                  </button>
                </div>
              </div>

              {tab === 'register' && (
                <div>
                  <div className="spec-label" style={{ marginBottom: 4 }}>
                    OPERATOR ROLE
                  </div>
                  <select
                    className="site-select"
                    style={{ width: '100%' }}
                    value={role}
                    onChange={(e) => setRole(e.target.value)}
                  >
                    <option value="Pilot-in-Command">Pilot-in-Command</option>
                    <option value="Mission Planner">Mission Planner</option>
                    <option value="Ground Observer">Ground Observer</option>
                    <option value="Fleet Admin">Fleet Admin</option>
                  </select>
                </div>
              )}

              <div>
                <button
                  type="button"
                  onClick={() => setShowTokenField((s) => !s)}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--text-muted)',
                    fontSize: 10.5,
                    cursor: 'pointer',
                    padding: 0,
                  }}
                >
                  {showTokenField ? '▾ Hide GCS-Engine API Token' : '▸ Configure GCS-Engine API Token (optional)'}
                </button>
                {showTokenField && (
                  <div className="param-pill" style={{ padding: '6px 10px', marginTop: 6 }}>
                    <input
                      className="param-input"
                      type="password"
                      value={apiToken}
                      onChange={(e) => setApiToken(e.target.value)}
                      placeholder="GCS_API_TOKEN"
                    />
                  </div>
                )}
              </div>

              <button type="submit" className="btn-primary" style={{ padding: '9px 14px', marginTop: 4 }}>
                {tab === 'signin' ? <LogIn size={14} /> : <UserPlus size={14} />}
                {tab === 'signin' ? 'Log In' : 'Create & Log In'}
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
