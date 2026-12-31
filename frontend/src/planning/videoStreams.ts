// Multiple video stream sessions: primary/secondary selection, PiP layout,
// command routing guard, and clean removal. Pure: inputs are never mutated.
// Tasks 063/094: Streams are keyed by `${componentId}:${streamId}` so two
// cameras sharing the same MAVLink stream_id never collide.

export type StreamStatus = 'idle' | 'starting' | 'running' | 'error' | 'stopped';

export type StreamHealthState = 'healthy' | 'degraded' | 'down' | 'unknown';

export interface StreamHealth {
  state: StreamHealthState;
  lastFrameAtMs: number | null;
  fps: number | null;
}

export interface VideoStreamSession {
  streamId: string;
  componentId: number;
  cameraId: number;
  uri: string;
  status: StreamStatus;
  health: StreamHealth;
}

export const MAX_STREAMS = 4;

/** Composite stream identity preventing collisions across camera components. */
export function streamKey(componentId: number, streamId: string | number): string {
  return `${componentId}:${streamId}`;
}

export function sessionKey(session: Pick<VideoStreamSession, 'componentId' | 'streamId'>): string {
  return streamKey(session.componentId, session.streamId);
}

export function parseStreamKey(key: string): { componentId: number; streamId: string } | null {
  const idx = key.indexOf(':');
  if (idx <= 0 || idx >= key.length - 1) return null;
  const compStr = key.slice(0, idx);
  if (!/^\d+$/.test(compStr)) return null;
  const componentId = Number(compStr);
  if (!Number.isInteger(componentId) || componentId < 0) return null;
  return { componentId, streamId: key.slice(idx + 1) };
}

function matchesKeyOrId(
  sessions: readonly VideoStreamSession[],
  keyOrId: string,
): VideoStreamSession | undefined {
  const exact = sessions.find((s) => sessionKey(s) === keyOrId);
  if (exact) return exact;
  // Fallback for bare streamId only when unambiguous across components.
  const byId = sessions.filter((s) => s.streamId === keyOrId);
  return byId.length === 1 ? byId[0] : undefined;
}

export function createStreamSession(input: {
  streamId: string;
  componentId: number;
  cameraId: number;
  uri: string;
}): VideoStreamSession {
  if (!input.streamId.trim()) throw new Error('streamId is required');
  if (!/^(udp|rtsp):\/\//i.test(input.uri)) throw new Error(`Unsupported stream URI scheme: ${input.uri}`);
  if (!Number.isInteger(input.componentId) || !Number.isInteger(input.cameraId))
    throw new Error('componentId and cameraId must be integers');
  return {
    streamId: input.streamId,
    componentId: input.componentId,
    cameraId: input.cameraId,
    uri: input.uri,
    status: 'starting',
    health: { state: 'unknown', lastFrameAtMs: null, fps: null },
  };
}

export function addStream(sessions: readonly VideoStreamSession[], s: VideoStreamSession): VideoStreamSession[] {
  if (sessions.length >= MAX_STREAMS) throw new Error(`At most ${MAX_STREAMS} video streams are supported`);
  const key = sessionKey(s);
  if (sessions.some((x) => sessionKey(x) === key)) throw new Error(`Stream ${key} already exists`);
  return [...sessions, s];
}

export function updateStreamStatus(
  sessions: readonly VideoStreamSession[],
  streamIdOrKey: string,
  status: StreamStatus,
): VideoStreamSession[] {
  const target = matchesKeyOrId(sessions, streamIdOrKey);
  if (!target) return sessions.map((s) => ({ ...s }));
  const targetKey = sessionKey(target);
  return sessions.map((s) => (sessionKey(s) === targetKey ? { ...s, status } : s));
}

export function updateStreamHealth(
  sessions: readonly VideoStreamSession[],
  streamIdOrKey: string,
  health: StreamHealth,
): VideoStreamSession[] {
  const target = matchesKeyOrId(sessions, streamIdOrKey);
  if (!target) return sessions.map((s) => ({ ...s }));
  const targetKey = sessionKey(target);
  return sessions.map((s) => (sessionKey(s) === targetKey ? { ...s, health: { ...health } } : s));
}

export function getStream(
  sessions: readonly VideoStreamSession[],
  streamIdOrKey: string,
): VideoStreamSession | undefined {
  return matchesKeyOrId(sessions, streamIdOrKey);
}

export function selectPrimary(
  sessions: readonly VideoStreamSession[],
  primaryKeyOrId: string,
): VideoStreamSession {
  const s = getStream(sessions, primaryKeyOrId);
  if (!s) throw new Error(`Stream ${primaryKeyOrId} not found`);
  return s;
}

export function selectSecondary(
  sessions: readonly VideoStreamSession[],
  primaryKeyOrId: string,
  secondaryKeyOrId: string,
): VideoStreamSession {
  const primary = getStream(sessions, primaryKeyOrId);
  const secondary = getStream(sessions, secondaryKeyOrId);
  if (primary && secondary && sessionKey(primary) === sessionKey(secondary))
    throw new Error('Secondary stream must differ from the primary stream');
  if (secondaryKeyOrId === primaryKeyOrId)
    throw new Error('Secondary stream must differ from the primary stream');
  if (!secondary) throw new Error(`Stream ${secondaryKeyOrId} not found`);
  return secondary;
}

export type PipCorner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

export interface PipLayout {
  mode: 'none' | 'single' | 'pip' | 'side-by-side';
  primaryStreamId: string | null;
  secondaryStreamId: string | null;
  primaryKey: string | null;
  secondaryKey: string | null;
  pipCorner: PipCorner;
  note: string;
}

function isDisplayable(s: VideoStreamSession): boolean {
  return s.status === 'running' || s.status === 'starting';
}

/** Decides single / PiP / side-by-side layout from the selected primary and secondary. */
export function pipLayout(
  sessions: readonly VideoStreamSession[],
  primaryKeyOrId: string | null,
  secondaryKeyOrId: string | null = null,
  corner: PipCorner = 'bottom-right',
): PipLayout {
  const primary = primaryKeyOrId ? getStream(sessions, primaryKeyOrId) : undefined;
  if (!primary || !isDisplayable(primary)) {
    const fallback = sessions.find(isDisplayable);
    if (!fallback)
      return {
        mode: 'none',
        primaryStreamId: null,
        secondaryStreamId: null,
        primaryKey: null,
        secondaryKey: null,
        pipCorner: corner,
        note: 'No displayable stream.',
      };
    return {
      mode: 'single',
      primaryStreamId: fallback.streamId,
      secondaryStreamId: null,
      primaryKey: sessionKey(fallback),
      secondaryKey: null,
      pipCorner: corner,
      note: 'Selected primary is unavailable; showing the first displayable stream.',
    };
  }
  const primaryComposite = sessionKey(primary);
  const candidateSecondary = secondaryKeyOrId ? getStream(sessions, secondaryKeyOrId) : undefined;
  const secondary =
    candidateSecondary && sessionKey(candidateSecondary) !== primaryComposite ? candidateSecondary : undefined;
  if (!secondary || !isDisplayable(secondary))
    return {
      mode: 'single',
      primaryStreamId: primary.streamId,
      secondaryStreamId: null,
      primaryKey: primaryComposite,
      secondaryKey: null,
      pipCorner: corner,
      note: 'Only the primary stream is displayable.',
    };
  return {
    mode: 'pip',
    primaryStreamId: primary.streamId,
    secondaryStreamId: secondary.streamId,
    primaryKey: primaryComposite,
    secondaryKey: sessionKey(secondary),
    pipCorner: corner,
    note: 'Secondary stream shown as picture-in-picture over the primary.',
  };
}

export interface RoutingGuardResult {
  ok: boolean;
  reason: string;
  expectedComponentId: number | null;
}

/** Camera/stream commands must target the selected stream's component, never another camera's component. */
export function routingGuard(
  sessions: readonly VideoStreamSession[],
  selectedKeyOrId: string | null,
  targetComponentId: number,
): RoutingGuardResult {
  if (!selectedKeyOrId)
    return { ok: false, reason: 'No stream is selected; select a primary stream before sending camera commands.', expectedComponentId: null };
  const s = getStream(sessions, selectedKeyOrId);
  if (!s) return { ok: false, reason: `Selected stream ${selectedKeyOrId} no longer exists.`, expectedComponentId: null };
  if (s.componentId !== targetComponentId)
    return {
      ok: false,
      reason: `Command targets component ${targetComponentId} but the selected stream belongs to component ${s.componentId}.`,
      expectedComponentId: s.componentId,
    };
  return { ok: true, reason: 'Command targets the selected stream component.', expectedComponentId: s.componentId };
}

export interface RemovalResult {
  sessions: VideoStreamSession[];
  removed: VideoStreamSession | undefined;
  newPrimaryStreamId: string | null;
  newPrimaryKey: string | null;
  cleanupActions: string[];
}

/** Removes a stream and cleans up selection state: a removed primary is replaced by the next displayable stream. */
export function removeStream(
  sessions: readonly VideoStreamSession[],
  streamIdOrKey: string,
  currentPrimaryKeyOrId: string | null,
): RemovalResult {
  const removed = getStream(sessions, streamIdOrKey);
  const removedKey = removed ? sessionKey(removed) : null;
  const remaining = removedKey ? sessions.filter((s) => sessionKey(s) !== removedKey) : [...sessions];
  const currentPrimary = currentPrimaryKeyOrId ? getStream(sessions, currentPrimaryKeyOrId) : undefined;
  const currentPrimaryKey = currentPrimary ? sessionKey(currentPrimary) : null;
  const cleanupActions: string[] = [];
  let newPrimaryStreamId = currentPrimary?.streamId ?? currentPrimaryKeyOrId;
  let newPrimaryKey = currentPrimaryKey;
  if (removed && removedKey) {
    cleanupActions.push(`stopped stream ${removedKey} (${removed.uri})`);
    if (currentPrimaryKey === removedKey || currentPrimaryKeyOrId === removedKey) {
      const next = remaining.find(isDisplayable) ?? remaining[0];
      newPrimaryStreamId = next?.streamId ?? null;
      newPrimaryKey = next ? sessionKey(next) : null;
      cleanupActions.push(newPrimaryKey ? `promoted ${newPrimaryKey} to primary` : 'no primary stream remains');
    }
  }
  return {
    sessions: remaining.map((s) => ({ ...s })),
    removed,
    newPrimaryStreamId,
    newPrimaryKey,
    cleanupActions,
  };
}
