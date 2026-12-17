# GCS-Engine

Independent, standalone Ground Control Station (GCS) backend engine supporting ArduPilot and PX4 flight controllers over MAVLink 1 and MAVLink 2 (Serial/USB, UDP, TCP).

## Scope
Backend-only headless engine, authenticated local HTTP/WebSocket API server, and developer CLI. Zero frontend or Electron code is included.

## Requirements
- Node.js >= 24.0.0 LTS (uses built-in `node:sqlite`)
- npm >= 10
- Optional: `ffmpeg` / `ffprobe` for headless video stream probing/recording

## Quick Start
```bash
npm install
npm run generate:mavlink
npm run typecheck
npm run build
npm test
```

## Running the Backend Server for Frontend Development
```bash
GCS_API_TOKEN=dev-local-secret-token-change-me npm run start:server
```
See `docs/FRONTEND_HANDOFF.md` for full REST & WebSocket `/ws` API contracts and plain JavaScript (`.js`/`.jsx`) client usage.
See `docs/ARCHITECTURE.md` and `docs/BACKEND_API.md` for internal architecture and in-process TypeScript APIs.
