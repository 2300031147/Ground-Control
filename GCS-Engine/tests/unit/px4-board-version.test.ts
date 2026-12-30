import { describe, expect, it } from 'vitest';
import { decodePx4BoardVersion } from '../../src/firmware/px4/index.js';

// Genuine PX4 encoding (upstream PX4-Autopilot): AUTOPILOT_VERSION
// board_version = px4_board_version() = CONFIG_CDCACM_PRODUCTID, the plain
// USB product ID. Board IDs below come from the reviewed mapping built from
// official PX4 defconfigs (VID/PID per target).

describe('decodePx4BoardVersion', () => {
  it('decodes genuine PX4-reference boards where PID equals board ID', () => {
    // FMUv6X: VID 0x3185, PID 0x0035 = board 53.
    expect(decodePx4BoardVersion(0x0035, 0x3185, 0x0035)).toBe(53);
    // FMUv6C: VID 0x3185, PID 0x0038 = board 56.
    expect(decodePx4BoardVersion(0x0038, 0x3185, 0x0038)).toBe(56);
    // FMUv5 (0x26ac:0x0032) shares its USB identity with RadioLink PIX6
    // (board 1410), so USB evidence alone is ambiguous and rejected.
    expect(decodePx4BoardVersion(0x0032, 0x26ac, 0x0032)).toBeUndefined();
  });

  it('resolves vendor boards where PID differs from board ID', () => {
    // Holybro Durandal V1 / SPRacing H7 Extreme: VID 0x3162, PID 0x004b,
    // both reviewed as board 139.
    expect(decodePx4BoardVersion(0x004b, 0x3162, 0x004b)).toBe(139);
    // ModalAI FC-V1: VID 0x0483... (reviewed pair) board 41775.
    expect(decodePx4BoardVersion(41775, 0x0483, 41775)).toBe(41775);
  });

  it('rejects ambiguous reviewed USB identities', () => {
    // Holybro Kakute H7 family: VID 0x3162 PID 0x0050 maps to boards
    // 1048/1053/1058/5409 — USB identity alone cannot distinguish them.
    expect(decodePx4BoardVersion(0x0050, 0x3162, 0x0050)).toBeUndefined();
    // Generic H743 PID 0x1b8c:0x0036 covers many board IDs.
    expect(decodePx4BoardVersion(0x0036, 0x1b8c, 0x0036)).toBeUndefined();
    // CUAV shared PID 0x3163:0x004c covers eight board IDs.
    expect(decodePx4BoardVersion(0x004c, 0x3163, 0x004c)).toBeUndefined();
  });

  it('accepts the <<16 form only when unambiguous, rejects contradictory forms', () => {
    // Fork encoding PID in the high word, low word zero (FMUv6X pair).
    expect(decodePx4BoardVersion(0x0035 << 16, 0x3185, 0x0035)).toBe(53);
    // Both words present and equal.
    expect(decodePx4BoardVersion((0x0035 << 16) | 0x0035, 0x3185, 0x0035)).toBe(53);
    // Both forms present but disagreeing: ambiguous, rejected.
    expect(decodePx4BoardVersion((0x0032 << 16) | 0x0035, 0x3185, 0x0035)).toBeUndefined();
  });

  it('rejects product-id contradictions and unreviewed identities', () => {
    // board_version PID contradicts the same message's product_id.
    expect(decodePx4BoardVersion(0x0035, 0x3185, 0x0032)).toBeUndefined();
    // Unreviewed (VID,PID) pair.
    expect(decodePx4BoardVersion(0xbeef, 0x1234, 0xbeef)).toBeUndefined();
    // SITL reports board_version 1 with no USB identity: unreviewed.
    expect(decodePx4BoardVersion(1, 0, 0)).toBeUndefined();
    // Zero board_version carries no identity.
    expect(decodePx4BoardVersion(0, 0x26ac, 0x0032)).toBeUndefined();
  });

  it('falls back to product-id-only lookup only when globally unambiguous', () => {
    // PID 0x004b resolves to board 139 for every reviewed vendor.
    expect(decodePx4BoardVersion(0x004b, 0, 0x004b)).toBe(139);
    // PID 0x0032 is board 50 for PX4 FMUv5 but 1410 for RadioLink PIX6.
    expect(decodePx4BoardVersion(0x0032, 0, 0x0032)).toBeUndefined();
    expect(decodePx4BoardVersion(0x004c, 0, 0x004c)).toBeUndefined();
  });
});
