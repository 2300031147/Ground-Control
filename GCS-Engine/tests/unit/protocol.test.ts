import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  DialectRegistry,
  MavlinkEncoder,
  MavlinkStreamParser,
} from '../../src/protocol/index.js';
import { MavlinkSigningVerifier } from '../../src/protocol/signing/index.js';

describe('MAVLink Protocol Engine', () => {
  const dialects = new DialectRegistry();
  const encoder = new MavlinkEncoder(dialects);

  it('loads common and ardupilotmega dialects with verified CRC_EXTRA', () => {
    const hb = dialects.getMessageByName('HEARTBEAT');
    expect(hb?.id).toBe(0);
    expect(hb?.crcExtra).toBe(50);

    const ekf = dialects.getMessageByName('EKF_STATUS_REPORT');
    expect(ekf?.id).toBe(193);
    expect(ekf?.dialect).toBe('ardupilotmega');
  });

  it('encodes and decodes MAVLink 1 and MAVLink 2 including extensions and partial chunks', () => {
    const parser = new MavlinkStreamParser(dialects);

    const v1Frame = encoder.encode(
      'HEARTBEAT',
      { type: 2, autopilot: 3, base_mode: 81, custom_mode: 5, system_status: 4, mavlink_version: 3 },
      { version: 1, sysId: 1, compId: 1, seq: 10 },
    );

    const v2Frame = encoder.encode(
      'GPS_RAW_INT',
      {
        time_usec: 12345678,
        fix_type: 3,
        lat: 374219999,
        lon: -1220840575,
        alt: 35000,
        eph: 95,
        epv: 130,
        vel: 420,
        cog: 9000,
        satellites_visible: 14,
        h_acc: 1500, // extension field
      },
      { version: 2, sysId: 1, compId: 1, seq: 12 },
    );

    // Combine with leading garbage and split into arbitrary 3-byte chunks
    const combined = new Uint8Array(3 + v1Frame.length + v2Frame.length);
    combined.set([0xaa, 0xbb, 0xcc], 0);
    combined.set(v1Frame, 3);
    combined.set(v2Frame, 3 + v1Frame.length);

    const allPackets = [];
    for (let i = 0; i < combined.length; i += 3) {
      const res = parser.feed('link-1', combined.subarray(i, i + 3));
      allPackets.push(...res.packets);
    }

    expect(allPackets).toHaveLength(2);
    expect(allPackets[0]!.version).toBe(1);
    expect(allPackets[0]!.msgName).toBe('HEARTBEAT');
    expect(allPackets[0]!.fields.custom_mode).toBe(5);

    expect(allPackets[1]!.version).toBe(2);
    expect(allPackets[1]!.msgName).toBe('GPS_RAW_INT');
    expect(allPackets[1]!.fields.h_acc).toBe(1500);

    // Sequence jump 10 -> 12 means 1 packet lost
    const loss = parser.getPacketLossEstimate('link-1', 1, 1);
    expect(loss.received).toBe(2);
    expect(loss.lost).toBe(1);
  });

  it('rejects bad CRC and preserves unknown message IDs', () => {
    const parser = new MavlinkStreamParser(dialects);
    const frame = encoder.encode('ATTITUDE', { roll: 0.5, pitch: -0.2, yaw: 1.0 }, { sysId: 1, compId: 1 });
    frame[frame.length - 1] ^= 0xff; // corrupt CRC
    const bad = parser.feed('link-1', frame);
    expect(bad.packets).toHaveLength(0);
    expect(bad.errors[0]?.reason).toBe('crc_mismatch');

    // Construct unknown MAVLink 2 message ID 999999
    const unk = new Uint8Array([0xfd, 2, 0, 0, 1, 2, 1, 0x3f, 0x42, 0x0f, 0xaa, 0xbb, 0x00, 0x00]);
    const unkRes = parser.feed('link-1', unk);
    expect(unkRes.packets).toHaveLength(1);
    expect(unkRes.packets[0]!.known).toBe(false);
    expect(unkRes.packets[0]!.msgId).toBe(999999);
    expect(unkRes.packets[0]!.payload).toEqual(new Uint8Array([0xaa, 0xbb]));
  });

  it('verifies MAVLink 2 packet signing and rejects tampered/replay packets', () => {
    const key = crypto.randomBytes(32);
    const parser = new MavlinkStreamParser(dialects, {
      getSigningKey: () => key,
      requireSignedOnSignedLinks: true,
    });

    const signedFrame = encoder.encode(
      'HEARTBEAT',
      { type: 2, autopilot: 3, base_mode: 81, custom_mode: 0, system_status: 4, mavlink_version: 3 },
      { sysId: 1, compId: 1, signingKey: key, signingLinkId: 1 },
    );

    const okRes = parser.feed('signed-link', signedFrame);
    expect(okRes.packets).toHaveLength(1);
    expect(okRes.packets[0]!.signed).toBe(true);
    expect(okRes.packets[0]!.signatureValid).toBe(true);

    // Replay same timestamp -> rejected
    const replayRes = parser.feed('signed-link', signedFrame);
    expect(replayRes.packets).toHaveLength(0);
    expect(replayRes.errors[0]?.reason).toBe('signature_invalid');

    // Unsigned packet on signed link -> rejected
    const unsigned = encoder.encode('HEARTBEAT', { type: 2 }, { sysId: 1, compId: 1 });
    const unsigRes = parser.feed('signed-link', unsigned);
    expect(unsigRes.packets).toHaveLength(0);
    expect(unsigRes.errors[0]?.reason).toBe('unsigned_rejected');
  });

  it('rejects signed frames whose timestamp is outside the replay window', () => {
    const key = crypto.randomBytes(32);
    const frame = encoder.encode(
      'HEARTBEAT',
      { type: 2, autopilot: 3, base_mode: 81, custom_mode: 0, system_status: 4, mavlink_version: 3 },
      { sysId: 1, compId: 1, signingKey: key, signingLinkId: 1 },
    );
    const expired = new MavlinkSigningVerifier({ nowMs: () => Date.now() + 120_000 }).verify(frame, key, 'link');
    expect(expired.valid).toBe(false);
    expect(expired.reason).toBe('Signature timestamp expired');
    const future = new MavlinkSigningVerifier({ nowMs: () => Date.now() - 120_000 }).verify(frame, key, 'link');
    expect(future.valid).toBe(false);
    expect(future.reason).toBe('Signature timestamp is in the future');
  });
});
