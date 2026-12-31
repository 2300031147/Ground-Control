import assert from 'node:assert/strict';
import test from 'node:test';
import { flightModeOptions, flightModeAvailabilityReason } from '../src/planning/flightModeOptions.ts';
import {
  assessResume,
  reconstructCameraState,
  saveMissionSnapshot,
  loadMissionSnapshot,
  type MissionRecoverySnapshot,
} from '../src/planning/missionRecovery.ts';
import { readKmlRoute, routeExport, routeExportLosses } from '../src/planning/routeFiles.ts';
import { makeTerrainContext, packProject, terrainNeedsRevalidation, validateTerrainContext } from '../src/planning/project.ts';


// Minimal DOMParser stub: routeFiles.readKml parses via DOMParser (browser
// API); node:test has none. This stub exposes only the calls readKml makes
// for a single-LineString document.
function installDomParserStub(text: string) {
  const coords = /<coordinates>([^<]*)<\/coordinates>/.exec(text)?.[1] ?? '';
  const altitudeMode = /<altitudeMode>([^<]*)<\/altitudeMode>/.exec(text)?.[1] ?? '';
  const lineString = {
    getElementsByTagNameNS: (_ns: string, tag: string) =>
      tag === 'altitudeMode' ? [{ textContent: altitudeMode }] : tag === 'coordinates' ? [{ textContent: coords }] : [],
  };
  (globalThis as Record<string, unknown>).DOMParser = class {
    parseFromString() {
      return {
        getElementsByTagNameNS: (_ns: string, tag: string) => (tag === 'LineString' ? [lineString] : []),
      };
    }
  };
}

test('056 flight mode options follow firmware family and aircraft type', () => {
  const copter = flightModeOptions({ firmwareFamily: 'ardupilot', mavType: 2 });
  assert.ok(copter.some((o) => o.name === 'GUIDED'));
  assert.ok(!copter.some((o) => o.name === 'QLOITER'));
  const plane = flightModeOptions({ firmwareFamily: 'ardupilot', mavType: 1 });
  assert.ok(plane.some((o) => o.name === 'QLOITER'));
  const px4 = flightModeOptions({ firmwareFamily: 'px4', mavType: 2 });
  assert.ok(px4.some((o) => o.name === 'AUTO.MISSION'));
  assert.ok(px4.some((o) => o.name === 'POSCTL'));
  assert.deepEqual(flightModeOptions({ firmwareFamily: 'unknown', mavType: 2 }), []);
  assert.ok(flightModeAvailabilityReason({ firmwareFamily: 'unknown', mavType: 2 }));
  const withCurrent = flightModeOptions({ firmwareFamily: 'ardupilot', mavType: 2, currentMode: 'CUSTOM9' });
  assert.equal(withCurrent[0]?.name, 'CUSTOM9');
});

const snapshot: MissionRecoverySnapshot = {
  vehicleKey: 'v1',
  sessionKey: 'v1:1000',
  missionId: 'm-1',
  missionItemsHash: 'h1',
  lastConfirmedSeq: 4,
  savedAtMs: 100,
  executedCommands: [22, 16, 203],
  cameraTriggering: 'interval',
  surveyActive: true,
};

test('054/055 resume assessment reconciles session, mission hash, MISSION_CURRENT and camera state', () => {
  const ok = assessResume(snapshot, { sessionKey: 'v1:1000', missionItemsHash: 'h1', currentSeq: 4, landedOrDisarmed: true });
  assert.equal(ok.outcome, 'offer-resume');
  if (ok.outcome === 'offer-resume') {
    assert.equal(ok.resumeSeq, 4);
    assert.equal(ok.cameraState, 'interval');
    assert.ok(ok.warnings.some((w) => w.includes('MISSION_CURRENT')));
    assert.ok(ok.warnings.some((w) => w.includes('Survey was active')));
  }
  assert.equal(assessResume(snapshot, { sessionKey: 'v1:2000', missionItemsHash: 'h1', currentSeq: 4, landedOrDisarmed: true }).outcome, 'blocked');
  const priorOk = assessResume(snapshot, {
    sessionKey: 'v1:2000',
    vehicleKey: 'v1',
    allowPriorSessionForVehicle: true,
    missionItemsHash: 'h1',
    currentSeq: 3,
    landedOrDisarmed: true,
  });
  assert.equal(priorOk.outcome, 'offer-resume');
  if (priorOk.outcome === 'offer-resume') assert.equal(priorOk.resumeSeq, 3);
  assert.equal(assessResume(snapshot, { sessionKey: 'v1:1000', missionItemsHash: 'h1', currentSeq: 9, landedOrDisarmed: true }).outcome, 'blocked');
  assert.equal(assessResume(snapshot, { sessionKey: 'v1:1000', missionItemsHash: 'other', currentSeq: 4, landedOrDisarmed: true }).outcome, 'blocked');
  assert.equal(assessResume(snapshot, { sessionKey: 'v1:1000', missionItemsHash: 'h1', currentSeq: 4, landedOrDisarmed: false }).outcome, 'blocked');
  assert.equal(reconstructCameraState([16, 21]).cameraTriggering, 'unknown');
  assert.equal(reconstructCameraState([203]).surveyActive, true);
  // Task 055: full-parameter reconstruction for 203, 206, 2000, 2001.
  assert.deepEqual(reconstructCameraState([{ command: 203, param3: 2 }]), { cameraTriggering: 'interval', surveyActive: true });
  assert.deepEqual(reconstructCameraState([{ command: 203, param3: 2 }, { command: 203, param3: 0 }]), { cameraTriggering: 'off', surveyActive: false });
  assert.deepEqual(reconstructCameraState([{ command: 206, param1: 20 }]), { cameraTriggering: 'distance', surveyActive: true });
  assert.deepEqual(reconstructCameraState([{ command: 206, param1: 20 }, { command: 206, param1: 0 }]), { cameraTriggering: 'off', surveyActive: false });
  assert.deepEqual(reconstructCameraState([{ command: 2000, param2: 2, param3: 0 }]), { cameraTriggering: 'interval', surveyActive: true });
  assert.deepEqual(reconstructCameraState([{ command: 2000, param2: 0, param3: 1 }]), { cameraTriggering: 'unknown', surveyActive: false });
  assert.deepEqual(reconstructCameraState([{ command: 2000, param2: 2, param3: 10 }, { command: 2001 }]), { cameraTriggering: 'off', surveyActive: false });
  assert.deepEqual(reconstructCameraState([206, 2001]), { cameraTriggering: 'off', surveyActive: false });
  assert.deepEqual(reconstructCameraState([{ command: 203 }]), { cameraTriggering: 'unknown', surveyActive: false });
});

test('054 snapshot storage round-trips by full session key only', () => {
  const store = new Map<string, string>();
  const storage = { setItem: (k: string, v: string) => void store.set(k, v), getItem: (k: string) => store.get(k) ?? null };
  saveMissionSnapshot(storage, snapshot);
  assert.equal(loadMissionSnapshot(storage, 'v1:1000')?.missionId, 'm-1');
  assert.equal(loadMissionSnapshot(storage, 'v1:2000'), null);
});

test('071 KML attributes round-trip and SHP losses are reported', () => {
  const kml = routeExport(
    [
      { seq: 0, command: 16, frame: 0, current: true, autocontinue: true, latDeg: 47.5, lonDeg: 8.5, altM: 500, param1: 0, param2: 0, param3: 0, param4: 0 } as never,
      { seq: 1, command: 16, frame: 0, current: false, autocontinue: true, latDeg: 47.6, lonDeg: 8.6, altM: 520, param1: 0, param2: 0, param3: 0, param4: 0 } as never,
    ],
    0,
    'kml',
    { name: 'North & West', attributes: { crop: 'wheat', note: 'A < B' }, losses: [] },
  ) as string;
  installDomParserStub(kml);
  const parsed = readKmlRoute(kml);
  assert.equal(parsed.coords.length, 2);
  assert.equal(parsed.meta.name, 'North & West');
  assert.equal(parsed.meta.attributes.crop, 'wheat');
  assert.equal(parsed.meta.attributes.note, 'A < B');
  const losses = routeExportLosses({ name: 'x'.repeat(40), attributes: { crop: 'wheat' }, losses: [] }, 'shp');
  assert.ok(losses.some((l) => l.includes('crop') && l.includes('not preserved')));
  assert.ok(losses.some((l) => l.includes('truncated')));
  assert.deepEqual(routeExportLosses({ attributes: {}, losses: [] }, 'kml'), []);
});

test('079 terrain project context fingerprints and revalidation', () => {
  const ctx = makeTerrainContext({
    config: { clearanceM: 30, homeM: 500 },
    datasetRefs: ['tile-a'],
    coverageSummary: 'full',
    obstacleSources: ['buildings-v1'],
    homeElevationMslM: 500,
  });
  assert.equal(validateTerrainContext(ctx)?.fingerprint, ctx.fingerprint);
  const changed = makeTerrainContext({ ...ctx, homeElevationMslM: 510 });
  assert.equal(terrainNeedsRevalidation(ctx, changed), true);
  assert.equal(terrainNeedsRevalidation(ctx, ctx), false);
  const packed = JSON.parse(packProject('{}', {
    shape: 'survey', points: [{ latDeg: 47.5, lonDeg: 8.5 }], family: 'ardupilot', vtol: false, landMarker: false,
    options: { altitudeM: 50, speedMps: 5, averageCurrentA: 10, spacingM: 10, headingDeg: 0, widthM: 100, bottomM: 0 },
    advanced: { turnaroundM: 0, triggerM: 0, structureOffsetM: 0, radiusM: 0, glideDeg: 0, windMS: 0, windFromDeg: 0, bankDeg: 0, entryM: 0 },
    camera: { sensorWidthMm: 36, sensorHeightMm: 24, focalLengthMm: 35, imageWidthPx: 6000, sideOverlapPct: 70, frontOverlapPct: 70 },
  } as never, ctx));
  assert.equal(packed.terrain.fingerprint, ctx.fingerprint);
  assert.equal(validateTerrainContext({ config: { bad: 'x' } }), undefined);
});

test('073 circular pattern projects round-trip through packProject/unpackProject', async () => {
  const { unpackProject } = await import('../src/planning/project.ts');
  const packed = packProject('{}', {
    shape: 'circular',
    direction: 'ccw',
    points: [{ latDeg: 47.5, lonDeg: 8.5, command: 16 }],
    family: 'ardupilot',
    vtol: false,
    landMarker: false,
    options: { altitudeM: 50, speedMps: 5, averageCurrentA: 10, spacingM: 15, headingDeg: 90, widthM: 80, bottomM: 0 },
    advanced: { turnaroundM: 0, triggerM: 10, structureOffsetM: 0, radiusM: 0, glideDeg: 0, windMS: 0, windFromDeg: 0, bankDeg: 0, entryM: 0 },
    camera: { sensorWidthMm: NaN, sensorHeightMm: NaN, focalLengthMm: NaN, imageWidthPx: NaN, sideOverlapPct: 70, frontOverlapPct: 75 },
  } as never);
  const restored = await unpackProject(packed, async (_path: string, body: { data?: { items?: unknown[] } }) =>
    body?.data ? { text: JSON.stringify(body.data) } : { data: { type: 'mission', items: [] } },
  );
  assert.equal(restored.pattern.shape, 'circular');
  assert.equal(restored.pattern.direction, 'ccw');
});
