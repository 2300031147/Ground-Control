import { describe, expect, it } from 'vitest';
import {
  UsbIdentityTransitionService,
  compatibilityDashboardRows,
  compatibilityDashboardSummary,
  boardValidationStatus,
  filterReleaseHistory,
  isDowngradeFromReviewed,
  downgradeWarning,
  DroneCanNodeRegistry,
  validateSikEndpoints,
  parseSikAtDump,
  formatSikAtCommands,
  gateSikSave,
  ParameterMetadataRetriever,
  UdpRtcmForwarder,
  RTCM_LOOP_TOKEN,
  UdpNmeaReceiver,
  selectPositionFix,
  RemoteIdService,
  validateRemoteIdConfig,
  MavlinkForwarder,
  RedundantLinkManager,
} from '../../src/services/index.js';
import { validateRtcm } from '../../src/services/rtk/receiver.js';
import { hardwareCompatibilityDb } from '../../src/services/firmware-flash/hardware-db.js';

function rtcmFrame(messageType: number, payloadLen = 4): Buffer {
  const body = Buffer.alloc(3 + 2 + payloadLen);
  body[0] = 0xd3;
  const len = payloadLen + 2;
  body[1] = (len >> 8) & 0xff;
  body[2] = len & 0xff;
  body[3] = (messageType >> 4) & 0xff;
  body[4] = ((messageType & 0xf) << 4) | 0;
  let crc = 0;
  for (const b of body.subarray(0, -3 < 0 ? body.length : body.length)) {
    crc ^= b << 16;
    for (let bit = 0; bit < 8; bit++) crc = (crc << 1) ^ (crc & 0x800000 ? 0x1864cfb : 0);
  }
  const crcBytes = Buffer.from([(crc >> 16) & 0xff, (crc >> 8) & 0xff, crc & 0xff]);
  const full = Buffer.concat([body.subarray(0, body.length), crcBytes]);
  // body already sized payload+header; rebuild cleanly:
  const data = Buffer.alloc(3 + 2 + payloadLen + 3);
  data.set(body.subarray(0, 3 + 2 + payloadLen));
  data.set(crcBytes, data.length - 3);
  expect(validateRtcm(data)).toBe(messageType);
  return data;
}

describe('Task 024 USB identity transitions', () => {
  it('qualifies same serial, verified replacement, and blocks ambiguity', () => {
    const svc = new UsbIdentityTransitionService();
    const app = { serialNumber: 'ABC123', mode: 'application' as const, boardId: 9, observedAtMs: 1 };
    svc.beginSession('s1', app);
    expect(svc.qualify('s1', { ...app, observedAtMs: 2 }, [app]).outcome).toBe('same-device');
    const replacement = { serialNumber: 'XYZ999', mode: 'restarted-application' as const, boardId: 9, observedAtMs: 3 };
    expect(svc.qualify('s1', replacement, [replacement, app], { operatorConfirmedReplacement: true }).reason).toBe('ambiguous-candidates');
    expect(svc.qualify('s1', replacement, [replacement], { operatorConfirmedReplacement: true }).reason).toBe('verified-alias');
    expect(svc.aliasesFor('s1')).toContain('XYZ999');
    const stranger = { serialNumber: 'NOPE1', mode: 'application' as const, boardId: 42, observedAtMs: 4 };
    expect(svc.qualify('s1', stranger, [stranger], { operatorConfirmedReplacement: true }).reason).toBe('different-board');
    const noEvidence = { serialNumber: 'NOPE2', mode: 'application' as const, observedAtMs: 5 };
    expect(svc.qualify('s1', noEvidence, [noEvidence], { operatorConfirmedReplacement: true }).reason).toBe('no-board-evidence');
  });
});

describe('Tasks 025/026 compatibility dashboard', () => {
  it('derives rows from the DB without inventing physical validation', () => {
    const rows = compatibilityDashboardRows();
    expect(rows.length).toBe(hardwareCompatibilityDb.boards.length);
    expect(rows.every((r) => r.validationStatus !== 'physically-validated')).toBe(true);
    expect(rows.some((r) => r.recoveryStatus === 'blocked' && r.validationStatus === 'blocked')).toBe(true);
    const summary = compatibilityDashboardSummary();
    expect(summary.totalBoards).toBe(rows.length);
    expect(boardValidationStatus(hardwareCompatibilityDb.boards[0]!)).toBe('software-reviewed');
  });
});

describe('Task 020 historical catalog helpers', () => {
  it('filters channels and flags downgrades from the reviewed release', () => {
    const releases = [
      { stack: 'ardupilot', version: '4.7.3', channel: 'Stable' },
      { stack: 'ardupilot', version: '4.6.3', channel: 'Previous' },
      { stack: 'ardupilot', version: '4.8.0-beta1', channel: 'Beta' },
    ];
    expect(filterReleaseHistory(releases, { channel: 'Previous' })).toHaveLength(1);
    expect(isDowngradeFromReviewed('ardupilot', '4.6.3')).toBe(true);
    expect(isDowngradeFromReviewed('ardupilot', '4.7.3')).toBe(false);
    expect(downgradeWarning('ardupilot', '4.6.3', 'Previous')).toContain('Downgrading');
    expect(downgradeWarning('ardupilot', '4.7.3', 'Stable')).toBeNull();
  });
});

describe('Task 039 DroneCAN nodes', () => {
  it('preserves independent identity and gates updates', () => {
    const reg = new DroneCanNodeRegistry();
    reg.observe({ nodeId: 42, uid: 'aa01', name: 'GPS', boardId: 1, version: '1.2', commit: null }, 1000);
    reg.markCompatibleVersions(42, ['1.3']);
    expect(reg.gateUpdate({ nodeId: 42, uid: 'aa01', imageVersion: '1.3', operatorConfirmed: true }).outcome).toBe('allowed');
    expect(reg.gateUpdate({ nodeId: 42, uid: 'aa01', imageVersion: '1.3', operatorConfirmed: false }).reason).toBe('not-confirmed');
    expect(reg.gateUpdate({ nodeId: 42, uid: 'bb02', imageVersion: '1.3', operatorConfirmed: true }).reason).toBe('identity-changed');
    reg.observe({ nodeId: 42, uid: 'bb02', name: 'GPS', boardId: 1, version: '1.2', commit: null }, 2000);
    expect(reg.get(42)!.uid).toBe('bb02');
    expect(reg.get(42)!.compatibleVersions).toEqual([]);
    expect(reg.getTransportStatus().liveParameterEditing).toBe('unavailable');
    expect(reg.removeStale(20_000)).toBe(1);
    expect(reg.list(20_000)).toHaveLength(0);
  });
});

describe('Task 040 SiK endpoints', () => {
  const base = { netId: 25, airRateBps: 57600, dutyCyclePct: 50, mavlink: true, serialBaud: 57600, serialFlowControl: 'none' as const, eccEnabled: true, manchester: false };
  it('accepts matching endpoints and blocks mismatched or unconfirmed saves', () => {
    expect(validateSikEndpoints(base, { ...base }).outcome).toBe('compatible');
    expect(validateSikEndpoints(base, { ...base, netId: 26 }).outcome).toBe('incompatible');
    expect(gateSikSave({ local: base, remote: base, operatorConfirmed: false }).outcome).toBe('blocked');
    expect(gateSikSave({ local: base, remote: base, operatorConfirmed: true }).outcome).toBe('allowed');
    const parsed = parseSikAtDump('S3:NETID=25\nS2:AIR_SPEED=64\nS11:DUTY_CYCLE=100\nS6:MAVLINK=1\nS1:SERIAL_SPEED=57\nS13:RTSCTS=0\nS5:ECC=1\nS12:MANCHESTER=0');
    expect(parsed).toMatchObject({ netId: 25, airRateBps: 64000, dutyCyclePct: 100, mavlink: true, serialBaud: 57600, serialFlowControl: 'none', eccEnabled: true, manchester: false });
    const cmds = formatSikAtCommands(base, { ...base, netId: 30 });
    expect(cmds).toEqual(['ATS3=30', 'AT&W', 'ATZ']);
  });
});

describe('Task 046 metadata retrieval', () => {
  it('matches exact family/vehicle/version and rejects mismatches', async () => {
    const retriever = new ParameterMetadataRetriever(async () => ({
      id: 'cat-473-copter',
      family: 'ardupilot',
      vehicle: 'Copter',
      version: '4.7.3',
      source: 'bundled',
      loadedAtMs: 1,
      parameterCount: 1200,
    }));
    const detected = { family: 'ardupilot' as const, vehicle: 'Copter', version: 'v4.7.3' };
    const first = await retriever.retrieve(detected);
    expect(first.outcome).toBe('matched');
    const second = await retriever.retrieve(detected);
    expect(second.outcome === 'matched' && second.cacheHit).toBe(true);
    const wrong = await retriever.retrieve({ family: 'ardupilot', vehicle: 'Copter', version: '4.6.3' });
    // loader returns the 4.7.3 catalog for any query; version check must reject it
    expect(wrong.outcome).toBe('mismatch');
    expect(retriever.cacheDigest()).toMatch(/^[a-f0-9]{64}$/);
  });
});

describe('Tasks 080/081 UDP RTCM', () => {
  it('validates, filters, counts and drops loop tokens', async () => {
    const injected: number[] = [];
    const fwd = new UdpRtcmForwarder({
      injectRtcm: async (frame) => {
        injected.push(frame.length);
        return 1;
      },
    });
    // start() binds a socket; instead drive handle() via config-less path is not allowed,
    // so bind an ephemeral port through start with a stub vehicle key.
    await fwd.start({ port: 0, vehicleKey: 'sys:1:1' as never, allowedMessageTypes: [1077] });
    try {
      expect(await fwd.handle(rtcmFrame(1077))).toBe(true);
      expect(await fwd.handle(rtcmFrame(1005))).toBe(false);
      expect(await fwd.handle(Buffer.from([0x00, 0x01, 0x02]))).toBe(false);
      expect(await fwd.handle(Buffer.concat([rtcmFrame(1077), RTCM_LOOP_TOKEN]))).toBe(false);
      const stats = fwd.stats();
      expect(stats.accepted).toBe(1);
      expect(stats.rejectedFiltered).toBe(1);
      expect(stats.rejectedInvalid).toBe(1);
      expect(stats.droppedLoop).toBe(1);
      expect(fwd.filterWarnings().length).toBeGreaterThan(0);
      fwd.resetFilter();
      expect(fwd.filterWarnings()).toEqual([]);
    } finally {
      fwd.stop();
    }
  });
});

describe('Task 082 UDP NMEA', () => {
  function gga(lat = '4717.1234', lon = '00833.5678'): string {
    const body = `GPGGA,123519,${lat},N,${lon},E,1,08,0.9,545.4,M,46.9,M,,`;
    let cs = 0;
    for (const ch of body) cs ^= ch.charCodeAt(0);
    return `$${body}*${cs.toString(16).toUpperCase().padStart(2, '0')}`;
  }
  it('validates checksums, freshness and explicit source selection', () => {
    const rx = new UdpNmeaReceiver({ freshnessMs: 5000 });
    const fix = rx.handle(gga(), 10_000);
    expect(fix?.quality).toBe(1);
    expect(rx.handle('$GPGGA,broken*00', 10_100)).toBeNull();
    expect(rx.handle('NOT_NMEA_AT_ALL', 10_150)).toBeNull();
    const st = rx.stats();
    expect(st.valid).toBe(1);
    expect(st.invalidChecksum).toBe(1);
    expect(st.invalidSentence).toBe(1);
    const badCs = gga().replace(/\*[0-9A-F]{2}$/, '*00');
    expect(rx.handle(badCs, 10_160)).toBeNull();
    expect(rx.stats().invalidChecksum).toBe(2);
    expect(rx.currentFix(10_100)?.stale).toBe(false);
    expect(rx.currentFix(20_000)?.stale).toBe(true);
    const selected = selectPositionFix('udp', { serial: null, udp: fix }, 10_500);
    expect(selected.fix?.source).toBe('udp');
    expect(selectPositionFix('serial', { serial: null, udp: fix }, 10_500).problem).toContain('no fix');
    expect(selectPositionFix('udp', { serial: null, udp: fix }, 99_000).problem).toContain('stale');
  });
});

describe('Tasks 083-086/108 Remote ID service', () => {
  const config = {
    region: 'us',
    operatorLocationSource: 'gnss',
    operatorId: 'OP123',
    uasId: 'UA456',
    targetComponent: 236,
  };
  it('requires consent + fresh matching-source position and never claims broadcast', async () => {
    const svc = new RemoteIdService();
    expect(() => svc.start({ vehicleKey: 'v' as never, sessionKey: 's1', config, operatorConsent: false })).toThrow(/consent/);
    svc.start({ vehicleKey: 'v' as never, sessionKey: 's1', config, operatorConsent: true });
    svc.updatePosition(
      { latitude: 47.3, longitude: 8.5, altitudeGeoM: 500, fixMs: 10_000, source: 'gnss' },
      10_500,
    );
    let sent = 0;
    const result = await svc.transmit(async () => {
      sent++;
    }, 10_800);
    expect(result).toEqual({ transmitted: true, broadcastVerified: false });
    expect(sent).toBe(1);
    expect(() =>
      svc.updatePosition({ latitude: 47.3, longitude: 8.5, altitudeGeoM: 500, fixMs: 10_900, source: 'fixed' }, 11_000),
    ).toThrow(/does not match/);
    expect(svc.invalidateForSession('v' as never, 's2')).toBe(true);
    expect(svc.diagnostics().state).toBe('stopped');
  });
  it('validates fixed-source configuration', () => {
    expect(() =>
      validateRemoteIdConfig({ ...config, operatorLocationSource: 'fixed' }),
    ).toThrow(/Fixed operator/);
  });
});

describe('Task 088 MAVLink forwarding', () => {
  it('forwards only to authorized destinations, filters, blocks ingress and loops', async () => {
    const fwd = new MavlinkForwarder();
    expect(() =>
      fwd.addDestination({ id: 'd1', host: '127.0.0.1', port: 14550, authorized: false, messageFilter: [] }),
    ).toThrow(/authorization/);
    fwd.addDestination({ id: 'd1', host: '127.0.0.1', port: 14550, authorized: true, messageFilter: ['HEARTBEAT'] });
    fwd.addDestination({ id: 'd2', host: '127.0.0.1', port: 14551, authorized: true, messageFilter: [] });
    const sentTo: string[] = [];
    const sink = async (dest: { id: string }) => {
      sentTo.push(dest.id);
    };
    expect(await fwd.forward(new Uint8Array([1, 2]), 'HEARTBEAT', sink)).toEqual(['d1', 'd2']);
    expect(await fwd.forward(new Uint8Array([1, 2]), 'ATTITUDE', sink)).toEqual(['d2']);
    expect(fwd.handleIngress(new Uint8Array([9]))).toBe(false);
    expect(fwd.stats().droppedIngress).toBe(1);
    expect(await fwd.forward(Buffer.from([65, 66]), 'HEARTBEAT', sink)).toEqual(['d1', 'd2']);
  });
  it('prevents self/ingress loops, suppresses duplicate frames, and reports throughput', async () => {
    const fwd = new MavlinkForwarder({ dedupWindowMs: 500, rateWindowMs: 1000 });
    fwd.setSelfEndpoints([{ host: '127.0.0.1', port: 14550 }]);
    expect(() =>
      fwd.addDestination({ id: 'self', host: '127.0.0.1', port: 14550, authorized: true, messageFilter: [] }),
    ).toThrow(/loop prevention/);
    fwd.addDestination({ id: 'd1', host: '127.0.0.1', port: 14560, authorized: true, messageFilter: [] });
    fwd.addDestination({ id: 'd2', host: '127.0.0.1', port: 14561, authorized: true, messageFilter: [] });
    const sink = async () => {};
    // Frame originating from d1 is not echoed back to d1.
    expect(await fwd.forward(new Uint8Array([10, 20]), 'HEARTBEAT', sink, { fromHost: '127.0.0.1', fromPort: 14560, nowMs: 1000 })).toEqual(['d2']);
    // Identical message+frame within dedup window is suppressed.
    expect(await fwd.forward(new Uint8Array([10, 20]), 'HEARTBEAT', sink, { nowMs: 1100 })).toEqual([]);
    // After dedup window, forwarding resumes.
    expect(await fwd.forward(new Uint8Array([10, 20]), 'HEARTBEAT', sink, { nowMs: 1600 })).toEqual(['d1', 'd2']);
    const stats = fwd.stats(1600);
    expect(stats.forwarded).toBe(3);
    expect(stats.droppedDuplicate).toBe(1);
    expect(stats.droppedLoop).toBe(2);
    expect(stats.bytesForwarded).toBeGreaterThan(0);
    expect(stats.framesPerSecond).toBeGreaterThan(0);
    expect(stats.bytesPerSecond).toBeGreaterThan(0);
  });
});

describe('Task 089 redundant links', () => {
  it('selects preferred link, fails over on disconnect, dedupes commands', () => {
    const mgr = new RedundantLinkManager();
    const base = { vehicleKey: 'v' as never, controllerIdentity: 'UID-1' };
    mgr.upsert({ ...base, linkId: 'usb', kind: 'serial', connected: true, lastSeenMs: 1000, latencyMs: 5, packetLossPct: 0, preference: 0 });
    mgr.upsert({ ...base, linkId: 'radio', kind: 'radio', connected: true, lastSeenMs: 1000, latencyMs: 120, packetLossPct: 2, preference: 2 });
    expect(mgr.evaluateFailover('v' as never, 1100).activeLinkId).toBe('usb');
    expect(mgr.claimCommand('v' as never, 'cmd-1', 1200)).toBe(true);
    expect(mgr.claimCommand('v' as never, 'cmd-1', 1300)).toBe(false);
    mgr.markDisconnected('usb');
    const decision = mgr.evaluateFailover('v' as never, 1400);
    expect(decision.outcome).toBe('failover');
    expect(decision.activeLinkId).toBe('radio');
    expect(() =>
      mgr.upsert({ ...base, controllerIdentity: 'UID-2', linkId: 'usb', kind: 'serial', connected: true, lastSeenMs: 1500, latencyMs: 5, packetLossPct: 0, preference: 0 }),
    ).toThrow(/identity/);
  });
});

import { mediaDependencyReport, probeMediaTool } from '../../src/services/camera/dependency-check.js';

describe('Task 096 media dependency diagnostics', () => {
  it('reports found/missing tools honestly through PATH resolution', async () => {
    const found = await probeMediaTool('ffmpeg', async () => 'ffmpeg version 6.1.1 Copyright (c)\n');
    expect(found).toEqual({ tool: 'ffmpeg', found: true, version: '6.1.1', error: null });
    const missing = await probeMediaTool('ffprobe', async () => {
      const e = new Error('spawn ffprobe ENOENT') as NodeJS.ErrnoException;
      e.code = 'ENOENT';
      throw e;
    });
    expect(missing.found).toBe(false);
    expect(missing.error).toContain('not found on PATH');
    const report = await mediaDependencyReport(async (tool) => {
      if (tool === 'ffprobe') {
        const e = new Error('spawn ffprobe ENOENT') as NodeJS.ErrnoException;
        e.code = 'ENOENT';
        throw e;
      }
      return 'ffmpeg version 6.1.1\n';
    });
    expect(report.videoCapable).toBe(false);
    expect(report.capabilities).toEqual({ preview: true, snapshot: true, recording: true, probe: false });
    expect(report.guidance.join(' ')).toContain('ffprobe is missing');
    const emptyOut = await probeMediaTool('ffmpeg', async () => '   \n');
    expect(emptyOut.found).toBe(false);
    expect(emptyOut.error).toContain('empty version output');
    const denied = await probeMediaTool('ffmpeg', async () => {
      const e = new Error('permission denied') as NodeJS.ErrnoException;
      e.code = 'EACCES';
      throw e;
    });
    expect(denied.found).toBe(false);
    expect(denied.error).toContain('not executable');
  });
});
