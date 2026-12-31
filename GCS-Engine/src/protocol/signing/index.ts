import crypto from 'node:crypto';

/**
 * MAVLink 2 signing epoch: 2015-01-01T00:00:00Z in 10-microsecond units.
 */
const MAVLINK_SIGNING_EPOCH_MS = Date.UTC(2015, 0, 1, 0, 0, 0, 0);

export const MAVLINK2_SIGNATURE_LEN = 13;
export const MAVLINK2_IFLAG_SIGNED = 0x01;

export interface SigningVerificationResult {
  valid: boolean;
  linkId: number;
  timestampTicks: bigint;
  reason?: string;
}

export function currentSigningTimestampTicks(nowMs = Date.now()): bigint {
  const deltaMs = Math.max(0, nowMs - MAVLINK_SIGNING_EPOCH_MS);
  return BigInt(Math.floor(deltaMs)) * 100n;
}

export function computeMavlink2Signature(
  secretKey32: Uint8Array,
  frameUpToCrc: Uint8Array,
  linkId: number,
  timestampTicks: bigint,
): Uint8Array {
  const hash = crypto.createHash('sha256');
  hash.update(secretKey32);
  hash.update(frameUpToCrc);
  const trailerHead = new Uint8Array(7);
  trailerHead[0] = linkId & 0xff;
  let ts = timestampTicks;
  for (let i = 0; i < 6; i++) {
    trailerHead[1 + i] = Number(ts & 0xffn);
    ts >>= 8n;
  }
  hash.update(trailerHead);
  const digest = hash.digest();
  return new Uint8Array(digest.subarray(0, 6));
}

export function appendMavlink2Signature(
  frameUpToCrc: Uint8Array,
  secretKey32: Uint8Array,
  linkId: number,
  timestampTicks: bigint,
): Uint8Array {
  const sig = computeMavlink2Signature(secretKey32, frameUpToCrc, linkId, timestampTicks);
  const out = new Uint8Array(frameUpToCrc.length + MAVLINK2_SIGNATURE_LEN);
  out.set(frameUpToCrc, 0);
  const offset = frameUpToCrc.length;
  out[offset] = linkId & 0xff;
  let ts = timestampTicks;
  for (let i = 0; i < 6; i++) {
    out[offset + 1 + i] = Number(ts & 0xffn);
    ts >>= 8n;
  }
  out.set(sig, offset + 7);
  return out;
}

export const MAVLINK2_SIGNATURE_MAX_CLOCK_SKEW_MS = 60_000;

export interface SigningVerifierOptions {
  /** Local clock used to bound replay of old/future signed frames (default Date.now). */
  nowMs?: () => number;
  /** Accepted distance from local signing time, in milliseconds (default 60 s per MAVLink 2 spec). */
  maxClockSkewMs?: number;
}

export class MavlinkSigningVerifier {
  private readonly lastTimestamps = new Map<string, bigint>();
  private readonly nowMs: () => number;
  private readonly maxClockSkewTicks: bigint;

  constructor(options: SigningVerifierOptions = {}) {
    this.nowMs = options.nowMs ?? (() => Date.now());
    const maxSkewMs = options.maxClockSkewMs ?? MAVLINK2_SIGNATURE_MAX_CLOCK_SKEW_MS;
    if (!Number.isFinite(maxSkewMs) || maxSkewMs <= 0) {
      throw new Error('maxClockSkewMs must be a positive number');
    }
    this.maxClockSkewTicks = BigInt(Math.floor(maxSkewMs)) * 100n;
  }

  verify(
    fullFrame: Uint8Array,
    secretKey32: Uint8Array,
    sourceKey: string,
  ): SigningVerificationResult {
    if (fullFrame.length < 12 + MAVLINK2_SIGNATURE_LEN) {
      return { valid: false, linkId: 0, timestampTicks: 0n, reason: 'Frame too short for signature' };
    }
    const sigOffset = fullFrame.length - MAVLINK2_SIGNATURE_LEN;
    const frameUpToCrc = fullFrame.subarray(0, sigOffset);
    const linkId = fullFrame[sigOffset]!;
    let timestampTicks = 0n;
    for (let i = 0; i < 6; i++) {
      timestampTicks |= BigInt(fullFrame[sigOffset + 1 + i]!) << BigInt(i * 8);
    }
    const receivedSig = fullFrame.subarray(sigOffset + 7, sigOffset + 13);
    const expectedSig = computeMavlink2Signature(secretKey32, frameUpToCrc, linkId, timestampTicks);

    if (!crypto.timingSafeEqual(receivedSig, expectedSig)) {
      return { valid: false, linkId, timestampTicks, reason: 'Signature mismatch' };
    }

    const nowTicks = currentSigningTimestampTicks(this.nowMs());
    const skewTicks = timestampTicks > nowTicks ? timestampTicks - nowTicks : nowTicks - timestampTicks;
    if (skewTicks > this.maxClockSkewTicks) {
      return {
        valid: false,
        linkId,
        timestampTicks,
        reason: timestampTicks < nowTicks
          ? 'Signature timestamp expired'
          : 'Signature timestamp is in the future',
      };
    }

    const monoKey = `${sourceKey}:${linkId}`;
    const lastTs = this.lastTimestamps.get(monoKey);
    if (lastTs !== undefined && timestampTicks <= lastTs) {
      return { valid: false, linkId, timestampTicks, reason: 'Non-monotonic signature timestamp' };
    }
    this.lastTimestamps.set(monoKey, timestampTicks);
    return { valid: true, linkId, timestampTicks };
  }
}
