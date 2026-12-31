// Live ULog streaming session state machine: capability gate, sequence
// tracking, ack/loss accounting, bounded storage, partial-log preservation.

export type UlogStreamState =
  | 'idle'
  | 'negotiating'
  | 'streaming'
  | 'degraded'
  | 'terminating'
  | 'terminated'
  | 'failed';

export interface UlogStreamSession {
  state: UlogStreamState;
  supported: boolean;
  nextExpectedSeq: number;
  receivedChunks: number;
  duplicateChunks: number;
  lostChunks: number;
  droppedBytes: number;
  ackedSeq: number;
  bufferedBytes: number;
  maxBufferedBytes: number;
  partial: boolean;
  terminationReason: string | null;
}

export interface ChunkOutcome {
  session: UlogStreamSession;
  accepted: boolean;
  droppedBytes: number;
  lostChunksAdded: number;
  reason: string;
}

export function createUlogStreamSession(input: { supported: boolean; maxBufferedBytes: number }): UlogStreamSession {
  if (!Number.isFinite(input.maxBufferedBytes) || input.maxBufferedBytes <= 0)
    throw new Error('maxBufferedBytes must be positive');
  return {
    state: 'idle',
    supported: input.supported,
    nextExpectedSeq: 0,
    receivedChunks: 0,
    duplicateChunks: 0,
    lostChunks: 0,
    droppedBytes: 0,
    ackedSeq: -1,
    bufferedBytes: 0,
    maxBufferedBytes: input.maxBufferedBytes,
    partial: false,
    terminationReason: null,
  };
}

export function startUlogStream(session: UlogStreamSession): UlogStreamSession {
  if (!session.supported) return { ...session, state: 'failed', terminationReason: 'unsupported-capability' };
  if (session.state !== 'idle') return session;
  return { ...session, state: 'negotiating' };
}

export function beginStreaming(session: UlogStreamSession): UlogStreamSession {
  if (session.state !== 'negotiating' && session.state !== 'idle') return session;
  if (!session.supported) return { ...session, state: 'failed', terminationReason: 'unsupported-capability' };
  return { ...session, state: 'streaming' };
}

/** Records one chunk by sequence number. Chunks beyond the storage cap are dropped and mark the log partial. */
export function onChunk(session: UlogStreamSession, seq: number, byteCount: number): ChunkOutcome {
  if (!Number.isInteger(seq) || seq < 0) throw new Error('seq must be a non-negative integer');
  if (!Number.isFinite(byteCount) || byteCount < 0) throw new Error('byteCount must be non-negative');
  if (session.state !== 'streaming' && session.state !== 'degraded')
    return { session, accepted: false, droppedBytes: byteCount, lostChunksAdded: 0, reason: `chunk rejected in state ${session.state}` };

  if (seq < session.nextExpectedSeq) {
    const next = { ...session, duplicateChunks: session.duplicateChunks + 1 };
    return { session: next, accepted: false, droppedBytes: 0, lostChunksAdded: 0, reason: 'duplicate' };
  }

  const lostChunksAdded = seq - session.nextExpectedSeq;
  const room = session.maxBufferedBytes - session.bufferedBytes;
  if (byteCount > room) {
    const next: UlogStreamSession = {
      ...session,
      state: 'degraded',
      lostChunks: session.lostChunks + lostChunksAdded,
      nextExpectedSeq: seq + 1,
      droppedBytes: session.droppedBytes + byteCount,
      partial: true,
    };
    return { session: next, accepted: false, droppedBytes: byteCount, lostChunksAdded, reason: 'storage-cap-exceeded' };
  }

  const next: UlogStreamSession = {
    ...session,
    nextExpectedSeq: seq + 1,
    receivedChunks: session.receivedChunks + 1,
    lostChunks: session.lostChunks + lostChunksAdded,
    bufferedBytes: session.bufferedBytes + byteCount,
    partial: session.partial || lostChunksAdded > 0,
    state: lostChunksAdded > 0 ? 'degraded' : session.state === 'degraded' ? 'streaming' : session.state,
  };
  return { session: next, accepted: true, droppedBytes: 0, lostChunksAdded, reason: lostChunksAdded ? 'gap-detected' : 'accepted' };
}

export function onAck(session: UlogStreamSession, ackedSeq: number): UlogStreamSession {
  if (!Number.isInteger(ackedSeq) || ackedSeq < -1) throw new Error('ackedSeq must be an integer >= -1');
  return { ...session, ackedSeq: Math.max(session.ackedSeq, ackedSeq) };
}

/** Cumulative acked byte estimate is not tracked; unacked chunks = received - (ackedSeq+1) clamped. */
export function unackedChunks(session: UlogStreamSession): number {
  return Math.max(0, session.nextExpectedSeq - session.lostChunks - (session.ackedSeq + 1));
}

export type TerminationReason = 'complete' | 'operator-stop' | 'link-loss' | 'cap-exceeded' | 'unsupported-capability';

/**
 * Graceful termination. The partial log is preserved (flagged partial) whenever
 * chunks were lost/dropped or the stream ended before completion; buffered
 * bytes are retained in the returned session for the caller to persist.
 */
export function terminateUlogStream(session: UlogStreamSession, reason: TerminationReason): UlogStreamSession {
  const partial =
    reason !== 'complete' ||
    session.lostChunks > 0 ||
    session.droppedBytes > 0 ||
    session.partial;
  return {
    ...session,
    state: reason === 'unsupported-capability' ? 'failed' : 'terminated',
    partial,
    terminationReason: reason,
  };
}

export function storageUtilization(session: UlogStreamSession): number {
  return session.maxBufferedBytes > 0 ? session.bufferedBytes / session.maxBufferedBytes : 0;
}
