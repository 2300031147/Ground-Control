import { describe, expect, it } from 'vitest';
import {
  canonicalControllerIdentity,
  RedundantLinkManager,
  type LinkKind,
  type ManagedLink,
} from '../../src/services/flight-control/redundant-links.js';
import { makeVehicleKey, type VehicleKey } from '../../src/models/index.js';

const key = makeVehicleKey('serial-1', 1, 1) as VehicleKey;
const other = makeVehicleKey('serial-2', 1, 1) as VehicleKey;

function link(
  linkId: string,
  vehicleKey: VehicleKey,
  connected: boolean,
  overrides: Partial<Pick<ManagedLink, 'kind' | 'controllerIdentity' | 'lastSeenMs' | 'latencyMs' | 'packetLossPct' | 'preference'>> = {},
): ManagedLink {
  return {
    linkId,
    kind: (overrides.kind ?? 'serial') as LinkKind,
    vehicleKey,
    controllerIdentity: overrides.controllerIdentity ?? 'vid:pid:board:1',
    connected,
    lastSeenMs: overrides.lastSeenMs ?? 1000,
    latencyMs: overrides.latencyMs ?? 10,
    packetLossPct: overrides.packetLossPct ?? 0,
    preference: overrides.preference ?? 0,
  };
}

describe('RedundantLinkManager.setActive (task 089)', () => {
  it('selects a connected link bound to the vehicle', () => {
    const m = new RedundantLinkManager();
    m.upsert(link('serial-1', key, true));
    m.upsert(link('udp-1', key, true));
    const active = m.setActive(key, 'udp-1');
    expect(active.linkId).toBe('udp-1');
    expect(m.activeLink(key)?.linkId).toBe('udp-1');
  });

  it('rejects disconnected links and links of another vehicle', () => {
    const m = new RedundantLinkManager();
    m.upsert(link('serial-1', key, false));
    m.upsert(link('serial-2', other, true));
    expect(() => m.setActive(key, 'serial-1')).toThrow(/disconnected/);
    expect(() => m.setActive(key, 'serial-2')).toThrow(/not bound/);
    expect(() => m.setActive(key, 'missing')).toThrow(/not bound/);
  });

  it('evaluateFailover switches when the active link disconnects', () => {
    const m = new RedundantLinkManager();
    m.upsert(link('serial-1', key, true));
    m.upsert(link('udp-1', key, true));
    m.setActive(key, 'serial-1');
    m.markDisconnected('serial-1');
    const decision = m.evaluateFailover(key, 2000);
    expect(decision.outcome).toBe('failover');
    expect(decision.activeLinkId).toBe('udp-1');
    expect(decision.previousLinkId).toBe('serial-1');
  });
});

describe('physical-controller identity matching (task 089)', () => {
  it('canonicalControllerIdentity normalizes verified hardware IDs and rejects placeholders', () => {
    expect(canonicalControllerIdentity('  UID:0039004E3230510E36333136  ')).toBe('uid:0039004e3230510e36333136');
    expect(canonicalControllerIdentity('0483:5740:140:1')).toBe('0483:5740:140:1');
    expect(canonicalControllerIdentity('USB:26AC:0011:SN123456')).toBe('usb:26ac:0011:sn123456');

    for (const bad of [
      '',
      '   ',
      null,
      undefined,
      'unknown',
      'UNKNOWN',
      '0000',
      '00:00:00:00',
      '0x0000',
      'ffffffff',
      'default',
      'Default',
      'n/a',
      'none',
      'null',
      'undefined',
      'unverified',
      '1:1',
      '42:1',
      '1',
      'sys1:comp1',
      'mav:1:1',
      '?:?:?:1',
      '0483:5740:?:1',
      'uid:00000000',
      'serial:unknown',
      'usb:0000:0000',
    ]) {
      expect(canonicalControllerIdentity(bad), `expected null for ${String(bad)}`).toBeNull();
    }
  });

  it('supports same-UID multi-transport grouping and failover across USB, radio, TCP, and UDP', () => {
    const m = new RedundantLinkManager();
    const uid = 'UID:0039004E3230510E36333136';
    m.upsert(link('usb-1', key, true, { kind: 'serial', controllerIdentity: uid, lastSeenMs: 1000, latencyMs: 5 }));
    m.upsert(link('radio-1', key, true, { kind: 'radio', controllerIdentity: uid.toLowerCase(), lastSeenMs: 1000, latencyMs: 40 }));
    m.upsert(link('tcp-1', key, true, { kind: 'tcp', controllerIdentity: `  ${uid}  `, lastSeenMs: 1000, latencyMs: 20 }));
    m.upsert(link('udp-1', key, true, { kind: 'udp', controllerIdentity: uid, lastSeenMs: 1000, latencyMs: 12 }));

    const groups = m.groupByPhysicalController();
    expect([...groups.keys()]).toEqual(['uid:0039004e3230510e36333136']);
    expect(groups.get('uid:0039004e3230510e36333136')!.map((l) => l.linkId)).toEqual([
      'usb-1',
      'radio-1',
      'tcp-1',
      'udp-1',
    ]);

    m.setActive(key, 'usb-1');
    expect(m.findFailoverCandidates(key, 1500).map((l) => l.linkId)).toEqual(['udp-1', 'tcp-1', 'radio-1']);

    m.markDisconnected('usb-1');
    const d1 = m.evaluateFailover(key, 1500);
    expect(d1).toMatchObject({ outcome: 'failover', activeLinkId: 'udp-1', previousLinkId: 'usb-1' });
    expect(m.groupByPhysicalController({ connectedOnly: true }).get('uid:0039004e3230510e36333136')!.map((l) => l.linkId)).toEqual([
      'radio-1',
      'tcp-1',
      'udp-1',
    ]);

    m.markDisconnected('udp-1');
    const d2 = m.evaluateFailover(key, 1500);
    expect(d2).toMatchObject({ outcome: 'failover', activeLinkId: 'tcp-1', previousLinkId: 'udp-1' });

    m.markDisconnected('tcp-1');
    const d3 = m.evaluateFailover(key, 1500);
    expect(d3).toMatchObject({ outcome: 'failover', activeLinkId: 'radio-1', previousLinkId: 'tcp-1' });
  });

  it('refuses grouping and failover across distinct controllers sharing sysId:compId', () => {
    const m = new RedundantLinkManager();
    m.upsert(link('serial-a', key, true, { kind: 'serial', controllerIdentity: 'uid:aaaa1111' }));
    m.upsert(link('udp-b', key, true, { kind: 'udp', controllerIdentity: 'uid:bbbb2222' }));
    m.upsert(link('radio-other', other, true, { kind: 'radio', controllerIdentity: 'uid:cccc3333' }));

    const groups = m.groupByPhysicalController();
    expect(groups.size).toBe(3);
    expect(m.findFailoverCandidates(key, 1500)).toEqual([]);
    expect(m.evaluateFailover(key, 1500)).toMatchObject({ outcome: 'none-available', activeLinkId: null });

    m.setActive(key, 'serial-a');
    expect(m.findFailoverCandidates(key, 1500)).toEqual([]);
    expect(() => m.setActive(key, 'udp-b')).toThrow(/does not match/);

    m.markDisconnected('serial-a');
    const decision = m.evaluateFailover(key, 1500);
    expect(decision.outcome).toBe('none-available');
    expect(decision.activeLinkId).toBeNull();
    expect(decision.previousLinkId).toBe('serial-a');
    expect(decision.reason).toMatch(/no connected backup matches/i);
  });

  it('refuses grouping and failover for missing or placeholder controller identities', () => {
    const m = new RedundantLinkManager();
    m.upsert(link('serial-1', key, true, { controllerIdentity: 'unknown' }));
    m.upsert(link('udp-1', key, true, { kind: 'udp', controllerIdentity: '0000' }));
    m.upsert(link('tcp-1', key, true, { kind: 'tcp', controllerIdentity: '?:?:?:1' }));
    m.upsert(link('radio-1', key, true, { kind: 'radio', controllerIdentity: '1:1' }));

    expect(m.groupByPhysicalController().size).toBe(0);
    expect(m.findFailoverCandidates(key, 1500)).toEqual([]);
    expect(m.evaluateFailover(key, 1500).outcome).toBe('none-available');

    m.setActive(key, 'serial-1');
    expect(m.findFailoverCandidates(key, 1500)).toEqual([]);
    m.markDisconnected('serial-1');
    const decision = m.evaluateFailover(key, 1500);
    expect(decision.outcome).toBe('none-available');
    expect(decision.reason).toMatch(/lacks a verified/i);
  });

  it('demotes stale backup links and fails over away from a stale active link', () => {
    const m = new RedundantLinkManager();
    const uid = 'uid:deadbeef01';
    m.upsert(link('serial-1', key, true, { kind: 'serial', controllerIdentity: uid, lastSeenMs: 1000, latencyMs: 5 }));
    m.upsert(link('udp-stale', key, true, { kind: 'udp', controllerIdentity: uid, lastSeenMs: 1000, latencyMs: 2 }));
    m.upsert(link('radio-fresh', key, true, { kind: 'radio', controllerIdentity: uid, lastSeenMs: 9500, latencyMs: 80 }));

    m.setActive(key, 'serial-1');
    expect(m.findFailoverCandidates(key, 10_000).map((l) => l.linkId)).toEqual(['radio-fresh', 'udp-stale']);

    const decision = m.evaluateFailover(key, 10_000);
    expect(decision).toMatchObject({ outcome: 'failover', activeLinkId: 'radio-fresh', previousLinkId: 'serial-1' });
  });

  it('hardens upsert against overwriting verified identities or merging conflicting ones', () => {
    const m = new RedundantLinkManager();
    const stored = m.upsert(link('serial-1', key, true, { controllerIdentity: '  UID:AABBCCDD  ' }));
    expect(stored.controllerIdentity).toBe('uid:aabbccdd');

    // Same verified identity (case/whitespace variation) updates health cleanly.
    const updated = m.upsert(link('serial-1', key, true, { controllerIdentity: 'uid:aabbccdd', latencyMs: 3 }));
    expect(updated.latencyMs).toBe(3);

    // Placeholder/unverified identity cannot overwrite verified identity.
    for (const bad of ['unknown', '0000', 'default', '?:?:?:1', '1:1', '']) {
      expect(() => m.upsert(link('serial-1', key, true, { controllerIdentity: bad }))).toThrow(
        /unverified or placeholder/i,
      );
    }

    // Conflicting verified identity is rejected.
    expect(() => m.upsert(link('serial-1', key, true, { controllerIdentity: 'uid:11223344' }))).toThrow(
      /conflicting identities/i,
    );

    // Repeated polling of identical raw unverified identity stays allowed, while changing it fails closed.
    m.upsert(link('udp-unverified', key, true, { kind: 'udp', controllerIdentity: '?:?:?:1' }));
    expect(() => m.upsert(link('udp-unverified', key, true, { kind: 'udp', controllerIdentity: '?:?:?:1', latencyMs: 5 }))).not.toThrow();
    expect(() => m.upsert(link('udp-unverified', key, true, { kind: 'udp', controllerIdentity: 'uid:99887766' }))).toThrow(
      /refusing to merge/i,
    );
    expect(() => m.upsert(link('udp-unverified', key, true, { kind: 'udp', controllerIdentity: 'unknown' }))).toThrow(
      /refusing to merge/i,
    );
  });

  it('preserves claimCommand deduplication and releaseCommand retry behavior', () => {
    const m = new RedundantLinkManager();
    expect(m.claimCommand(key, 'rtl-1', 1000, 5000)).toBe(true);
    expect(m.claimCommand(key, 'rtl-1', 2000, 5000)).toBe(false);
    expect(m.claimCommand(key, 'rtl-2', 2000, 5000)).toBe(true);

    m.releaseCommand(key, 'rtl-1');
    expect(m.claimCommand(key, 'rtl-1', 2500, 5000)).toBe(true);
  });
});
