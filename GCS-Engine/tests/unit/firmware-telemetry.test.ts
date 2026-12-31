import { describe, expect, it } from 'vitest';
import { selectFirmwareAdapter } from '../../src/firmware/index.js';
import { makeVehicleKey } from '../../src/models/index.js';
import { parseDataFlashSummary, parseULogSummary } from '../../src/services/index.js';
import { VehicleStateContainer } from '../../src/vehicle/index.js';
import { applyTelemetryPacket } from '../../src/services/telemetry/normalizer.js';
import { DialectRegistry, MavlinkEncoder, MavlinkStreamParser } from '../../src/protocol/index.js';

describe('Firmware Adapters, Telemetry Semantics & Log Format Readers', () => {
  it('decodes and encodes ArduPilot, PX4, and Generic flight modes accurately', () => {
    const ap = selectFirmwareAdapter(3);
    expect(ap.decodeMode(2, 81, 5).name).toBe('LOITER');
    expect(ap.encodeSetModeParams(2, 'RTL')).toEqual({ baseMode: 1, customMode: 6, customSubmode: 0 });
    expect(ap.decodeMode(1, 81, 19).name).toBe('QLOITER');

    const px4 = selectFirmwareAdapter(12);
    const autoMission = (4 << 16) | (4 << 24);
    expect(px4.decodeMode(2, 81, autoMission).name).toBe('AUTO.MISSION');
    expect(px4.encodeSetModeParams(2, 'AUTO.RTL')).toEqual({ baseMode: 1, customMode: 4, customSubmode: 5 });

    const gen = selectFirmwareAdapter(0);
    expect(gen.getCalibrationStrategy('compass').supported).toBe(false);
  });

  it('distinguishes missing vs zero vs stale telemetry measurements', () => {
    const key = makeVehicleKey('udp-1', 1, 1);
    const state = new VehicleStateContainer(key, 1, 50);

    // Initially missing, never zero
    const initial = state.snapshot(1000);
    expect(initial.flight.attitude.validity).toBe('missing');
    expect(initial.flight.attitude.freshness).toBe('missing');
    expect(initial.flight.attitude.value).toBeNull();

    // Feed GPS_RAW_INT with UINT16_MAX sentinel for eph/vel/cog -> must be null, not 0
    const dialects = new DialectRegistry();
    const enc = new MavlinkEncoder(dialects);
    const parser = new MavlinkStreamParser(dialects);
    const frame = enc.encode(
      'GPS_RAW_INT',
      {
        time_usec: 1000,
        fix_type: 1,
        lat: 0,
        lon: 0,
        alt: 0,
        eph: 65535,
        epv: 65535,
        vel: 65535,
        cog: 65535,
        satellites_visible: 255,
      },
      { sysId: 1, compId: 1 },
    );
    const pkt = parser.feed('udp-1', frame, 1000).packets[0]!;
    const sessionStub = { state } as never;
    applyTelemetryPacket(sessionStub, pkt);

    const freshSnap = state.snapshot(1010);
    expect(freshSnap.gps[0]?.freshness).toBe('current');
    expect(freshSnap.gps[0]?.value?.hdop).toBeNull();
    expect(freshSnap.gps[0]?.value?.satellitesVisible).toBeNull();

    // After staleThresholdMs (50ms), freshness becomes stale
    const staleSnap = state.snapshot(1100);
    expect(staleSnap.gps[0]?.freshness).toBe('stale');

    // Mount orientation & camera information normalization
    const mountFrame = enc.encode(
      'MOUNT_ORIENTATION',
      { time_boot_ms: 1200, roll: 0.5, pitch: -15.0, yaw: 45.0, yaw_absolute: 135.0 },
      { sysId: 1, compId: 1 },
    );
    const camFrame = enc.encode(
      'CAMERA_INFORMATION',
      {
        time_boot_ms: 1200,
        vendor_name: Array.from(new TextEncoder().encode('MockCam')),
        model_name: Array.from(new TextEncoder().encode('Pro4K')),
        firmware_version: 102,
        focal_length: 24,
        resolution_h: 3840,
        resolution_v: 2160,
        flags: 1,
        cam_definition_uri: 'http://example.local/cam.xml',
      },
      { sysId: 1, compId: 1 },
    );
    applyTelemetryPacket(sessionStub, parser.feed('udp-1', mountFrame, 1200).packets[0]!);
    applyTelemetryPacket(sessionStub, parser.feed('udp-1', camFrame, 1200).packets[0]!);
    const camSnap = state.snapshot(1210);
    expect(camSnap.mountOrientation.value?.pitchDeg).toBeCloseTo(-15, 3);
    expect(camSnap.cameraInformation.value?.vendorName).toBe('MockCam');
    expect(camSnap.cameraInformation.value?.resolutionH).toBe(3840);
    expect(camSnap.cameraInformationByComp?.[1]?.value?.vendorName).toBe('MockCam');
    const cam2Frame = enc.encode(
      'CAMERA_INFORMATION',
      {
        time_boot_ms: 1220,
        vendor_name: Array.from(new TextEncoder().encode('CamTwo')),
        model_name: Array.from(new TextEncoder().encode('Thermal')),
        firmware_version: 201,
        focal_length: 12,
        resolution_h: 640,
        resolution_v: 512,
        flags: 1,
        cam_definition_uri: '',
      },
      { sysId: 1, compId: 101 },
    );
    applyTelemetryPacket(sessionStub, parser.feed('udp-1', cam2Frame, 1220).packets[0]!);
    const twoCamSnap = state.snapshot(1230);
    expect(twoCamSnap.cameraInformationByComp?.[1]?.value?.vendorName).toBe('MockCam');
    expect(twoCamSnap.cameraInformationByComp?.[101]?.value?.vendorName).toBe('CamTwo');
    expect(twoCamSnap.cameraInformationByComp?.[101]?.value?.resolutionH).toBe(640);
  });

  it('parses ArduPilot DataFlash FMT headers and PX4 ULog headers cleanly', () => {
    // Construct minimal DataFlash FMT packet (89 bytes)
    const df = new Uint8Array(89);
    df[0] = 0xa3;
    df[1] = 0x95;
    df[2] = 0x80;
    df[3] = 128; // typeId
    df[4] = 89; // length
    df.set(new TextEncoder().encode('FMT'), 5);
    df.set(new TextEncoder().encode('BBnNZ'), 9);
    df.set(new TextEncoder().encode('Type,Length,Name,Format,Columns'), 25);

    const dfSummary = parseDataFlashSummary(df);
    expect(dfSummary.formatCount).toBe(1);
    expect(dfSummary.formats[0]?.name).toBe('FMT');
    expect(dfSummary.formats[0]?.columns).toEqual(['Type', 'Length', 'Name', 'Format', 'Columns']);

    // Construct minimal ULog file with magic + version + timestamp + 1 'I' info message
    const infoKey = new TextEncoder().encode('char[4] sys');
    const infoVal = new TextEncoder().encode('PX4\0');
    const msgSize = 1 + infoKey.length + infoVal.length;
    const ulog = new Uint8Array(16 + 3 + msgSize);
    ulog.set([0x55, 0x4c, 0x6f, 0x67, 0x01, 0x12, 0x35, 1], 0);
    new DataView(ulog.buffer).setBigUint64(8, 123456n, true);
    new DataView(ulog.buffer).setUint16(16, msgSize, true);
    ulog[18] = 0x49; // 'I'
    ulog[19] = infoKey.length;
    ulog.set(infoKey, 20);
    ulog.set(infoVal, 20 + infoKey.length);

    const uSummary = parseULogSummary(ulog);
    expect(uSummary).not.toBeNull();
    expect(uSummary?.version).toBe(1);
    expect(uSummary?.infoKeys.sys).toBe('PX4');
  });
});

it('keeps reported AutoTune progress separate from unrelated ACKs and missing percentages', () => {
  const state = new VehicleStateContainer(makeVehicleKey('udp-1', 1, 1), 1, 50);
  const dialect = new DialectRegistry(),
    enc = new MavlinkEncoder(dialect),
    parser = new MavlinkStreamParser(dialect);
  function feed(command: number, result: number, progress: number, t: number) {
    const frame = enc.encode(
      'COMMAND_ACK',
      { command, result, progress },
      { sysId: 1, compId: 1, version: 2, seq: t },
    );
    applyTelemetryPacket({ state } as never, parser.feed('udp-1', frame, t).packets[0]!);
  }
  feed(212, 5, 44, 1);
  feed(241, 5, 30, 2);
  expect(state.snapshot(2).autoTuneAck?.progress).toBe(44);
  feed(212, 5, 255, 3);
  expect(state.snapshot(3).autoTuneAck?.progress).toBeNull();
  feed(212, 4, 0, 4);
  expect(state.snapshot(4).autoTuneAck).toEqual({ receivedAtMs: 4, result: 4, progress: null });
});
it('tracks ESC failure flags separately from signed speed and respects the reported count', () => {
  const state = new VehicleStateContainer(makeVehicleKey('udp-1', 1, 1), 1, 50);
  const dialect = new DialectRegistry(),
    enc = new MavlinkEncoder(dialect),
    parser = new MavlinkStreamParser(dialect);
  const send = (name: string, fields: Record<string, number | number[]>, seq: number) => {
    const frame = enc.encode(name, fields, { sysId: 1, compId: 1, version: 2, seq });
    applyTelemetryPacket({ state } as never, parser.feed('udp-1', frame, seq).packets[0]!);
  };
  send(
    'ESC_INFO',
    {
      index: 0,
      count: 2,
      failure_flags: [4, 0, 0, 0],
      temperature: [3120, 32767, 0, 0],
      error_count: [1, 0, 0, 0],
    },
    1,
  );
  send('ESC_STATUS', { index: 0, rpm: [-56, 320, 550, 0], current: [1, 2, 3, 0], voltage: [16, 16, 16, 0] }, 2);
  const s = state.snapshot(2);
  expect(s.escInfo?.[0]?.value).toMatchObject({ failureFlags: 4, temperatureC: 31.2, errors: 1 });
  expect(s.escInfo?.[1]?.value?.temperatureC).toBeNull();
  expect(s.escTelemetry[0]?.value?.rpm).toBe(-56);
  expect(s.escTelemetry[2]).toBeUndefined();
});
it('includes valid battery extension cells in pack voltage and excludes unused sentinels', () => {
  const state = new VehicleStateContainer(makeVehicleKey('udp-1', 1, 1), 1, 50);
  const dialect = new DialectRegistry(),
    enc = new MavlinkEncoder(dialect),
    parser = new MavlinkStreamParser(dialect);
  const frame = enc.encode(
    'BATTERY_STATUS',
    { id: 0, voltages: Array(10).fill(4000), voltages_ext: [4000, 4000, 65535, 0] },
    { sysId: 1, compId: 1, version: 2 },
  );
  applyTelemetryPacket({ state } as never, parser.feed('udp-1', frame, 5).packets[0]!);
  expect(state.snapshot(6).batteries[0]?.value?.voltageV).toBe(48);
});
