const ENV_BASE_URL = import.meta.env.VITE_GCS_API_URL;
const DEFAULT_BASE_URL = ENV_BASE_URL !== undefined ? ENV_BASE_URL : 'http://127.0.0.1:48080';
const DEFAULT_TOKEN = import.meta.env.VITE_GCS_API_TOKEN || 'dev-local-secret-token-change-me';

export function getActiveActor() {
  try {
    const raw = localStorage.getItem('aerovhyn_session');
    if (raw) {
      const s = JSON.parse(raw);
      if (s?.id!=='pilot-demo'&&(s?.callsign || s?.email)) return `${s.callsign || s.name} (${s.email})`;
    }
  } catch {
    // ignore
  }
  return 'operator';
}

export function getGcsConfig() {
  const storedUrl = localStorage.getItem('gcs_base_url');
  return {
    baseUrl: storedUrl !== null ? storedUrl : DEFAULT_BASE_URL,
    token: localStorage.getItem('gcs_api_token') || DEFAULT_TOKEN,
  };
}

export function saveGcsConfig(baseUrl, token) {
  localStorage.setItem('gcs_base_url', baseUrl.trim().replace(/\/+$/, ''));
  localStorage.setItem('gcs_api_token', token.trim());
}

export async function apiFetch(path, options = {}) {
  const { baseUrl, token } = getGcsConfig();
  const res = await fetch(`${baseUrl}${path}`, {
    signal: options.signal ?? (!options.method ? AbortSignal.timeout(path.includes('/logs') || path.includes('/files') ? 180000 : 4000) : undefined),
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...(options.headers || {}),
    },
  });
  const text = await res.text();
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { message: text };
  }
  if (!res.ok) {
    throw new Error(data.failed ? 'Stopped at '+data.failed+' after '+(data.applied?.length??0)+' changes. '+data.error : data.message || data.error || `HTTP ${res.status}`);
  }
  return data;
}

export function connectGcsEvents(onEvent, onStatus) {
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
    onStatus?.('disconnected', err?.message || 'WebSocket init error');
    return () => {};
  }

  ws.onopen = () => !closed && onStatus?.('connected');
  ws.onerror = () => !closed && onStatus?.('error', 'Backend connection refused');
  ws.onclose = () => {
    if (!closed) onStatus?.('disconnected');
  };
  ws.onmessage = (ev) => {
    if(closed)return;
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
  links: () => apiFetch('/api/links'),
  serialDevices: () => apiFetch('/api/serial-devices'),
  addLink: (payload) => apiFetch('/api/links', { method: 'POST', body: JSON.stringify(payload) }),
  connectLink: (id) => apiFetch(`/api/links/${encodeURIComponent(id)}/connect`, { method: 'POST' }),
  disconnectLink: (id) => apiFetch(`/api/links/${encodeURIComponent(id)}/disconnect`, { method: 'POST' }),
  removeLink: (id) => apiFetch(`/api/links/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  vehicles: () => apiFetch('/api/vehicles'),
  selectVehicle: (key) => apiFetch(`/api/vehicles/${encodeURIComponent(key)}/select`, { method: 'POST' }),
  telemetry: (key) => apiFetch(`/api/vehicles/${encodeURIComponent(key)}/telemetry`),
  diagnostics: (key) => apiFetch(`/api/vehicles/${encodeURIComponent(key)}/diagnostics`),
  parameters: (key) => apiFetch(`/api/vehicles/${encodeURIComponent(key)}/parameters`),
  syncParameters: (key) => apiFetch(`/api/vehicles/${encodeURIComponent(key)}/parameters/sync`, { method: 'POST' }),
  setParameter: (key, name, value, actor = getActiveActor()) =>
    apiFetch(`/api/vehicles/${encodeURIComponent(key)}/parameters/${encodeURIComponent(name)}`, {
      method: 'POST',
      body: JSON.stringify({ value, authorized: true, actor }),
    }),
  logs: (key) => apiFetch(`/api/vehicles/${encodeURIComponent(key)}/logs`),

  getMission: (key, type = 'mission') =>
    apiFetch(`/api/vehicles/${encodeURIComponent(key)}/missions?type=${encodeURIComponent(type)}`),
  uploadMission: (key, plan, actor = getActiveActor()) =>
    apiFetch(`/api/vehicles/${encodeURIComponent(key)}/missions/upload`, {
      method: 'POST',
      body: JSON.stringify({ plan, auth: { authorized: true, actor } }),
    }),
  downloadMission: (key, type = 'mission') =>
    apiFetch(`/api/vehicles/${encodeURIComponent(key)}/missions/download`, {
      method: 'POST',
      body: JSON.stringify({ type }),
    }),

  arm: (key, arm, actor = getActiveActor()) =>
    apiFetch(`/api/vehicles/${encodeURIComponent(key)}/flight/arm`, {
      method: 'POST',
      body: JSON.stringify({ arm, auth: { authorized: true, actor } }),
    }),
  setMode: (key, mode, actor = getActiveActor()) =>
    apiFetch(`/api/vehicles/${encodeURIComponent(key)}/flight/mode`, {
      method: 'POST',
      body: JSON.stringify({ mode, auth: { authorized: true, actor } }),
    }),
  takeoff: (key, altitudeM, actor = getActiveActor()) =>
    apiFetch(`/api/vehicles/${encodeURIComponent(key)}/flight/takeoff`, {
      method: 'POST',
      body: JSON.stringify({ altitudeM, auth: { authorized: true, actor } }),
    }),
  land: (key, actor = getActiveActor()) =>
    apiFetch(`/api/vehicles/${encodeURIComponent(key)}/flight/land`, {
      method: 'POST',
      body: JSON.stringify({ auth: { authorized: true, actor } }),
    }),
  rtl: (key, actor = getActiveActor()) =>
    apiFetch(`/api/vehicles/${encodeURIComponent(key)}/flight/rtl`, {
      method: 'POST',
      body: JSON.stringify({ auth: { authorized: true, actor } }),
    }),

  recordings: () => apiFetch('/api/recordings'),
  startRecording: (payload = {}) =>
    apiFetch('/api/recordings/start', { method: 'POST', body: JSON.stringify(payload) }),
  stopRecording: (recordingId) =>
    apiFetch('/api/recordings/stop', { method: 'POST', body: JSON.stringify({ recordingId }) }),
  playbackStatus: () => apiFetch('/api/playback/status'),
  openPlayback: (recordingId) =>
    apiFetch('/api/playback/open', { method: 'POST', body: JSON.stringify({ recordingId }) }),
  playPlayback: () => apiFetch('/api/playback/play', { method: 'POST' }),
  pausePlayback: () => apiFetch('/api/playback/pause', { method: 'POST' }),

  captureImage: (key, actor = getActiveActor()) =>
    apiFetch(`/api/vehicles/${encodeURIComponent(key)}/camera/capture`, {
      method: 'POST',
      body: JSON.stringify({ totalImages: 1, auth: { authorized: true, actor } }),
    }),
  setGimbalPitchYaw: (key, pitchDeg, yawDeg, actor = getActiveActor()) =>
    apiFetch(`/api/vehicles/${encodeURIComponent(key)}/gimbal/pitch-yaw`, {
      method: 'POST',
      body: JSON.stringify({ pitchDeg, yawDeg, auth: { authorized: true, actor } }),
    }),

  supportedCalibrations: (key) =>
    apiFetch(`/api/vehicles/${encodeURIComponent(key)}/calibration/supported`),
  startCalibration: (key, type, actor = getActiveActor()) =>
    apiFetch(`/api/vehicles/${encodeURIComponent(key)}/calibration/start`, {
      method: 'POST',
      body: JSON.stringify({ type, auth: { authorized: true, actor } }),
    }),
  getCalibrationSession: (sessionId) =>
    apiFetch(`/api/calibration/${encodeURIComponent(sessionId)}`),
  confirmCalibration: (sessionId, action) =>
    apiFetch(`/api/calibration/${encodeURIComponent(sessionId)}/confirm`, {
      method: 'POST',
      body: JSON.stringify(action ? { action } : {}),
    }),
  cancelCalibration: (sessionId) =>
    apiFetch(`/api/calibration/${encodeURIComponent(sessionId)}/cancel`, {
      method: 'POST',
    }),
  sendCommand: (key, command, params = [], actor = getActiveActor()) =>
    apiFetch(`/api/vehicles/${encodeURIComponent(key)}/commands`, {
      method: 'POST',
      body: JSON.stringify({ command, params, authorized: true, actor }),
    }),
};

export function vehicleRequest(key, path, body) {
  if (!key) throw new Error('Select a flight controller');
  return apiFetch('/api/vehicles/' + encodeURIComponent(key) + '/' + path,
    body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) });
}

// Keep a single parameter transfer per controller, including React StrictMode remounts.
const transfers = new Map();
export function loadSetup(key, force = false) {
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
    transfers.set(key, job.finally(() => transfers.delete(key)));
  }
  return transfers.get(key);
}
