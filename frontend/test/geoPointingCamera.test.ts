import test from 'node:test';
import assert from 'node:assert/strict';
import { computeGeoPointing, validateGeoTarget } from '../src/planning/geoPointing.ts';
import {
  parseCameraDefinition, parseCameraInfoSnapshot, parseCameraDefinitionXml,
  capabilitiesFromDefinition, buildControlDescriptors, CAMERA_CAP_FLAGS,
  type CameraDefinition,
} from '../src/planning/cameraDefinition.ts';

const aircraft = { latDeg: 47.4, lonDeg: 8.5, altM: 110 }; // 60 m above target ground datum 50

test('point due north at same altitude: bearing 0, pitch 0', () => {
  const r = computeGeoPointing({ aircraft, target: { latDeg: 47.41, lonDeg: 8.5, altM: 110 }, payloadKnown: true });
  assert.equal(r.supported, true);
  assert.ok(Math.abs(r.bearingDeg!) < 0.5);
  assert.ok(Math.abs(r.pitchDeg!) < 0.01);
  assert.ok(Math.abs(r.distanceM! - 1111.95) < 2);
});

test('target below: pitch negative; east target bearing ~90', () => {
  const below = computeGeoPointing({ aircraft, target: { latDeg: 47.4, lonDeg: 8.51, altM: 50 }, payloadKnown: true });
  assert.ok(Math.abs(below.bearingDeg! - 90) < 0.5);
  assert.ok(below.pitchDeg! < 0 && below.pitchDeg! > -10);
  const expected = (Math.atan2(-60, 752) * 180) / Math.PI;
  assert.ok(Math.abs(below.pitchDeg! - expected) < 1);
});

test('yaw offset rotates the gimbal yaw', () => {
  const r = computeGeoPointing({
    aircraft, target: { latDeg: 47.41, lonDeg: 8.5, altM: 110 }, payloadKnown: true, gimbalYawOffsetDeg: 45,
  });
  assert.ok(Math.abs(r.yawDeg! - 45) < 0.5);
});

test('unknown payload and invalid points are unsupported with reasons, no geometry', () => {
  const unknown = computeGeoPointing({ aircraft, target: { latDeg: 47.41, lonDeg: 8.5, altM: 50 }, payloadKnown: false });
  assert.equal(unknown.supported, false);
  assert.equal(unknown.bearingDeg, null);
  assert.equal(unknown.pitchDeg, null);
  assert.ok(unknown.reasons.some((s) => s.includes('unknown')));

  const bad = computeGeoPointing({ aircraft, target: { latDeg: 999, lonDeg: 8.5, altM: 50 }, payloadKnown: true });
  assert.equal(bad.supported, false);
  assert.ok(validateGeoTarget({ latDeg: 999, lonDeg: 8.5, altM: 50 }).length);
  assert.deepEqual(validateGeoTarget({ latDeg: 47.4, lonDeg: 8.5, altM: 50 }), []);
});

test('target directly below: pitch -90, yaw undefined but supported', () => {
  const r = computeGeoPointing({ aircraft, target: { ...aircraft, altM: 50 }, payloadKnown: true });
  assert.equal(r.supported, true);
  assert.equal(r.pitchDeg, -90);
  assert.equal(r.yawDeg, null);
});

// --- camera definition ---

const def: CameraDefinition = {
  vendorName: 'Acme', modelName: 'Cam1', firmwareVersion: '1.2', focalLengthMm: 8,
  horizontalFovDeg: 60, verticalFovDeg: 45, lensId: 0,
  flags: CAMERA_CAP_FLAGS.CAPTURE_IMAGE | CAMERA_CAP_FLAGS.CAPTURE_VIDEO | CAMERA_CAP_FLAGS.HAS_BASIC_ZOOM,
  resolutionH: 4000, resolutionV: 3000,
};

test('parses a well-formed CAMERA_INFORMATION-shaped object', () => {
  const r = parseCameraDefinition({ ...def, timeBootMs: 123, extraIgnored: true });
  assert.deepEqual(r.errors, []);
  assert.equal(r.definition?.modelName, 'Cam1');
  assert.equal(r.definition?.resolutionH, 4000);
});

test('malformed definitions are rejected with reasons', () => {
  assert.equal(parseCameraDefinition(null).definition, null);
  assert.equal(parseCameraDefinition([1, 2]).definition, null);
  assert.ok(parseCameraDefinition({ ...def, focalLengthMm: -1 }).errors.some((e) => e.includes('focalLengthMm')));
  assert.ok(parseCameraDefinition({ ...def, horizontalFovDeg: 400 }).errors.some((e) => e.includes('horizontalFovDeg')));
  assert.ok(parseCameraDefinition({ ...def, flags: 1.5 }).errors.some((e) => e.includes('flags')));
  assert.ok(parseCameraDefinition({ ...def, resolutionH: -5 }).errors.some((e) => e.includes('resolutionH')));
  const missing = { ...def } as Record<string, unknown>;
  delete missing.vendorName; delete missing.modelName;
  assert.ok(parseCameraDefinition(missing).errors.length);
});

test('capabilities and descriptors follow only advertised flags', () => {
  const caps = capabilitiesFromDefinition(def);
  assert.deepEqual(caps.captureModes, ['image', 'video']);
  assert.equal(caps.hasBasicZoom, true);
  assert.equal(caps.hasBasicFocus, false);
  const kinds = buildControlDescriptors(def).map((d) => d.kind);
  assert.ok(kinds.includes('set-zoom'));
  assert.ok(kinds.includes('start-image-capture'));
  assert.ok(kinds.includes('start-video-capture'));
  assert.ok(!kinds.includes('set-focus'));

  const bare: CameraDefinition = { ...def, flags: 0 };
  assert.deepEqual(buildControlDescriptors(bare), []);
  const survey = capabilitiesFromDefinition({ ...def, flags: CAMERA_CAP_FLAGS.HAS_IMAGE_SURVEY_MODE });
  assert.deepEqual(survey.captureModes, ['image-survey']);
});

test('parseCameraInfoSnapshot adapts GCS-Engine CAMERA_INFORMATION payloads (task 062)', () => {
  const res = parseCameraInfoSnapshot({
    vendorName: 'MockCam',
    modelName: 'X1',
    firmwareVersion: 10203,
    focalLengthMm: 12,
    resolutionH: 3840,
    resolutionV: 2160,
    flags: CAMERA_CAP_FLAGS.CAPTURE_IMAGE | CAMERA_CAP_FLAGS.HAS_BASIC_ZOOM,
  });
  assert.deepEqual(res.errors, []);
  assert.equal(res.definition?.firmwareVersion, '10203');
  assert.equal(res.definition?.resolutionH, 3840);
  const kinds = buildControlDescriptors(res.definition!).map((d) => d.kind);
  assert.ok(kinds.includes('set-zoom'));
  assert.ok(kinds.includes('start-image-capture'));
  assert.ok(!kinds.includes('start-video-capture'));
  assert.equal(parseCameraInfoSnapshot({ vendorName: '', modelName: '', flags: -1 }).definition, null);
});

test('parseCameraDefinitionXml parses MAVLink camera XML parameters and options (task 062)', () => {
  const xml = `
    <mavlinkcamera>
      <definition vendor="Acme" model="Z9" version="2" />
      <parameters>
        <parameter name="CAM_WBMODE" type="uint8" default="1">
          <description>White balance &amp; tint</description>
          <options>
            <option name="Auto" value="0" />
            <option name="Daylight" value="1" />
          </options>
        </parameter>
        <parameter name="CAM_EV" type="float" default="0" min="-2" max="2" step="0.5">
          <description>Exposure bias</description>
        </parameter>
      </parameters>
    </mavlinkcamera>
  `;
  const parsed = parseCameraDefinitionXml(xml);
  assert.deepEqual(parsed.errors, []);
  assert.equal(parsed.definition?.vendor, 'Acme');
  assert.equal(parsed.definition?.model, 'Z9');
  assert.equal(parsed.definition?.parameters.length, 2);
  assert.equal(parsed.definition?.parameters[0]?.description, 'White balance & tint');
  assert.equal(parsed.definition?.parameters[0]?.options.length, 2);
  assert.equal(parsed.definition?.parameters[1]?.min, -2);
  assert.equal(parsed.definition?.parameters[1]?.max, 2);

  assert.equal(parseCameraDefinitionXml('<other/>').definition, null);
  assert.equal(parseCameraDefinitionXml('').definition, null);
});
