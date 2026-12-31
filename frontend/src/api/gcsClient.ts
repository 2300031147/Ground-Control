import type { Fields, Link, Vehicle, Snapshot, Setup } from '../contracts.ts';
import { request } from './http.ts';
const ENV_BASE_URL = import.meta.env?.VITE_GCS_API_URL;
const DEFAULT_BASE_URL = ENV_BASE_URL !== undefined ? ENV_BASE_URL : 'http://127.0.0.1:48080';
const DEFAULT_TOKEN = import.meta.env?.VITE_GCS_API_TOKEN || 'dev-local-secret-token-change-me';
export const nativeDevHost = import.meta.env?.VITE_GCS_NATIVE_HOST === 'true';

export function getActiveActor() {
  try {
    const raw = localStorage.getItem('aerovhyn_session');
    if (raw) {
      const s = JSON.parse(raw);
      if (s?.id !== 'pilot-demo' && (s?.callsign || s?.email)) return `${s.callsign || s.name} (${s.email})`;
    }
  } catch {
    // ignore
  }
  return 'operator';
}

export function getGcsConfig() {
  // The Windows Docker launcher creates a new local engine and token each time.
  if (nativeDevHost) return { baseUrl: DEFAULT_BASE_URL, token: DEFAULT_TOKEN };
  const storedUrl = localStorage.getItem('gcs_base_url');
  return {
    baseUrl: storedUrl !== null ? storedUrl : DEFAULT_BASE_URL,
    token: localStorage.getItem('gcs_api_token') || DEFAULT_TOKEN,
  };
}

export function saveGcsConfig(baseUrl: string, token: string) {
  localStorage.setItem('gcs_base_url', baseUrl.trim().replace(/\/+$/, ''));
  localStorage.setItem('gcs_api_token', token.trim());
}

export async function apiFetch<T = Fields>(path: string, options: RequestInit = {}): Promise<T> {
  return request(getGcsConfig(), path, options) as Promise<T>;
}

export function connectGcsEvents(
  onEvent: (event: { type: string; payload?: Fields }) => void,
  onStatus: (status: 'connected' | 'error' | 'disconnected', message?: string) => void,
) {
  const { baseUrl, token } = getGcsConfig();
  const wsBase = baseUrl
    ? baseUrl.replace(/^http/i, 'ws')
    : `${window.location.protocol === 'https:' ? 'wss:' : 'ws:'}//${window.location.host}`;
  const wsUrl = `${wsBase}/ws?token=${encodeURIComponent(token)}`;
  let ws;
  let closed = false;

  try {
    ws = new WebSocket(wsUrl);
  } catch (err) {
    onStatus?.('disconnected', err instanceof Error ? err.message : 'WebSocket init error');
    return () => {};
  }

  ws.onopen = () => !closed && onStatus?.('connected');
  ws.onerror = () => !closed && onStatus?.('error', 'Backend connection refused');
  ws.onclose = () => {
    if (!closed) onStatus?.('disconnected');
  };
  ws.onmessage = (ev) => {
    if (closed) return;
    try {
      const msg = JSON.parse(ev.data);
      onEvent?.(msg);
    } catch {
      // ignore malformed frame
    }
  };

  return () => {
    closed = true;
    try {
      ws.close();
    } catch {
      // ignore
    }
  };
}

export const gcsApi = {
  health: () => apiFetch('/api/health'),
  links: () => apiFetch<{ links: Link[] }>('/api/links'),
  serialDevices: () => apiFetch('/api/serial-devices'),
  addLink: (payload: Fields) => apiFetch('/api/links', { method: 'POST', body: JSON.stringify(payload) }),
  connectLink: (id: string) => apiFetch(`/api/links/${encodeURIComponent(id)}/connect`, { method: 'POST' }),
  disconnectLink: (id: string) => apiFetch(`/api/links/${encodeURIComponent(id)}/disconnect`, { method: 'POST' }),
  removeLink: (id: string) => apiFetch(`/api/links/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  vehicles: () => apiFetch<{ vehicles: Vehicle[]; activeVehicleKey: string | null }>('/api/vehicles'),
  selectVehicle: (key: string) => apiFetch(`/api/vehicles/${encodeURIComponent(key)}/select`, { method: 'POST' }),
  telemetry: (key: string) => apiFetch<Snapshot>(`/api/vehicles/${encodeURIComponent(key)}/telemetry`),
  diagnostics: (key: string) => apiFetch(`/api/vehicles/${encodeURIComponent(key)}/diagnostics`),
  parameters: (key: string) => apiFetch(`/api/vehicles/${encodeURIComponent(key)}/parameters`),
  syncParameters: (key: string) =>
    apiFetch(`/api/vehicles/${encodeURIComponent(key)}/parameters/sync`, { method: 'POST' }),
  setParameter: (key: string, name: string, value: number, actor = getActiveActor()) =>
    apiFetch(`/api/vehicles/${encodeURIComponent(key)}/parameters/${encodeURIComponent(name)}`, {
      method: 'POST',
      body: JSON.stringify({ value, authorized: true, actor }),
    }),
  logs: (key: string) => apiFetch(`/api/vehicles/${encodeURIComponent(key)}/logs`),

  getMission: (key: string, type = 'mission') =>
    apiFetch(`/api/vehicles/${encodeURIComponent(key)}/missions?type=${encodeURIComponent(type)}`),
  uploadMission: (key: string, plan: Fields, actor = getActiveActor()) =>
    apiFetch(`/api/vehicles/${encodeURIComponent(key)}/missions/upload`, {
      method: 'POST',
      body: JSON.stringify({ plan, auth: { authorized: true, actor } }),
    }),
  downloadMission: (key: string, type = 'mission') =>
    apiFetch(`/api/vehicles/${encodeURIComponent(key)}/missions/download`, {
      method: 'POST',
      body: JSON.stringify({ type }),
    }),

  arm: (key: string, arm: boolean, actor = getActiveActor()) =>
    apiFetch(`/api/vehicles/${encodeURIComponent(key)}/flight/arm`, {
      method: 'POST',
      body: JSON.stringify({ arm, auth: { authorized: true, actor } }),
    }),
  setMode: (key: string, mode: string | number, actor = getActiveActor()) =>
    apiFetch(`/api/vehicles/${encodeURIComponent(key)}/flight/mode`, {
      method: 'POST',
      body: JSON.stringify({ mode, auth: { authorized: true, actor } }),
    }),
  takeoff: (key: string, altitudeM: number, actor = getActiveActor()) =>
    apiFetch(`/api/vehicles/${encodeURIComponent(key)}/flight/takeoff`, {
      method: 'POST',
      body: JSON.stringify({ altitudeM, auth: { authorized: true, actor } }),
    }),
  land: (key: string, actor = getActiveActor()) =>
    apiFetch(`/api/vehicles/${encodeURIComponent(key)}/flight/land`, {
      method: 'POST',
      body: JSON.stringify({ auth: { authorized: true, actor } }),
    }),
  rtl: (key: string, actor = getActiveActor()) =>
    apiFetch(`/api/vehicles/${encodeURIComponent(key)}/flight/rtl`, {
      method: 'POST',
      body: JSON.stringify({ auth: { authorized: true, actor } }),
    }),

  recordings: () => apiFetch('/api/recordings'),
  startRecording: (payload = {}) =>
    apiFetch('/api/recordings/start', { method: 'POST', body: JSON.stringify(payload) }),
  stopRecording: (recordingId?: string) =>
    apiFetch('/api/recordings/stop', { method: 'POST', body: JSON.stringify({ recordingId }) }),
  playbackStatus: () => apiFetch('/api/playback/status'),
  openPlayback: (recordingId: string) =>
    apiFetch('/api/playback/open', { method: 'POST', body: JSON.stringify({ recordingId }) }),
  playPlayback: () => apiFetch('/api/playback/play', { method: 'POST' }),
  pausePlayback: () => apiFetch('/api/playback/pause', { method: 'POST' }),

  captureImage: (key: string, actor = getActiveActor()) =>
    apiFetch(`/api/vehicles/${encodeURIComponent(key)}/camera/capture`, {
      method: 'POST',
      body: JSON.stringify({ totalImages: 1, auth: { authorized: true, actor } }),
    }),
  setGimbalPitchYaw: (key: string, pitchDeg: number, yawDeg: number, actor = getActiveActor()) =>
    apiFetch(`/api/vehicles/${encodeURIComponent(key)}/gimbal/pitch-yaw`, {
      method: 'POST',
      body: JSON.stringify({ pitchDeg, yawDeg, auth: { authorized: true, actor } }),
    }),

  supportedCalibrations: (key: string) =>
    apiFetch(`/api/vehicles/${encodeURIComponent(key)}/calibration/supported`),
  startCalibration: (
    key: string,
    type: string,
    actor = getActiveActor(),
    options?: { motorsAuthorized?: boolean; propellersRemoved?: boolean },
  ) =>
    apiFetch(`/api/vehicles/${encodeURIComponent(key)}/calibration/start`, {
      method: 'POST',
      body: JSON.stringify({ type, auth: { authorized: true, actor }, ...options }),
    }),
  getCalibrationSession: (sessionId: string) => apiFetch(`/api/calibration/${encodeURIComponent(sessionId)}`),
  listFiles: (key: string, path: string) =>
    apiFetch(`/api/vehicles/${encodeURIComponent(key)}/files?path=${encodeURIComponent(path)}`),
  downloadFile: (key: string, path: string) =>
    apiFetch(`/api/vehicles/${encodeURIComponent(key)}/files/download?path=${encodeURIComponent(path)}`),
  fileCrc: (key: string, path: string) =>
    apiFetch(`/api/vehicles/${encodeURIComponent(key)}/files/crc?path=${encodeURIComponent(path)}`),
  uploadFile: (key: string, path: string, base64: string, actor = getActiveActor()) =>
    apiFetch(`/api/vehicles/${encodeURIComponent(key)}/files/upload`, {
      method: 'POST',
      body: JSON.stringify({ auth: { authorized: true, actor }, path, base64 }),
    }),
  removeFile: (key: string, path: string, actor = getActiveActor()) =>
    apiFetch(`/api/vehicles/${encodeURIComponent(key)}/files/remove`, {
      method: 'POST',
      body: JSON.stringify({ auth: { authorized: true, actor }, path }),
    }),
  createDirectory: (key: string, path: string, actor = getActiveActor()) =>
    apiFetch(`/api/vehicles/${encodeURIComponent(key)}/files/mkdir`, {
      method: 'POST',
      body: JSON.stringify({ auth: { authorized: true, actor }, path }),
    }),
  confirmCalibration: (sessionId: string, action: unknown) =>
    apiFetch(`/api/calibration/${encodeURIComponent(sessionId)}/confirm`, {
      method: 'POST',
      body: JSON.stringify(action ? { action } : {}),
    }),
  cancelCalibration: (sessionId: string) =>
    apiFetch(`/api/calibration/${encodeURIComponent(sessionId)}/cancel`, {
      method: 'POST',
    }),
  sendCommand: (key: string, command: number, params: number[] = [], actor = getActiveActor()) =>
    apiFetch(`/api/vehicles/${encodeURIComponent(key)}/commands`, {
      method: 'POST',
      body: JSON.stringify({ command, params, authorized: true, actor }),
    }),
};

export function vehicleRequest(key: string | null | undefined, path: 'setup'): Promise<Setup>;
export function vehicleRequest<T = Fields>(
  key: string | null | undefined,
  path: string,
  body?: unknown,
): Promise<T>;
export function vehicleRequest(key: string | null | undefined, path: string, body?: unknown) {
  if (!key) throw new Error('Select a flight controller');
  return apiFetch(
    '/api/vehicles/' + encodeURIComponent(key) + '/' + path,
    body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) },
  );
}

// Keep a single parameter transfer per controller, including React StrictMode remounts.
const transfers = new Map<string, Promise<Setup>>();
export function loadSetup(key: string, force = false) {
  if (!transfers.has(key)) {
    const job = (async () => {
      if (!force) {
        const current = await vehicleRequest(key, 'setup');
        if (current.indexed) return current;
      }
      const sync = await gcsApi.syncParameters(key);
      if (!sync.complete) throw new Error('Incomplete parameter download. Retry sync.');
      return vehicleRequest(key, 'setup');
    })();
    transfers.set(
      key,
      job.finally(() => transfers.delete(key)),
    );
  }
  return transfers.get(key)!;
}
