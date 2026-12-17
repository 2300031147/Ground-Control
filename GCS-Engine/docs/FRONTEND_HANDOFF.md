# Frontend Developer Handoff Guide

`GCS-Engine` is a standalone, framework-independent backend engine. A React JSX (plain JavaScript `.jsx`/`.js`) or Electron frontend can talk to it either:
1. **Out-of-process over Authenticated HTTP + WebSocket** (`npm run start:server`), or
2. **In-process via Node.js** (`import { createGcsEngine } from 'gcs-engine'`).

---

## 1. Running the Standalone Backend Server

```bash
cd GCS-Engine
npm install
npm run generate:mavlink
npm run build
GCS_API_TOKEN=dev-local-secret-token-change-me npm run start:server
```

Environment variables:
- `GCS_HOST` (default `127.0.0.1`)
- `GCS_PORT` (default `48080`)
- `GCS_API_TOKEN` (required in production; if omitted in dev, a random 48-char hex token is generated and printed once at startup)
- `GCS_CORS_ORIGIN` (default `http://localhost:5173`)
- `GCS_DB_PATH` (default `./data/gcs.sqlite`)
- `GCS_RECORDINGS_DIR` (default `./recordings`)
- `GCS_ALLOW_FLIGHT_CONTROL` (default `false`; set `true` only when flight-control execution is intentionally enabled)

---

## 2. Authentication
Every HTTP request requires:
```
Authorization: Bearer <token>
```
WebSocket connections connect to:
```
ws://127.0.0.1:48080/ws?token=<token>
```
Unauthenticated HTTP/WS requests return `401 Unauthorized`.

---

## 3. REST Endpoints

### Engine & Transport Links
- `GET /api/health` — engine state, uptime, service health, `activeVehicleKey`
- `GET /api/security/events` — recent security audit events
- `GET /api/serial-devices` — list detected USB/UART serial ports
- `GET /api/links` — list links & stats
- `POST /api/links` — add link (`{ id, type: 'udp'|'tcp'|'serial', ..., autoConnect?: true }`)
- `POST /api/links/:id/connect` | `POST /api/links/:id/disconnect` | `GET /api/links/:id/stats` | `DELETE /api/links/:id`

### Vehicles & Telemetry (`:key` = URL-encoded `linkId:sysId:compId`, e.g. `udp-1%3A1%3A1`)
- `GET /api/vehicles` — `{ activeVehicleKey, vehicles[] }`
- `POST /api/vehicles/:key/select` — set active vehicle
- `POST /api/vehicles/:key/trust` — `{ trusted: boolean }`
- `POST /api/vehicles/:key/sync-time` — `TIMESYNC` RTT & clock offset
- `GET /api/vehicles/:key/logs` — autopilot onboard `LOG_ENTRY` list
- `GET /api/vehicles/:key/telemetry` — full `VehicleTelemetrySnapshot` (attitude, position, GPS, IMU, vibration, EKF/estimator, batteries, ESCs, RC, radio, mount/camera, videoStreams, ADS-B, terrain)
- `GET /api/vehicles/:key/telemetry/rates` | `POST /api/vehicles/:key/telemetry/rate` (`{ msgId, hz, priority? }`)

### Parameters, Diagnostics & Commands
- `GET /api/vehicles/:key/parameters` | `POST /api/vehicles/:key/parameters/sync`
- `POST /api/vehicles/:key/parameters/:name` — `{ value, authorized: true, actor }`
- `GET /api/vehicles/:key/parameters/backups` | `POST /api/vehicles/:key/parameters/backup` (`{ label }`)
- `POST /api/vehicles/:key/parameters/restore` — `{ backupId, auth: { authorized: true, actor } }`
- `GET /api/vehicles/:key/parameters/history`
- `GET /api/vehicles/:key/diagnostics` — evaluated `DiagnosticFinding[]`
- `POST /api/vehicles/:key/commands` — `{ command, params?, authorized?, actor? }`

### Calibration
- `GET /api/vehicles/:key/calibration/supported`
- `POST /api/vehicles/:key/calibration/start` — `{ type, auth: { authorized: true, actor } }`
- `GET /api/calibration/:sessionId`
- `POST /api/calibration/:sessionId/confirm` — `{ action? }`
- `POST /api/calibration/:sessionId/cancel`

### Missions, Camera/Gimbal & Flight Control
- `GET /api/vehicles/:key/missions?type=mission|fence|rally`
- `POST /api/vehicles/:key/missions/upload` — `{ plan, auth }`
- `POST /api/vehicles/:key/missions/download` — `{ type }`
- `POST /api/vehicles/:key/missions/clear` — `{ type, auth }`
- `POST /api/vehicles/:key/camera/capture` — `{ intervalS?, totalImages?, auth }`
- `POST /api/vehicles/:key/gimbal/pitch-yaw` — `{ pitchDeg, yawDeg, auth }`
- `POST /api/vehicles/:key/flight/arm` (`{ arm, force?, auth }`), `/flight/mode` (`{ mode, auth }`), `/flight/takeoff` (`{ altitudeM, auth }`), `/flight/land` (`{ auth }`), `/flight/rtl` (`{ auth }`) — return `403` unless `GCS_ALLOW_FLIGHT_CONTROL=true`.

### Recording & Offline Playback
- `GET /api/recordings` | `POST /api/recordings/start` | `POST /api/recordings/stop`
- `GET /api/playback/status` | `POST /api/playback/open` (`{ recordingId }`) | `POST /api/playback/play` | `POST /api/playback/pause` | `POST /api/playback/seek` (`{ offsetMs }`) | `POST /api/playback/speed` (`{ rate }`)

---

## 4. WebSocket Event Stream (`/ws?token=...`)
Every message is JSON `{ "type": "<EventName>", "payload": { ... } }`:
- `EngineStarted`, `EngineStopped`
- `LinkConnected`, `LinkDisconnected`, `LinkStateChanged`
- `VehicleDiscovered`, `VehicleDisconnected`, `VehicleStateUpdated`
- `TelemetryUpdated`, `TelemetryStale`
- `ParameterUpdated`
- `CalibrationProgress`, `CalibrationCompleted`, `CalibrationFailed`
- `CommandResult`, `DiagnosticRaised`
- `LogRecordingStarted`, `LogRecordingStopped`

---

## 5. Plain JavaScript Client Snippet (For React `.jsx`/`.js` Frontend)

```js
const BASE_URL = 'http://127.0.0.1:48080';
const TOKEN = 'dev-local-secret-token-change-me';

export async function apiFetch(path, options = {}) {
  const res = await fetch(`${BASE_URL}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${TOKEN}`,
      ...(options.headers || {}),
    },
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`${data.error}: ${data.message}`);
  return data;
}

export function connectEvents(onEvent) {
  const ws = new WebSocket(`ws://127.0.0.1:48080/ws?token=${encodeURIComponent(TOKEN)}`);
  ws.onmessage = (ev) => onEvent(JSON.parse(ev.data));
  return () => ws.close();
}
```
