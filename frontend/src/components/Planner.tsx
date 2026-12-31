import {saveBytes} from '../api/browserFiles.ts';
import {readKmlRoute,readShpRoute,routeDraft,routeExport,routeExportLosses,type RouteFileMeta} from '../planning/routeFiles.ts';
import {parseQgcPlan} from '../planning/qgcPlan.ts';
import { altitudeLabel } from '../planning/altitudeFrame.ts';
import type { Fields } from '../contracts.ts';
import type { Vehicle } from '../contracts.ts';
import { MissionMetrics } from './MissionMetrics.tsx';
import { types, empty, type MissionDraft, type MissionType, type MissionItem } from '../planning/mission.ts';
import { validateMissionCommand, getCommandMeta, type MissionCommandContext, type VehicleKind } from '../planning/missionCommands.ts';
import { validateMissionJumps, remapOnRemove, remapOnReorder, simulateExecutionOrder } from '../planning/missionJumps.ts';
import { validateConditionalItem, isConditionalCommand } from '../planning/missionConditional.ts';
import { landingPlan, checkFinal, transition, fixedWingFinal } from '../planning/vtol.ts';
import { checkBuildings, checkBuildingsDetailed, obstacleCoverage } from '../planning/obstacles.ts';
import { packProject, unpackProject, makeTerrainContext, terrainNeedsRevalidation, type ProjectTerrainContext } from '../planning/project.ts';
import {
  survey,
  offsetPolygon,
  patternCommands,
  performance as estimate,
  transitProfile,
} from '../planning/advanced.ts';
import { computePatternGrid } from '../planning/patternGrid.ts';
import { PatternTools } from './PatternTools.tsx';
import { Terrain } from './Terrain.tsx';
import { terrainProfile, homeElevationUploadGate, waypoint, elevation } from '../planning/terrain.ts';
import { createPoi, addPoi, removePoi, updatePoi, serializePois, deserializePois, type PointOfInterest } from '../planning/pointsOfInterest.ts';
import React, { useState } from 'react';
import {
  FolderOpen,
  PlusCircle,
  Grid,
  Crosshair,
  ZoomIn,
  ZoomOut,
  Mountain,
  Trash2,
  ArrowUp,
  ArrowDown,
  Upload,
  CheckCircle2,
  X,
  ChevronDown,
  ChevronRight,
  Home,
  ArrowLeftRight,
  RotateCw,
} from 'lucide-react';
import MapCanvas from './MapCanvas.tsx';
import {
  Fields as FieldEditor,
  Section,
  download,
  endpoint,
  useRead,
  vehicle,
  station,
  useTask,
  fmt,
} from './Tools.tsx';
import { gcsApi } from '../api/gcsClient.ts';
import './planner.css';

const commands: Fields = {
  16: 'Waypoint',
  17: 'Loiter',
  18: 'Loiter turns',
  19: 'Timed loiter',
  20: 'Return',
  21: 'Land',
  22: 'Takeoff',
  31: 'Loiter to altitude',
  82: 'Spline waypoint',
  84: 'VTOL takeoff',
  85: 'VTOL land',
  93: 'Navigation delay',
  94: 'Payload place',
  112: 'Condition delay',
  113: 'Condition change alt',
  114: 'Condition distance',
  115: 'Condition yaw',
  177: 'Do jump',
  178: 'Change speed',
  181: 'Set relay',
  182: 'Repeat relay',
  183: 'Set servo',
  184: 'Repeat servo',
  185: 'Flight termination (dangerous)',
  189: 'Land sequence start',
  195: 'ROI location',
  201: 'ROI',
  203: 'Camera control (legacy)',
  205: 'Mount control',
  206: 'Camera trigger distance',
  601: 'Jump tag',
  5001: 'Inclusion boundary',
  5002: 'Exclusion boundary',
  5003: 'Inclusion circle',
  5004: 'Exclusion circle',
  5100: 'Rally',
};

// Non-positional / mission-frame commands allowed to carry MAV_FRAME_MISSION (2).
const MISSION_FRAME_COMMANDS = new Set([
  20, 93, 112, 113, 114, 115, 177, 178, 181, 182, 183, 184, 185, 189, 203, 205, 206, 601,
]);

const CONVERTIBLE_COMPLEX_TYPES = new Set([
  'survey',
  'corridor',
  'corridorscan',
  'structure',
  'structurescan',
]);

function poiElevationToFrame(elevationRef: PointOfInterest['elevationRef']): number {
  if (elevationRef === 'amsl') return 0;
  if (elevationRef === 'terrain') return 10;
  return 3;
}

function buildTerrainContext(t: Fields): ProjectTerrainContext {
  return makeTerrainContext({
    config: Object.fromEntries(
      Object.entries(t.config ?? {}).filter(([, v]) => typeof v === 'number' && Number.isFinite(v)),
    ) as Record<string, number>,
    datasetRefs: t.tiles instanceof Map ? [...t.tiles.keys()].map(String) : [],
    coverageSummary: t.buildings ? 'obstacle dataset loaded in planner' : 'no obstacle dataset loaded',
    obstacleSources: t.buildings ? ['planner-obstacle-dataset'] : [],
    homeElevationMslM:
      typeof t.config?.homeM === 'number' && Number.isFinite(t.config.homeM) ? t.config.homeM : null,
  });
}

interface PlannerProps {
  controllerHome: Fields | null;
  site: { lat: number; lon: number };
  location: Fields | null;
  controller: Vehicle | null | undefined;
  preferences: Fields;
  pack: string;
  draft: MissionDraft;
  setDraft: (draft: MissionDraft) => void;
  terrain: Fields;
  setTerrain: (update: React.SetStateAction<Fields>) => void;
}

export default function Planner({
  controllerHome,
  site,
  location,
  controller,
  preferences,
  pack,
  draft,
  setDraft,
  terrain,
  setTerrain,
}: PlannerProps) {
  const { run, busy, feedback } = useTask();
  const [type, switchType] = useState<MissionType>('mission');
  const [index, pick] = useState(0);
  const [homeExpanded, setHomeExpanded] = useState(false);
  const [activeTool, setActiveTool] = useState<string | null>(null); // null | 'file' | 'pattern' | 'terrain'
  const [addMode, setAddMode] = useState(true);
  const [frontPanel, setFrontPanel] = useState('tool'); // 'tool' | 'waypoint'
  const [showAdvancedCmd, setShowAdvancedCmd] = useState(false);

  const [zoom, scale] = useState(16);
  const [pan, move] = useState({ x: 0, y: 0 });
  const [home] = useState(() => location || { latDeg: site.lat, lonDeg: site.lon });
  const [center, focus] = useState(() => draft.mission.items[0] || home);
  const [options, configure] = useState<Fields>({
    altitudeM: preferences.plan?.altitudeM ?? 50,
    speedMps: terrain.speed ?? preferences.plan?.speedMps ?? 5,
    averageCurrentA: 0,
    spacingM: 20,
    headingDeg: 0,
    widthM: 60,
    bottomM: 5,
  });
  const [shape, choose] = useState('survey');
  const [pois, setPois] = useState<PointOfInterest[]>(() => {
    try { return deserializePois(localStorage.getItem('aerovhyn.pois.v1') ?? '[]').pois; } catch { return []; }
  });
  const [poiName, setPoiName] = useState('');
  const [poiCategory, setPoiCategory] = useState('mark');
  const [poiElevationRef, setPoiElevationRef] = useState<'amsl' | 'above-home' | 'terrain'>('above-home');
  const [poiStatus, setPoiStatus] = useState('');
  const [routeMeta, setRouteMeta] = useState<RouteFileMeta | null>(null);
  const [editingPoiId, setEditingPoiId] = useState<string | null>(null);
  const [poiDraft, setPoiDraft] = useState({ name: '', category: 'mark', latDeg: '', lonDeg: '', elevationRef: 'above-home' as 'amsl' | 'above-home' | 'terrain', elevationM: '', notes: '' });
  const [poiEditError, setPoiEditError] = useState('');
  const savePois = (next: PointOfInterest[]) => { setPois(next); try { localStorage.setItem('aerovhyn.pois.v1', serializePois(next)); } catch { /* storage unavailable; POIs remain for this session */ } };
  const [preview, show] = useState<Fields | null>(null);
  const [crossGrid, setCrossGrid] = useState(false);
  const [rotateEntry, setRotateEntry] = useState(0);
  const [circularDirection, setCircularDirection] = useState<'cw' | 'ccw'>('cw');
  const [camera, setCamera] = useState({
    sensorWidthMm: NaN,
    sensorHeightMm: NaN,
    focalLengthMm: NaN,
    imageWidthPx: NaN,
    sideOverlapPct: 70,
    frontOverlapPct: 75,
  });
  const [editing, editSource] = useState<MissionItem[] | null>(null);
  const items = editing ?? draft[type].items;
  const point = items[index];
  const id = controller?.identity.vehicleKey;

  const { data: landingConfig } = useRead(
    (shape === 'landing' || draft.mission.items.at(-1)?.command === 85) && id
      ? endpoint(id, 'landing/config')
      : null,
    3000,
  );
  const [markerOverride, setMarker] = useState<boolean | null>(null);
  const landMarker = markerOverride ?? [1, 2].includes(landingConfig?.rtlAutoland);
  React.useEffect(() => {
    setMarker(null);
    setVertical(null);
  }, [id]);
  const [vertical, setVertical] = useState<boolean | null>(null);
  const vtol =
    vertical ?? (landingConfig?.quadPlane || [19, 20, 21, 22, 23, 24].includes(controller?.identity.mavType));
  const [offlineFamily, setFamily] = useState('px4');
  const family = controller?.identity.firmwareFamily ?? offlineFamily;
  const landing = type === 'mission' && items.some((p: Fields) => [189, 21, 85].includes(p.command));

  const [advanced, adjust] = useState<Fields>({
    turnaroundM: 0,
    triggerM: 0,
    structureOffsetM: 10,
    radiusM: 20,
    glideDeg: 10,
    windMS: 0,
    windFromDeg: 0,
    bankDeg: 30,
    entryM: 0,
  });
  const flags = family === 'ardupilot' ? (landingConfig?.limits?.Q_OPTIONS ?? 0) : 0;
  const orbitRadiusM =
    flags & 16 ? Math.abs(landingConfig!.limits.Q_FW_LND_APR_RAD || landingConfig!.limits.WP_LOITER_RAD) : 0;
  const [loiterM, setLoiter] = useState(40);
  const [placing, place] = useState(false);

  const performance = estimate(items, options.speedMps, advanced);
  const profile = React.useMemo<Fields>(() => {
    try {
      const result = terrainProfile(
        draft.mission.items,
        terrain.tiles,
        { ...terrain.config, orbitRadiusM },
        options.speedMps,
      );
      if (!terrain.buildings) return result;
      const { hits, estimatedNearPass } = checkBuildingsDetailed(
        result.samples,
        terrain.buildings,
        terrain.config.clearanceM,
        draft.mission.items.at(-1)?.command === 85,
        terrain.config.obstacleBufferM,
      );
      hits.sort((a, b) => a.distance - b.distance);
      const coverage = obstacleCoverage(
        terrain.buildings,
        result.samples,
        terrain.config.obstacleBufferM,
      );
      const notes = [
        estimatedNearPass
          ? 'Obstacle pass relies on estimated heights for ' +
            estimatedNearPass +
            ' nearby feature' +
            (estimatedNearPass === 1 ? '' : 's') +
            '; surveyed heights are unavailable there.'
          : null,
        // Incomplete dataset coverage must stay visible next to any pass:
        // unmapped or stale areas are unchecked, not obstacle-free.
        ...(coverage.status === 'complete' ? [] : coverage.problems),
      ].filter(Boolean);
      return {
        ...result,
        hits,
        pass: result.pass && !hits.length,
        obstacleNote: notes.length ? notes.join(' ') : null,
        error: hits.length
          ? 'Obstacle clearance conflict near ' +
            Math.round(hits[0]!.distance) +
            ' m along route. ' +
            (hits[0]!.evidence === 'unknown-height'
              ? 'Height unknown.'
              : hits[0]!.evidence === 'estimated'
                ? 'Estimated roof clearance ' + fmt(hits[0]!.clearance) + ' m.'
                : 'Surveyed roof clearance ' + fmt(hits[0]!.clearance) + ' m.')
          : null,
      };
    } catch (cause) {
      const e = cause instanceof Error ? cause : new Error(String(cause));

      return { error: e.message };
    }
  }, [draft.mission.items, terrain, options.speedMps, orbitRadiusM]);

  const hasTerrainItems =
    type === 'mission' && draft.mission.items.some((p: Fields) => p.frame === 10 || p.frame === 11);
  const hasAmslItems =
    type === 'mission' && draft.mission.items.some((p: Fields) => p.frame === 0 || p.frame === 5);
  const hasRelHomeItems =
    type === 'mission' && draft.mission.items.some((p: Fields) => p.frame === 3 || p.frame === 6);
  const hasNonRelativeHomeItems = hasTerrainItems || hasAmslItems;
  const hasMixedFrames =
    (hasRelHomeItems ? 1 : 0) + (hasAmslItems ? 1 : 0) + (hasTerrainItems ? 1 : 0) > 1;
  const savedCtx = terrain.savedContext as ProjectTerrainContext | undefined;
  const currentTerrainCtx = React.useMemo(() => buildTerrainContext(terrain), [terrain]);
  const missingSavedTiles = React.useMemo(
    () => savedCtx?.datasetRefs?.filter((k) => !(terrain.tiles instanceof Map && terrain.tiles.has(k))) ?? [],
    [savedCtx, terrain.tiles],
  );
  const savedObstaclesMissing = Boolean(savedCtx?.obstacleSources?.length && !terrain.buildings);
  const savedTerrainNeedsRevalidation = Boolean(
    terrain.needsRevalidation &&
      savedCtx &&
      (terrainNeedsRevalidation(savedCtx, currentTerrainCtx) || missingSavedTiles.length > 0 || savedObstaclesMissing),
  );
  const revalidationMessage = savedTerrainNeedsRevalidation
    ? [
        'Saved terrain context requires revalidation before upload.',
        missingSavedTiles.length ? `Missing tiles: ${missingSavedTiles.join(', ')}.` : null,
        savedObstaclesMissing ? 'Reload saved obstacle dataset.' : null,
        !missingSavedTiles.length && !savedObstaclesMissing
          ? 'Open Terrain, verify home elevation, and confirm terrain revalidated.'
          : null,
      ]
        .filter(Boolean)
        .join(' ')
    : null;

  const homeGate = homeElevationUploadGate({
    terrainEnabled: !!terrain.enabled || hasTerrainItems,
    buildingsPresent: !!terrain.buildings,
    controllerHomeAltM: controllerHome?.altM ?? null,
    plannedHomeM: terrain.config.homeM,
    landing: !!profile.landing,
    minClearanceM: profile.min ?? 0,
    clearanceM: terrain.config.clearanceM,
    hasNonRelativeHomeItems,
    hasMixedFrames,
  });
  const blocked =
    type === 'mission' &&
    (((terrain.enabled || terrain.buildings || hasTerrainItems) && (!profile.pass || !homeGate.ok)) ||
      savedTerrainNeedsRevalidation);
  const [undo, saveUndo] = useState<Fields | null>(null);

  const livePattern = React.useMemo(() => {
    if (activeTool !== 'pattern') return null;
    return computePatternGrid({
      shape,
      points: items.map((p): [number, number] => [p.latDeg, p.lonDeg]),
      altitudeM: Number(options.altitudeM) || 50,
      spacingM: Number(options.spacingM) || 20,
      headingDeg: Number(options.headingDeg) || 0,
      widthM: Number(options.widthM) || 60,
      bottomM: Number(options.bottomM) || 0,
      turnaroundM: Number(advanced.turnaroundM) || 0,
      triggerM: Number(advanced.triggerM) || 0,
      structureOffsetM: Number(advanced.structureOffsetM) || 10,
      crossGrid,
      rotateEntry,
      direction: circularDirection,
    });
  }, [
    activeTool,
    shape,
    items,
    options.altitudeM,
    options.spacingM,
    options.headingDeg,
    options.widthM,
    options.bottomM,
    advanced.turnaroundM,
    advanced.triggerM,
    advanced.structureOffsetM,
    crossGrid,
    rotateEntry,
    circularDirection,
  ]);

  const replaceRoute = (next: MissionItem[], source?: Fields) => {
    if (source) editSource(null);
    saveUndo({ items: draft[type].items, pattern: draft.pattern ?? null, type });
    pick(0);
    update(next, source);
    setTerrain((old: Fields) => ({ ...old, enabled: true }));
  };

  const homeCoords = terrain.origin ??
    draft.settings?.plannedHomePosition ?? [home.latDeg, home.lonDeg, home.altMslM ?? 0];
  const homePoint = { latDeg: homeCoords[0], lonDeg: homeCoords[1], altM: 0 };

  // Firmware/vehicle context shared by the upload gate and the item editor
  // (tasks 065-068): command availability is judged against the connected
  // controller, never assumed.
  const commandContext: MissionCommandContext = {
    firmwareFamily:
      controller?.identity.firmwareFamily === 'px4'
        ? 'px4'
        : controller?.identity.firmwareFamily === 'ardupilot'
          ? 'ardupilot'
          : 'unknown',
    vehicleKind: ((): VehicleKind => {
      const t = controller?.identity.mavType;
      if (t === 1 || [19, 20, 21, 22, 23, 24].includes(t ?? -1)) return 'plane';
      if (t === 10 || t === 11) return 'rover';
      if (t === 12) return 'sub';
      if (t === 2 || t === 13 || t === 14) return 'copter';
      return 'unknown';
    })(),
  };

  const update = (next: MissionItem[], source?: Fields) => {
    if (editing && !source) {
      show(null);
      editSource(next.map((p: MissionItem, seq: number) => ({ ...p, seq })));
      return;
    }
    show(null);
    const polygon = type === 'fence' && next.every((p: Fields) => p.command === 5001 || p.command === 5002);
    setDraft({
      ...draft,
      pattern: source !== undefined ? source : type === 'mission' && !next.length ? null : draft.pattern,
      [type]: { type, items: next.map((p, i) => ({ ...p, seq: i, ...(polygon ? { param1: next.length } : {}) })) },
    });
  };

  const edit = (i: number, values: Partial<MissionItem> | null) => {
    if (placing && values) {
      place(false);
      setTerrain((old: Fields) => ({
        ...old,
        origin: [values.latDeg, values.lonDeg, 0],
        config: { ...old.config, homeM: NaN },
      }));
      return;
    }
    if (i < 0) {
      if (!addMode || values?.latDeg == null || values.lonDeg == null || Math.abs(values.latDeg) > 85) return;
      setHomeExpanded(false);
      pick(items.length);
      update([
        ...items,
        {
          ...values,
          latDeg: values.latDeg,
          lonDeg: values.lonDeg,
          frame: type === 'fence' ? 0 : 3,
          command: type === 'fence' ? 5001 : type === 'rally' ? 5100 : 16,
          current: false,
          autocontinue: true,
          param1: 0,
          param2: 0,
          param3: 0,
          param4: type === 'mission' ? null : 0,
          altM: type === 'fence' ? 0 : options.altitudeM,
        },
      ]);
    } else {
      setHomeExpanded(false);
      pick(i);
      if (values) update(items.map((p, j) => (i === j ? { ...p, ...values } : p)));
    }
  };

  const moveItem = (i: number, delta: number) => {
    const target = i + delta;
    if (target < 0 || target >= items.length) return;
    const next = [...items];
    const [removed] = next.splice(i, 1);
    if (!removed) return;
    next.splice(target, 0, removed);
    if (type === 'mission') {
      // Keep DO_JUMP references pointing at the same items after the move.
      const newOrder = items.map((_, old) => old);
      newOrder.splice(i, 1);
      newOrder.splice(target, 0, i);
      const remapped = remapOnReorder(items, newOrder);
      update(newOrder.map((oldIdx) => remapped[oldIdx]!) as MissionItem[]);
    } else update(next);
    pick(target);
  };

  const bundle = () => ({
    ...draft,
    settings: {
      version: 2,
      firmwareType: controller?.identity.autopilotCode ?? 3,
      vehicleType: controller?.identity.mavType ?? 2,
      ...draft.settings,
      plannedHomePosition: [
        homeCoords[0],
        homeCoords[1],
        Number.isFinite(terrain.config.homeM) ? terrain.config.homeM : homeCoords[2],
      ],
    },
  });

  const openPattern = () => {
    const p = draft.pattern;
    if (!p) return;
    choose(p.shape);
    configure(p.options);
    adjust(p.advanced);
    setCamera(p.camera);
    setLoiter(draft.mission.items.at(-1)?.altM || 40);
    setFamily(p.family);
    setVertical(p.vtol);
    setMarker(p.landMarker);
    if (p.direction === 'cw' || p.direction === 'ccw') setCircularDirection(p.direction);
    editSource(p.points);
    pick(0);
    show(null);
    focus(p.points[0]);
    move({ x: 0, y: 0 });
    place(false);
    setActiveTool('pattern');
  };

  const [envelope, setEnvelope] = useState<Fields | null>(null);
  const envelopeKey = JSON.stringify([id, controller?.firstSeenAtMs, family]);
  const wingLanding =
    landing &&
    (items.at(-1)?.command === 85 || (items.at(-1)?.command === 21 && controller?.identity.mavType === 1));
  const limits = wingLanding && envelope?.key === envelopeKey ? envelope.values : null;
  const transferPlan = () => (landing ? landingPlan(draft.mission, family, advanced, limits) : draft[type]);
  const validate = async (plan = transferPlan()) => {
    if (editing) throw Error('Finish or cancel pattern editing before transfer.');
    if (!items.length) throw Error('Add points first');
    if (
      items.some(
        (p: Fields) =>
          !Number.isFinite(p.latDeg) ||
          !Number.isFinite(p.lonDeg) ||
          !Number.isFinite(p.altM) ||
          Math.abs(p.latDeg) > 85 ||
          Math.abs(p.lonDeg) > 180,
      )
    )
      throw Error('Check coordinates and altitudes');
    if (blocked)
      throw Error(
        revalidationMessage ||
          profile.error ||
          (!homeGate.ok ? homeGate.message : 'Draft fails the sampled clearance or vertical-rate limits.'),
      );
    await station('plans/export', { format: 'plan', data: bundle() });
    if (landing) {
      if (!id) throw Error('Connect an aircraft and sync parameters to validate landing limits.');
      const env = plan.landingEnvelope;
      const report =
        (await vehicle(id, 'landing/preview', plan)).report +
        (env
          ? ' Tailwind ' +
            fmt(env.tailwindMps, 2) +
            '/' +
            env.maxTailwindMps +
            ' m/s · crosswind ' +
            fmt(env.crosswindMps, 2) +
            '/' +
            env.maxCrosswindMps +
            ' m/s · reserve ' +
            env.reserveM +
            ' m.'
          : wingLanding
            ? ' Optional aircraft wind limits are off.'
            : '');
      if (items.at(-1)?.command === 21 && controller?.identity.mavType === 1) {
        const cfg = await vehicle(id, 'landing/config');
        const final = fixedWingFinal(items, family, cfg.limits, advanced);
        return (
          report +
          ' Wind-adjusted sink ' +
          fmt(final.sink, 2) +
          ' m/s · crosswind ' +
          fmt(final.cross) +
          ' m/s · estimated flare height ' +
          fmt(final.flare) +
          ' m.'
        );
      }
      if (items.at(-1)?.command !== 85) return report;
      const cfg = await vehicle(id, 'landing/config');
      const orbit = family === 'ardupilot' && cfg.limits.Q_OPTIONS & 16;
      if (
        family === 'ardupilot' &&
        ((flags ^ (cfg.limits.Q_OPTIONS ?? 0)) & (16 | 65536) ||
          (orbit && orbitRadiusM !== Math.abs(cfg.limits.Q_FW_LND_APR_RAD || cfg.limits.WP_LOITER_RAD)))
      )
        throw Error('Landing configuration changed. Retry the terrain check.');
      if (
        (orbit || terrain.config.padHeightM !== 0) &&
        (!terrain.enabled ||
          !profile.pass ||
          !Number.isFinite(controllerHome?.altM) ||
          Math.abs(controllerHome!.altM - terrain.config.homeM) > 0.5)
      )
        throw Error(
          'Confirm home elevation, load terrain and check the approach and landing pad before transfer.',
        );
      const result = checkFinal(items, family, cfg.limits, advanced);
      return report + ' Wind-adjusted distance margin ' + fmt(result.margin) + ' m.';
    }
    return 'File structure and coordinates valid. Terrain, airspace, home and vehicle limits require separate review.';
  };

  const receive = (data: any) => {
    const next = data.mission ? data : { ...draft, [data.type]: data };
    const t: MissionType = data.type ?? 'mission';
    const importedHome = data.settings?.plannedHomePosition ?? data.plannedHomePosition;
    if (t === 'mission' && importedHome) {
      if (Math.abs(importedHome[0]) > 85) throw Error('Planned home is outside the map projection.');
      next.settings = {...next.settings, plannedHomePosition: importedHome};
    }
    if (
      types.some((k) =>
        next[k].items.some(
          (p: Fields) =>
            !Number.isFinite(p.latDeg) ||
            Math.abs(p.latDeg) > 85 ||
            !Number.isFinite(p.lonDeg) ||
            Math.abs(p.lonDeg) > 180,
        ),
      )
    )
      throw Error('Outside map projection');
    if (
      (data.mission ? types.some((k) => draft[k].items.length) : draft[t].items.length) &&
      !confirm('Replace draft points with imported data?')
    )
      return;
    if (t === 'mission') {
      saveUndo(null);
      if (data.routeMeta !== undefined) setRouteMeta(data.routeMeta ?? null);
      else setRouteMeta(null);
      const savedTerrain = data.terrain as ProjectTerrainContext | undefined;
      const hasImportedTerrainItems = next.mission.items.some(
        (p: Fields) => p.frame === 10 || p.frame === 11,
      );
      setTerrain((old: Fields) => {
        if (savedTerrain) {
          const restoredHome =
            savedTerrain.homeElevationMslM ?? importedHome?.[2] ?? NaN;
          return {
            ...old,
            origin: null,
            enabled: true,
            savedContext: savedTerrain,
            needsRevalidation: Boolean(data.terrainNeedsRevalidation),
            config: {
              ...old.config,
              ...savedTerrain.config,
              homeM: restoredHome,
            },
          };
        }
        return {
          ...old,
          origin: null,
          savedContext: undefined,
          needsRevalidation: false,
          enabled: old.enabled || hasImportedTerrainItems,
          config: { ...old.config, homeM: importedHome?.[2] ?? NaN },
        };
      });
    }
    setDraft(t === 'mission' ? { ...next, pattern: data.pattern ?? null } : next);
    switchType(t);
    show(null);
    pick(0);
    if (next[t].items.length) focus(next[t].items[0]);
    move({ x: 0, y: 0 });
  };

  const pattern = () =>
    run(async () => {
      const points = items.map((p): [number, number] => [p.latDeg, p.lonDeg]);
      const { spacingM, headingDeg, altitudeM, widthM } = options;
      const spec = {
        survey: { polygon: points, spacingM, headingDeg, altitudeM },
        corridor: { centerline: points, widthM, spacingM, altitudeM },
        structure: { perimeter: points, bottomM: options.bottomM, topM: altitudeM, layerSpacingM: spacingM },
        landing: { touchdown: points.at(-1), headingDeg, approachDistanceM: widthM, approachHeightM: altitudeM },
      };
      if (shape === 'structure') spec.structure.perimeter = offsetPolygon(points, advanced.structureOffsetM);
      show(
        shape === 'survey'
          ? survey(spec.survey, advanced.turnaroundM)
          : shape === 'circular'
            ? (computePatternGrid({
                shape: 'circular', points, altitudeM: Number(altitudeM) || 50, spacingM: Number(spacingM) || 20,
                headingDeg: Number(headingDeg) || 0, widthM: Number(widthM) || 60, bottomM: 0, turnaroundM: 0,
                triggerM: Number(advanced.triggerM) || 0,
                structureOffsetM: 10, crossGrid: false, rotateEntry: 0, direction: circularDirection,
              }) as unknown as Fields)
            : await station('plans/pattern', { kind: shape, ...spec[shape as keyof typeof spec] }),
      );
    });

  const upload = () =>
    run(async () => {
      const plan = transferPlan();
      const report = await validate(plan);
      if (type === 'mission' && !homeGate.ok) throw Error(homeGate.message);
      if (
        items.some(
          (p: Fields) =>
            !commands[p.command] ||
            (![0, 3, 5, 6, 10, 11].includes(p.frame) &&
              !(MISSION_FRAME_COMMANDS.has(Number(p.command)) && p.frame === 2)),
        )
      )
        throw Error('Unsupported command or frame. Review in a compatible planner.');
      let uploadContext = commandContext;
      if (id && commandContext.firmwareFamily !== 'unknown') {
        try {
          const snapshot = (await vehicle(id, 'parameters')) as Fields & { parameters?: Record<string, Fields> };
          const values: Record<string, number> = {};
          for (const [name, row] of Object.entries(snapshot?.parameters ?? {})) {
            const raw = row && typeof row === 'object' ? (row.value ?? row.current) : row;
            const value = Number(raw);
            if (raw !== undefined && Number.isFinite(value)) values[name] = value;
          }
          uploadContext = { ...commandContext, params: values };
        } catch {
          // Parameter snapshot unavailable; servo conflict checks stay disabled.
        }
      }
      const commandIssues = items.flatMap((item: Fields, idx: number) => {
        const mapped = {
          command: Number(item.command),
          frame: Number(item.frame ?? 0),
          param1: item.param1 == null ? undefined : Number(item.param1),
          param2: item.param2 == null ? undefined : Number(item.param2),
          param3: item.param3 == null ? undefined : Number(item.param3),
          param4: item.param4 == null ? undefined : Number(item.param4),
          param7: Number(item.command) === 113 ? Number(item.altM) : undefined,
          latDeg: Number(item.latDeg ?? 0),
          lonDeg: Number(item.lonDeg ?? 0),
          altM: Number(item.altM ?? 0),
        } as never;
        const cmdErrors = validateMissionCommand(mapped, uploadContext).errors.map(
          (e) => 'Item ' + (idx + 1) + ': ' + e.message,
        );
        const condErrors = isConditionalCommand(Number(item.command))
          ? validateConditionalItem(mapped, idx).errors.map((e) => e.message)
          : [];
        return [...cmdErrors, ...condErrors];
      });
      const jumpIssues = validateMissionJumps(items as never).filter((i) => i.severity === 'error');
      const validationErrors = [...commandIssues, ...jumpIssues.map((i) => i.message)];
      if (validationErrors.length)
        throw Error('Mission command validation failed: ' + validationErrors.slice(0, 3).join(' · '));
      const safetyWarnings: string[] = [];
      if (items.some((p: Fields) => Number(p.command) === 185))
        safetyWarnings.push('WARNING: Contains DO_FLIGHTTERMINATION (185) which terminates flight immediately.');
      if (items.some((p: Fields) => Number(p.command) === 177 && Number(p.param2) === -1))
        safetyWarnings.push('WARNING: Contains infinite DO_JUMP (repeat = -1).');
      if (
        !confirm(
          (safetyWarnings.length ? safetyWarnings.join('\n') + '\n\n' : '') +
            (landing ? report + '\n' : '') +
            'Replace ' +
            type +
            ' on ' +
            id +
            ' with ' +
            items.length +
            ' items? Verify coordinates, frames, home and limits. This does not start flight.' +
            (type === 'mission'
              ? terrain.enabled || terrain.buildings
                ? ' Planned home ' +
                  terrain.config.homeM +
                  ' m AMSL. Minimum sampled clearance ' +
                  fmt(profile.min) +
                  ' m. Confirm actual home and speed.'
                : ' Terrain checks are off.'
              : ''),
        )
      )
        return;
      const v = (await gcsApi.vehicles()).vehicles.find((v) => v.identity.vehicleKey === id);
      if (
        !v?.identity.trusted ||
        v.firstSeenAtMs !== controller?.firstSeenAtMs ||
        v.connectionStatus !== 'connected' ||
        v.armed !== false ||
        !(v.heartbeatAgeMs < 3000)
      )
        throw Error('Fresh trusted disarmed controller required');
      const result = await gcsApi.uploadMission(id!, plan);
      return result.verified === true
        ? 'Upload verified against the controller.'
        : 'Upload acknowledged. Download to verify before use.';
    });

  const fileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    const file = files.find((f) => !/\.dbf$/i.test(f.name)) ?? files[0];
    e.target.value = '';
    if (file)
      run(async () => {
        if (/\.(kml|shp|dbf)$/i.test(file.name)) {
          if (file.size > 8*1024*1024) throw Error('Split the geometry into smaller files.');
          if (/\.shp$/i.test(file.name)) {
            const stem = file.name.replace(/\.shp$/i, '');
            const dbf = files.find((f) => /\.dbf$/i.test(f.name) && f.name.replace(/\.dbf$/i, '') === stem);
            const { coords: points, meta } = readShpRoute(await file.arrayBuffer(), dbf ? await dbf.arrayBuffer() : null);
            const route = routeDraft(points, options.altitudeM);
            const attrKeys = Object.keys(meta.attributes);
            const metaNotes = [
              meta.name ? `Name: ${meta.name}` : null,
              attrKeys.length ? `Preserved attributes (${attrKeys.length}): ${attrKeys.join(', ')}` : null,
              ...meta.losses,
            ].filter(Boolean);
            if (confirm(
              'Import ' + points.length + ' WGS84 waypoints from SHP? Confirm longitude/latitude in degrees and absolute heights in metres. 2D points use ' + options.altitudeM + ' m above home.' +
              (metaNotes.length ? '\n\n' + metaNotes.join('\n') : ''),
            )) {
              receive({ ...route, routeMeta: meta });
              return metaNotes.length
                ? 'Imported ' + points.length + ' waypoints from SHP. ' + metaNotes.join(' · ')
                : 'Imported ' + points.length + ' waypoints from SHP.';
            }
            return;
          }
          const { coords: points, meta } = readKmlRoute(await file.text());
          const route = routeDraft(points, options.altitudeM);
          const attrKeys = Object.keys(meta.attributes);
          const metaNotes = [
            meta.name ? `Name: ${meta.name}` : null,
            attrKeys.length ? `Preserved attributes (${attrKeys.length}): ${attrKeys.join(', ')}` : null,
            ...meta.losses,
          ].filter(Boolean);
          if (confirm(
            'Import ' + points.length + ' WGS84 waypoints from KML? Confirm longitude/latitude in degrees and absolute heights in metres. 2D points use ' + options.altitudeM + ' m above home.' +
            (metaNotes.length ? '\n\n' + metaNotes.join('\n') : ''),
          )) {
            receive({ ...route, routeMeta: meta });
            return metaNotes.length
              ? 'Imported ' + points.length + ' waypoints from KML. ' + metaNotes.join(' · ')
              : 'Imported ' + points.length + ' waypoints from KML.';
          }
          return;
        }
        if (file.name.toLowerCase().endsWith('.aero')) {
          if (file.size > 12 * 1024 * 1024) throw Error('Project exceeds 12 MB');
          const loaded = await unpackProject(await file.text(), station, currentTerrainCtx);
          receive(loaded);
          if (loaded.terrain) {
            return loaded.terrainNeedsRevalidation
              ? 'Project loaded with saved terrain context. Reload missing tiles/obstacles and revalidate home elevation before upload.'
              : 'Project loaded and saved terrain context matches current settings.';
          }
          return;
        }
        const format = file.name.toLowerCase().endsWith('.plan')
          ? 'plan'
          : file.name.endsWith('.json')
            ? 'json'
            : 'wpl';
        const text = await file.text();
        let firstRow: 'home' | 'action' | undefined;
        if (format === 'wpl' && type === 'mission') {
          const first = text.split(/\r?\n/).map(line => line.trim())
            .filter(line => line && !line.startsWith('#'))[1]?.split(/\s+/);
          if (first && Number(first[3]) === 16 && [0, 5].includes(Number(first[2]))) {
            const location = first[8] + ', ' + first[9] + ' at ' + first[10] + ' m AMSL';
            if (confirm('Use the first waypoint as planned home and exclude it from flight actions?\n' + location))
              firstRow = 'home';
            else if (confirm('Keep this waypoint as the first executable action?\n' + location))
              firstRow = 'action';
            else return;
          }
        }
        let importText = text;
        let planNotice = '';
        if (format === 'plan' && type === 'mission') {
          let parsed: unknown = null;
          try { parsed = JSON.parse(text); } catch { parsed = null; }
          if (parsed && typeof parsed === 'object') {
            const root = parsed as Record<string, unknown>;
            const missionObj =
              root.mission && typeof root.mission === 'object' && !Array.isArray(root.mission)
                ? (root.mission as { items?: unknown[] })
                : null;
            if (missionObj && Array.isArray(missionObj.items)) {
              const convertible: string[] = [];
              const unsupportedIdx: number[] = [];
              const unsupportedMsgs: string[] = [];
              missionObj.items.forEach((entry, idx) => {
                if (!entry || typeof entry !== 'object') return;
                const rec = entry as Record<string, unknown>;
                if (rec.type !== 'ComplexItem') return;
                const rawType = typeof rec.complexItemType === 'string' ? rec.complexItemType.trim() : '';
                if (rawType && CONVERTIBLE_COMPLEX_TYPES.has(rawType.toLowerCase())) {
                  convertible.push(`Item ${idx + 1}: ${rawType} (will convert to SimpleItem waypoints)`);
                } else {
                  unsupportedIdx.push(idx);
                  unsupportedMsgs.push(
                    `Item ${idx + 1}: Unsupported complex item "${rawType || 'unknown'}"`,
                  );
                }
              });
              if (unsupportedIdx.length) {
                const keep = confirm(
                  'QGC .plan import report:\n' +
                    [...unsupportedMsgs, ...convertible].join('\n') +
                    '\n\nDrop unsupported complex items and import remaining items (converting supported complex items via backend validation)?',
                );
                if (!keep) return;
                const copy = JSON.parse(text) as { mission: { items: unknown[] } };
                const drop = new Set(unsupportedIdx);
                copy.mission.items = copy.mission.items.filter((_, idx) => !drop.has(idx));
                importText = JSON.stringify(copy);
              } else if (convertible.length) {
                planNotice = 'Converted QGC complex items: ' + convertible.join('; ') + '.';
              }
            } else if (root.missionPlan && typeof root.missionPlan === 'object') {
              const preview = parseQgcPlan(parsed);
              const report = [
                ...preview.errors,
                ...preview.unsupported.map((u) => `Item ${u.index + 1}: ${u.reason}`),
              ];
              if (report.length) {
                const keep = confirm(
                  'QGC .plan import report:\n' + report.join('\n') +
                  '\n\nImport the supported SimpleItems only (backend validation still applies)?',
                );
                if (!keep) return;
                const copy = JSON.parse(text) as { missionPlan?: { items?: unknown[] } };
                const drop = new Set(preview.unsupported.map((u) => u.index));
                if (copy.missionPlan && Array.isArray(copy.missionPlan.items))
                  copy.missionPlan.items = copy.missionPlan.items.filter((_, i) => !drop.has(i));
                importText = JSON.stringify(copy);
              }
            }
          }
        }
        const { data } = await station('plans/import', { format, text: importText, type, firstRow });
        receive(data);
        if (planNotice) return planNotice;
      });
  };

  const canUpload =
    !busy &&
    !blocked &&
    !preview &&
    !!controller?.identity.trusted &&
    controller?.armed === false &&
    items.length > 0;

  const { altitudes, altitudeChartWarning } = React.useMemo(() => {
    if (!items.length) return { altitudes: [0], altitudeChartWarning: null as string | null };
    const homeM = Number(terrain.config?.homeM);
    const frameSet = new Set(items.map((p: Fields) => Number(p.frame ?? 3)));
    const hasMixed =
      ([0, 5].some((f) => frameSet.has(f)) ? 1 : 0) +
        ([3, 6].some((f) => frameSet.has(f)) ? 1 : 0) +
        ([10, 11].some((f) => frameSet.has(f)) ? 1 : 0) >
      1;
    let unconvertible = false;
    const vals = items.map((p: Fields) => {
      const f = Number(p.frame ?? 3);
      const rawAlt = Number.isFinite(p.altM) ? Number(p.altM) : 0;
      if (f === 3 || f === 6) return rawAlt;
      if (f === 0 || f === 5) {
        if (Number.isFinite(homeM)) return rawAlt - homeM;
        if (hasMixed) unconvertible = true;
        return rawAlt;
      }
      if (f === 10 || f === 11) {
        if (Number.isFinite(homeM) && terrain.tiles instanceof Map && terrain.tiles.size > 0) {
          try {
            return elevation(terrain.tiles, p.latDeg, p.lonDeg) + rawAlt - homeM;
          } catch {
            unconvertible = true;
            return rawAlt;
          }
        }
        if (hasMixed) unconvertible = true;
        return rawAlt;
      }
      return 0;
    });
    return {
      altitudes: [0, ...vals],
      altitudeChartWarning: unconvertible
        ? 'Mixed frames — set home elevation / load terrain tiles to normalize profile'
        : hasMixed
          ? 'Normalized to above home'
          : null,
    };
  }, [items, terrain.config?.homeM, terrain.tiles]);
  const low = Math.min(...altitudes);
  const high = Math.max(...altitudes);

  const toggleTool = (name: string) => {
    setActiveTool((cur) => {
      if (cur === name) return null;
      setFrontPanel('tool');
      return name;
    });
  };

  const hasOverlap = addMode && Boolean(activeTool);
  const toolInFront = Boolean(activeTool) && (!addMode || frontPanel === 'tool');
  const waypointInFront = addMode && (!activeTool || frontPanel === 'waypoint');
  const toolLabel =
    activeTool === 'file'
      ? 'File'
      : activeTool === 'pattern'
        ? 'Pattern'
        : activeTool === 'terrain'
          ? 'Terrain'
          : '';

  return (
    <div className="qgc-plan-viewport tools">
      {/* Full-bleed Satellite Map */}
      <MapCanvas
        centerLat={center.latDeg}
        centerLon={center.lonDeg}
        zoom={zoom}
        onZoomChange={scale}
        mapStyle={preferences.maps?.style ?? 'satellite'}
        pack={pack}
        panOffset={pan}
        onPanChange={move}
        plannedHome={terrain.origin ?? draft.settings?.plannedHomePosition}
        points={items}
        selected={index}
        edit={edit}
        legs={preview?.legs.map((leg: any, i: number) => [...(preview.connectors?.[i] ?? []), ...leg])}
        patternOverlay={livePattern}
        pois={pois}
        closed={type === 'fence' && !!point && point.command < 5003}
      />

      {/* Top Floating QGC-Style Plan Toolbar */}
      <div className="glass-panel qgc-plan-toolbar tabular" aria-label="Mission Plan Toolbar">
        <MissionMetrics
          items={items}
          index={index}
          homePoint={homePoint}
          speedMps={options.speedMps}
          averageCurrentA={options.averageCurrentA}
        />
        <div className="qgc-toolbar-actions">
          <button
            type="button"
            className="btn-ghost"
            style={{ padding: '5px 10px', fontSize: 11 }}
            onClick={() => run(validate)}
            disabled={busy || !items.length}
          >
            <CheckCircle2 size={13} /> Validate
          </button>
          <button
            type="button"
            className="btn-primary"
            style={{ padding: '5px 12px', fontSize: 11, opacity: canUpload ? 1 : 0.5 }}
            disabled={!canUpload}
            onClick={upload}
          >
            <Upload size={13} /> {blocked ? 'Blocked' : items.length ? `Upload (${items.length})` : 'Upload'}
          </button>
        </div>
      </div>

      {/* Left Floating Vertical Plan Tools Strip */}
      <div className="glass-panel qgc-plan-tools" aria-label="Plan Tools">
        <button
          type="button"
          className={`qgc-plan-tool-btn ${activeTool === 'file' ? 'active' : ''}`}
          onClick={() => toggleTool('file')}
          title="Import, Save, Download & Upload Plan"
        >
          <FolderOpen size={17} />
          <span>File</span>
        </button>

        <button
          type="button"
          className={`qgc-plan-tool-btn ${addMode ? 'active' : ''}`}
          onClick={() =>
            setAddMode((v) => {
              const next = !v;
              if (next && activeTool) setFrontPanel('waypoint');
              if (!next && activeTool) setFrontPanel('tool');
              return next;
            })
          }
          title={
            addMode
              ? 'Waypoint Menu ON (Click to hide & disable map add)'
              : 'Waypoint Menu OFF (Click to show & add waypoints)'
          }
        >
          <PlusCircle size={17} />
          <span>Waypoint</span>
        </button>

        <button
          type="button"
          className={`qgc-plan-tool-btn ${activeTool === 'pattern' ? 'active' : ''}`}
          onClick={() => toggleTool('pattern')}
          title="Survey, Corridor, Structure & Landing Patterns"
        >
          <Grid size={17} />
          <span>Pattern</span>
        </button>

        <button
          type="button"
          className={`qgc-plan-tool-btn ${activeTool === 'terrain' ? 'active' : ''}`}
          onClick={() => toggleTool('terrain')}
          title="Elevation & Terrain Following"
        >
          <Mountain size={17} />
          <span>Terrain</span>
        </button>

        <div className="qgc-plan-tool-sep" />

        <button
          type="button"
          className="qgc-plan-tool-btn"
          onClick={() => {
            focus(location || point || homePoint);
            move({ x: 0, y: 0 });
          }}
          title="Center Map on Vehicle / Selected Waypoint / Home"
        >
          <Crosshair size={17} />
          <span>Center</span>
        </button>

        <button
          type="button"
          className="qgc-plan-tool-btn"
          onClick={() => scale(Math.min(19, zoom + 1))}
          title="Zoom In"
        >
          <ZoomIn size={17} />
          <span>In</span>
        </button>

        <button
          type="button"
          className="qgc-plan-tool-btn"
          onClick={() => scale(Math.max(2, zoom - 1))}
          title="Zoom Out"
        >
          <ZoomOut size={17} />
          <span>Out</span>
        </button>
      </div>

      {/* Small floating switch button on the left side of overlapped right-side menus */}
      {hasOverlap && (
        <button
          type="button"
          className="glass-panel qgc-panel-switch-btn"
          onClick={() => setFrontPanel((p) => (p === 'tool' ? 'waypoint' : 'tool'))}
          title={`Switch to ${frontPanel === 'tool' ? 'Waypoints' : toolLabel}`}
          aria-label={`Switch between Waypoints and ${toolLabel}`}
        >
          <ArrowLeftRight size={13} />
          <span>{frontPanel === 'tool' ? 'Waypoints' : toolLabel}</span>
        </button>
      )}

      {/* Tool Popover: File / Transfer / Split & Merge */}
      {activeTool === 'file' && (
        <div className={`glass-panel qgc-popover ${toolInFront ? 'is-front' : 'is-behind'}`}>
          <div className="qgc-popover-header">
            <h3>Plan File &amp; Transfer</h3>
            <button type="button" className="nav-icon-pill" onClick={() => setActiveTool(null)}>
              <X size={14} />
            </button>
          </div>

          {!editing && (
            <Section title="Import / Export">
              <input type="file" multiple accept=".aero,.plan,.json,.txt,.waypoints,.wpl,.kml,.shp,.dbf" onChange={fileChange} />
              <div className="tool-row" style={{ flexWrap: 'wrap', gap: 6 }}>
                {type==='mission' && (['kml','shp'] as const).map(format=>
                  <button key={format} type="button" className="qgc-mini-btn" title={format === 'kml' ? 'Export waypoint geometry with name and ExtendedData attributes' : 'Export waypoint geometry (DBF stores ID and NAME only)'} onClick={()=>run(async()=>{
                    const losses = routeExportLosses(routeMeta ?? undefined, format);
                    if (format === 'shp' && losses.length && !confirm('SHP export format limits:\n' + losses.join('\n') + '\n\nContinue exporting SHP?'))
                      return;
                    const result=routeExport(draft.mission.items,terrain.config.homeM,format,routeMeta ?? undefined);
                    if(typeof result==='string')download('route.kml',result);
                    else saveBytes('route-shp.zip',result);
                    const attrNote = format === 'kml' && routeMeta && (routeMeta.name || Object.keys(routeMeta.attributes).length)
                      ? ' Preserved route name/attributes in KML.'
                      : format === 'shp' && routeMeta?.name
                        ? ' Wrote route name to DBF.'
                        : '';
                    return losses.length
                      ? 'Exported waypoint geometry. ' + losses.join(' ')
                      : 'Exported waypoint geometry only. Use a plan file for commands.' + attrNote;
                  })}>{format.toUpperCase()}</button>)}
                {['plan', 'wpl', 'json'].map((format) => (
                  <button
                    key={format}
                    type="button"
                    className="qgc-mini-btn"
                    onClick={() =>
                      run(async () => {
                        const r = await station('plans/export', {
                          format,
                          data: format === 'plan' ? bundle()
                            : type === 'mission' && draft.mission.plannedHomePosition
                              ? {...draft.mission, plannedHomePosition: bundle().settings.plannedHomePosition}
                              : draft[type],
                        });
                        download(type + '.' + format, r.text);
                      })
                    }
                  >
                    Save .{format}
                  </button>
                ))}
                <button
                  type="button"
                  className="qgc-mini-btn"
                  disabled={!id || busy}
                  onClick={() => run(async () => receive((await gcsApi.downloadMission(id!, type)).plan))}
                >
                  Download {type}
                </button>
                <button type="button" className="qgc-mini-btn" onClick={() => run(validate)}>
                  Validate
                </button>
                <button type="button" className="qgc-mini-btn" disabled={!canUpload} onClick={upload}>
                  Upload {type}
                </button>
              </div>
              {type === 'mission' && routeMeta && (
                <div style={{ fontSize: 10.5, color: 'var(--text-secondary)', marginTop: 6 }}>
                  <label className="qgc-pattern-field-row">
                    <span>Route name</span>
                    <input
                      type="text"
                      value={routeMeta.name ?? ''}
                      onChange={(e) =>
                        setRouteMeta({ ...routeMeta, name: e.target.value || undefined })
                      }
                      style={{ width: 140 }}
                    />
                  </label>
                  {Object.keys(routeMeta.attributes).length > 0 && (
                    <div style={{ marginTop: 2 }}>
                      KML attributes:{' '}
                      {Object.entries(routeMeta.attributes)
                        .map(([k, v]) => `${k}=${v}`)
                        .join(', ')}
                    </div>
                  )}
                  {routeMeta.losses.length > 0 && (
                    <div className="warning" style={{ marginTop: 2 }}>
                      {routeMeta.losses.join(' ')}
                    </div>
                  )}
                </div>
              )}
            </Section>
          )}

          {type === 'mission' && draft.pattern && (
            <Section title={'Editable ' + draft.pattern.shape}>
              {editing ? (
                <>
                  <p style={{ fontSize: 11 }}>
                    Editing source points. Preview the pattern, then regenerate to replace the route. Transfer is
                    paused.
                  </p>
                  <button
                    type="button"
                    className="qgc-mini-btn"
                    onClick={() => {
                      editSource(null);
                      pick(0);
                      show(null);
                    }}
                  >
                    Cancel pattern edit
                  </button>
                </>
              ) : (
                <div className="tool-row" style={{ flexWrap: 'wrap', gap: 6 }}>
                  <button type="button" className="qgc-mini-btn" onClick={openPattern}>
                    Edit pattern
                  </button>
                  <button
                    type="button"
                    className="qgc-mini-btn"
                    onClick={() =>
                      run(async () => {
                        const { text } = await station('plans/export', { format: 'plan', data: bundle() });
                        if (!draft.pattern) throw Error('No pattern selected.');
                        download(draft.pattern.shape + '.aero', packProject(text, draft.pattern, buildTerrainContext(terrain)));
                      })
                    }
                  >
                    Save .aero project
                  </button>
                </div>
              )}
            </Section>
          )}

          {!editing && type === 'mission' && items.length > 1 && (
            <Section title="Split & Merge Route">
              <button
                type="button"
                className="qgc-mini-btn"
                disabled={index === 0}
                onClick={() =>
                  run(async () => {
                    for (const [label, part] of [
                      ['before', items.slice(0, index)],
                      ['after', items.slice(index)],
                    ] as const) {
                      const r = await station('plans/export', {
                        format: 'json',
                        data: { type, items: part.map((p: MissionItem, seq: number) => ({ ...p, seq })) },
                      });
                      download(label + '.json', r.text);
                    }
                  })
                }
              >
                Export split before point {index + 1}
              </button>
              <label style={{ fontSize: 11 }}>
                Append mission JSON
                <input
                  type="file"
                  accept=".json"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file)
                      run(async () => {
                        const { data } = await station('plans/import', {
                          format: 'json',
                          text: await file.text(),
                          type,
                        });
                        if (data.type !== 'mission') throw Error('Choose a mission layer');
                        if (confirm('Append ' + data.items.length + ' points and connect the two routes?'))
                          replaceRoute([...items, ...data.items]);
                      });
                  }}
                />
              </label>
            </Section>
          )}

          {undo?.type === type && !editing && (
            <button
              type="button"
              className="qgc-mini-btn"
              onClick={() => {
                if (confirm('Restore the route from before generation and discard subsequent edits?')) {
                  update(undo.items, undo.pattern);
                  pick(0);
                  saveUndo(null);
                }
              }}
            >
              Undo route generation
            </button>
          )}

          {feedback}
        </div>
      )}

      {/* Tool Popover: Pattern Generator & Geometry Preview */}
      {activeTool === 'pattern' && (
        <div className={`glass-panel qgc-popover ${toolInFront ? 'is-front' : 'is-behind'}`}>
          <div className="qgc-popover-header">
            <h3>
              {shape === 'survey'
                ? 'Survey Grid'
                : shape === 'corridor'
                  ? 'Corridor Scan'
                  : shape === 'structure'
                    ? 'Structure Scan'
                    : shape === 'circular'
                      ? 'Circular Survey'
                      : 'Landing Pattern'}
            </h3>
            <button type="button" className="nav-icon-pill" onClick={() => setActiveTool(null)}>
              <X size={14} />
            </button>
          </div>

          <div className="qgc-pattern-type-row" role="tablist" aria-label="Pattern type">
            {(
              [
                ['survey', 'Survey'],
                ['corridor', 'Corridor'],
                ['structure', 'Structure'],
                ['landing', 'Landing'],
                ['circular', 'Circular'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                role="tab"
                aria-selected={shape === val}
                className={`qgc-pattern-type-btn ${shape === val ? 'active' : ''}`}
                onClick={() => {
                  choose(val);
                  show(null);
                  setRotateEntry(0);
                }}
              >
                {label}
              </button>
            ))}
          </div>

          {livePattern?.error && <div className="qgc-banner-info">{livePattern.error}</div>}

          <div className="mt-3">
            <div className="text-[11px] font-semibold text-slate-200">Points of interest</div>
            <div className="mt-1 flex flex-wrap items-center gap-1">
              <input aria-label="Point of interest name" placeholder="Name" value={poiName} onChange={(e) => setPoiName(e.target.value)} className="w-28" />
              <select aria-label="Point of interest category" value={poiCategory} onChange={(e) => setPoiCategory(e.target.value)}>
                {['mark', 'takeoff', 'landing', 'no-fly', 'photo', 'other'].map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
              <select aria-label="Point of interest elevation frame" value={poiElevationRef} onChange={(e) => setPoiElevationRef(e.target.value as 'amsl' | 'above-home' | 'terrain')}>
                <option value="above-home">Above home</option>
                <option value="amsl">AMSL</option>
                <option value="terrain">Above terrain</option>
              </select>
              <button type="button" disabled={!items.length || !poiName.trim()} onClick={() => {
                const target = items[index] ?? items[0]!;
                try {
                  const created = createPoi({
                    name: poiName.trim(),
                    latDeg: Number(target.latDeg),
                    lonDeg: Number(target.lonDeg),
                    category: poiCategory,
                    notes: '',
                    elevationRef: poiElevationRef,
                    elevationM: Number.isFinite(target.altM) ? Number(target.altM) : null,
                  });
                  savePois(addPoi(pois, created));
                  setPoiName('');
                  setPoiStatus(`Saved POI "${created.name}".`);
                } catch (err) {
                  setPoiStatus(err instanceof Error ? err.message : 'Invalid point of interest.');
                }
              }}>Save at {items[index] ? `point ${index + 1}` : 'first point'}</button>
              <button type="button" disabled={!pois.length} onClick={() => saveBytes('points-of-interest.json', new TextEncoder().encode(serializePois(pois)))}>Export</button>
              <label className="cursor-pointer">
                Import
                <input type="file" accept=".json,application/json" className="hidden" onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (!f) return;
                  f.text().then((t) => {
                    const r = deserializePois(t);
                    if (r.pois.length) savePois(r.pois);
                    if (r.errors.length)
                      setPoiStatus(`Imported ${r.pois.length} POI(s); skipped ${r.errors.length} invalid entr${r.errors.length === 1 ? 'y' : 'ies'}: ${r.errors[0]!.messages.join(' ')}`);
                    else if (r.pois.length)
                      setPoiStatus(`Imported ${r.pois.length} POI(s).`);
                    else
                      setPoiStatus('No valid points of interest found in file.');
                  }).catch((err) => setPoiStatus(err instanceof Error ? err.message : 'Failed to read POI file.'));
                }} />
              </label>
            </div>
            {poiStatus && <div className="mt-1 text-[10.5px] text-amber-300">{poiStatus}</div>}
            {pois.length > 0 && (
              <ul className="mt-1 space-y-0.5 text-[11px] text-slate-400">
                {pois.map((poi) => (
                  <li key={poi.id} className="flex flex-wrap items-center gap-1">
                    <span>{poi.name} ({poi.category}) {poi.latDeg.toFixed(5)}, {poi.lonDeg.toFixed(5)}{poi.elevationM != null ? ` · ${poi.elevationM}m ${poi.elevationRef}` : ''}</span>
                    <button type="button" disabled={type !== 'mission'} title={type !== 'mission' ? 'Switch to Mission to insert' : undefined} onClick={() => {
                      const hasElev = poi.elevationM != null && Number.isFinite(poi.elevationM);
                      const frame = hasElev ? poiElevationToFrame(poi.elevationRef) : 3;
                      const altM = hasElev ? poi.elevationM! : (Number(options.altitudeM) || 50);
                      const wp = { ...waypoint(poi.latDeg, poi.lonDeg, altM), frame, seq: draft.mission.items.length };
                      setDraft({ ...draft, mission: { ...draft.mission, items: [...draft.mission.items, wp] } });
                      setPoiStatus(`Inserted waypoint at "${poi.name}" (${altitudeLabel(frame)}).`);
                    }}>Insert waypoint</button>
                    <button type="button" disabled={type !== 'mission'} title={type !== 'mission' ? 'Switch to Mission to target with ROI' : 'Insert DO_SET_ROI_LOCATION (195) targeting this POI'} onClick={() => {
                      const hasElev = poi.elevationM != null && Number.isFinite(poi.elevationM);
                      const frame = hasElev ? poiElevationToFrame(poi.elevationRef) : 3;
                      const altM = hasElev ? poi.elevationM! : 0;
                      const roi = {
                        ...waypoint(poi.latDeg, poi.lonDeg, altM),
                        command: 195,
                        frame,
                        param1: 0,
                        param2: 0,
                        param3: 0,
                        param4: 0,
                        seq: draft.mission.items.length,
                      };
                      setDraft({ ...draft, mission: { ...draft.mission, items: [...draft.mission.items, roi] } });
                      setPoiStatus(`Added ROI targeting "${poi.name}" (${altitudeLabel(frame)}).`);
                    }}>Target (ROI)</button>
                    <button type="button" onClick={() => savePois(removePoi(pois, poi.id))}>Delete</button>
                    <button type="button" onClick={() => {
                      setEditingPoiId(poi.id);
                      setPoiEditError('');
                      setPoiDraft({ name: poi.name, category: poi.category, latDeg: String(poi.latDeg), lonDeg: String(poi.lonDeg), elevationRef: poi.elevationRef, elevationM: poi.elevationM == null ? '' : String(poi.elevationM), notes: poi.notes });
                    }}>Edit</button>
                    {editingPoiId === poi.id && (
                      <span className="flex flex-wrap items-center gap-1">
                        <input aria-label="Edit point of interest name" value={poiDraft.name} onChange={(e) => setPoiDraft({ ...poiDraft, name: e.target.value })} className="w-24" />
                        <select aria-label="Edit point of interest category" value={poiDraft.category} onChange={(e) => setPoiDraft({ ...poiDraft, category: e.target.value })}>
                          {['mark', 'takeoff', 'landing', 'no-fly', 'photo', 'other'].map((c) => <option key={c} value={c}>{c}</option>)}
                        </select>
                        <select aria-label="Edit elevation frame" value={poiDraft.elevationRef} onChange={(e) => setPoiDraft({ ...poiDraft, elevationRef: e.target.value as 'amsl' | 'above-home' | 'terrain' })}>
                          <option value="above-home">Above home</option>
                          <option value="amsl">AMSL</option>
                          <option value="terrain">Above terrain</option>
                        </select>
                        <input aria-label="Edit latitude" type="number" step="any" value={poiDraft.latDeg} onChange={(e) => setPoiDraft({ ...poiDraft, latDeg: e.target.value })} className="w-24" />
                        <input aria-label="Edit longitude" type="number" step="any" value={poiDraft.lonDeg} onChange={(e) => setPoiDraft({ ...poiDraft, lonDeg: e.target.value })} className="w-24" />
                        <input aria-label="Edit elevation metres" type="number" step="any" placeholder="Elevation m" value={poiDraft.elevationM} onChange={(e) => setPoiDraft({ ...poiDraft, elevationM: e.target.value })} className="w-24" />
                        <input aria-label="Edit notes" placeholder="Notes" value={poiDraft.notes} onChange={(e) => setPoiDraft({ ...poiDraft, notes: e.target.value })} className="w-28" />
                        <button type="button" onClick={() => {
                          try {
                            savePois(updatePoi(pois, poi.id, {
                              name: poiDraft.name.trim(),
                              category: poiDraft.category,
                              latDeg: Number(poiDraft.latDeg),
                              lonDeg: Number(poiDraft.lonDeg),
                              elevationRef: poiDraft.elevationRef,
                              elevationM: poiDraft.elevationM.trim() === '' ? null : Number(poiDraft.elevationM),
                              notes: poiDraft.notes,
                            }));
                            setEditingPoiId(null);
                            setPoiEditError('');
                          } catch (err) {
                            setPoiEditError(err instanceof Error ? err.message : 'Invalid point of interest');
                          }
                        }}>Save</button>
                        <button type="button" onClick={() => { setEditingPoiId(null); setPoiEditError(''); }}>Cancel</button>
                        {poiEditError && <span className="text-rose-300">{poiEditError}</span>}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="qgc-pattern-section">
            <span className="qgc-pattern-section-title">Camera &amp; Altitude</span>

            <label className="qgc-pattern-field-row">
              <span>{shape === 'structure' ? 'Top Altitude' : 'Altitude'}</span>
              <div className="qgc-input-suffix">
                <input
                  type="number"
                  min="1"
                  step="1"
                  value={options.altitudeM}
                  onChange={(e) => {
                    configure({ ...options, altitudeM: Number(e.target.value) });
                    show(null);
                  }}
                />
                <span>m</span>
              </div>
            </label>

            {shape !== 'landing' && (
              <>
                <label className="qgc-pattern-field-row">
                  <span>{shape === 'structure' ? 'Layer Height' : 'Spacing'}</span>
                  <div className="qgc-input-suffix">
                    <input
                      type="number"
                      min="1"
                      step="1"
                      value={options.spacingM}
                      onChange={(e) => {
                        configure({ ...options, spacingM: Number(e.target.value) });
                        show(null);
                      }}
                    />
                    <span>m</span>
                  </div>
                </label>

                <label className="qgc-pattern-field-row">
                  <span>Trigger Distance</span>
                  <div className="qgc-input-suffix">
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={advanced.triggerM}
                      onChange={(e) => {
                        adjust({ ...advanced, triggerM: Math.max(0, Number(e.target.value) || 0) });
                        show(null);
                      }}
                    />
                    <span>m</span>
                  </div>
                </label>
              </>
            )}
          </div>

          <div className="qgc-pattern-section">
            <span className="qgc-pattern-section-title">
              {shape === 'survey'
                ? 'Transects'
                : shape === 'corridor'
                  ? 'Corridor'
                  : shape === 'structure'
                    ? 'Scan Geometry'
                    : 'Approach'}
            </span>

            {(shape === 'survey' || shape === 'landing' || shape === 'circular') && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                <label className="qgc-pattern-field-row">
                  <span>{shape === 'landing' ? 'Heading' : shape === 'circular' ? 'Start Heading' : 'Angle'}</span>
                  <div className="qgc-input-suffix">
                    <input
                      type="number"
                      min="0"
                      max="359"
                      step="1"
                      value={options.headingDeg}
                      onChange={(e) => {
                        configure({ ...options, headingDeg: Number(e.target.value) });
                        show(null);
                      }}
                    />
                    <span>deg</span>
                  </div>
                </label>
                <input
                  type="range"
                  className="qgc-angle-slider"
                  min={0}
                  max={359}
                  step={1}
                  value={((Number(options.headingDeg) % 360) + 360) % 360}
                  onChange={(e) => {
                    configure({ ...options, headingDeg: Number(e.target.value) });
                    show(null);
                  }}
                />
              </div>
            )}

            {(shape === 'corridor' || shape === 'landing' || shape === 'circular') && (
              <label className="qgc-pattern-field-row">
                <span>
                  {shape === 'landing'
                    ? 'Approach Length'
                    : shape === 'circular'
                      ? 'Radius'
                      : 'Corridor Width'}
                </span>
                <div className="qgc-input-suffix">
                  <input
                    type="number"
                    min="2"
                    step="5"
                    value={options.widthM}
                    onChange={(e) => {
                      configure({ ...options, widthM: Number(e.target.value) });
                      show(null);
                    }}
                  />
                  <span>m</span>
                </div>
              </label>
            )}

            {shape === 'structure' && (
              <>
                <label className="qgc-pattern-field-row">
                  <span>Scan Distance</span>
                  <div className="qgc-input-suffix">
                    <input
                      type="number"
                      min="1"
                      step="1"
                      value={advanced.structureOffsetM}
                      onChange={(e) => {
                        adjust({ ...advanced, structureOffsetM: Math.max(1, Number(e.target.value) || 1) });
                        show(null);
                      }}
                    />
                    <span>m</span>
                  </div>
                </label>
                <label className="qgc-pattern-field-row">
                  <span>Bottom Alt</span>
                  <div className="qgc-input-suffix">
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={options.bottomM}
                      onChange={(e) => {
                        configure({ ...options, bottomM: Number(e.target.value) });
                        show(null);
                      }}
                    />
                    <span>m</span>
                  </div>
                </label>
              </>
            )}

            {(shape === 'survey' || shape === 'corridor') && (
              <label className="qgc-pattern-field-row">
                <span>Turnaround dist</span>
                <div className="qgc-input-suffix">
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={advanced.turnaroundM}
                    onChange={(e) => {
                      adjust({ ...advanced, turnaroundM: Math.max(0, Number(e.target.value) || 0) });
                      show(null);
                    }}
                  />
                  <span>m</span>
                </div>
              </label>
            )}

            {shape !== 'landing' && (
              <button
                type="button"
                className="qgc-mini-btn"
                style={{ width: '100%', padding: '6px 8px' }}
                disabled={!livePattern || livePattern.legs.length === 0}
                onClick={() => setRotateEntry((n) => n + 1)}
              >
                <RotateCw size={12} /> Rotate Entry Point
              </button>
            )}

            {shape === 'circular' && (
              <label className="qgc-pattern-check">
                Direction{' '}
                <select aria-label="Circular survey direction" value={circularDirection} onChange={(e) => setCircularDirection(e.target.value as 'cw' | 'ccw')}>
                  <option value="cw">Clockwise</option>
                  <option value="ccw">Counter-clockwise</option>
                </select>
              </label>
            )}

            {shape === 'survey' && (
              <label className="qgc-pattern-check">
                <input
                  type="checkbox"
                  checked={crossGrid}
                  onChange={(e) => setCrossGrid(e.target.checked)}
                />
                Refly at 90° offset (cross-grid)
              </label>
            )}

            {shape === 'landing' && (
              <label style={{ fontSize: 11 }}>
                <input type="checkbox" checked={vtol} onChange={(e) => setVertical(e.target.checked)} /> VTOL
                landing · Firmware{' '}
                <select value={family} disabled={!!controller} onChange={(e) => setFamily(e.target.value)}>
                  <option value="px4">PX4</option>
                  <option value="ardupilot">ArduPlane</option>
                </select>
                <p style={{ marginTop: 4, color: 'var(--text-muted)' }}>
                  Approach Length sets final approach distance.{' '}
                  {vtol
                    ? 'The approach stays level until vertical descent at the pad.'
                    : 'Landing terrain clearance tapers to zero on final.'}
                </p>
              </label>
            )}

            {shape === 'landing' && vtol && (
              <section style={{ fontSize: 11, display: 'flex', flexDirection: 'column', gap: 5 }}>
                <p>
                  {flags & 16
                    ? 'Fixed-wing orbit · ' + orbitRadiusM + ' m radius'
                    : flags & 65536
                      ? 'Early VTOL transition · review multicopter endurance'
                      : 'Direct approach'}
                </p>
                {!!(flags & 16) && (
                  <label>
                    Loiter height above home (m)
                    <input
                      type="number"
                      value={loiterM}
                      onChange={(e) => {
                        setLoiter(e.target.valueAsNumber);
                        show(null);
                      }}
                    />
                  </label>
                )}
                <label>
                  Staging leg before final (m)
                  <input
                    type="number"
                    min="0"
                    value={advanced.entryM ?? 0}
                    onChange={(e) => {
                      adjust({ ...advanced, entryM: e.target.valueAsNumber });
                      show(null);
                    }}
                  />
                </label>
                {id && (
                  <p>
                    {(() => {
                      try {
                        const r = transition(
                          family,
                          landingConfig?.limits,
                          options.headingDeg,
                          options.widthM,
                          advanced.windMS,
                          advanced.windFromDeg,
                        );
                        return (
                          'Estimated minimum ' +
                          fmt(r.required) +
                          ' m · margin ' +
                          fmt(r.margin) +
                          ' m · crosswind ' +
                          fmt(r.cross) +
                          ' m/s ' +
                          (r.timeout ? '· Check transition timeout' : '')
                        );
                      } catch (cause) {
                        const e = cause instanceof Error ? cause : new Error(String(cause));

                        return e.message;
                      }
                    })()}
                  </p>
                )}
              </section>
            )}

            {shape === 'landing' && family === 'ardupilot' && (
              <label style={{ fontSize: 11 }}>
                <input type="checkbox" checked={landMarker} onChange={(e) => setMarker(e.target.checked)} />{' '}
                Include LAND_START if RTL_AUTOLAND permits it
              </label>
            )}
          </div>

          {livePattern && !livePattern.error && (
            <div className="qgc-stats-card">
              <span className="qgc-pattern-section-title">Statistics</span>
              {shape !== 'landing' && (
                <div className="qgc-stats-row">
                  <span>{shape === 'structure' ? 'Footprint Area' : 'Survey Area'}</span>
                  <strong>
                    {Math.round(livePattern.areaSqM).toLocaleString()} m² (
                    {(livePattern.areaSqM / 10000).toFixed(2)} ha)
                  </strong>
                </div>
              )}
              {shape === 'structure' && livePattern.layers != null && (
                <div className="qgc-stats-row">
                  <span>Layers</span>
                  <strong>{livePattern.layers}</strong>
                </div>
              )}
              <div className="qgc-stats-row">
                <span>Path Length</span>
                <strong>{Math.round(livePattern.totalDistanceM).toLocaleString()} m</strong>
              </div>
              <div className="qgc-stats-row">
                <span>Est. Time</span>
                <strong>
                  {(() => {
                    const spd = Math.max(0.5, Number(options.speedMps) || 5);
                    const secs = Math.round(livePattern.totalDistanceM / spd);
                    const mm = Math.floor(secs / 60);
                    const ss = secs % 60;
                    return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
                  })()}
                </strong>
              </div>
              {shape !== 'landing' && (
                <>
                  <div className="qgc-stats-row">
                    <span>Photo Count</span>
                    <strong>{advanced.triggerM > 0 ? livePattern.photoCount : '—'}</strong>
                  </div>
                  <div className="qgc-stats-row">
                    <span>Photo Interval</span>
                    <strong>
                      {advanced.triggerM > 0
                        ? `${(advanced.triggerM / Math.max(0.5, Number(options.speedMps) || 5)).toFixed(1)} s`
                        : '—'}
                    </strong>
                  </div>
                  <div className="qgc-stats-row">
                    <span>Trigger Distance</span>
                    <strong>{advanced.triggerM > 0 ? `${advanced.triggerM} m` : 'Off'}</strong>
                  </div>
                  {shape === 'circular' && (() => {
                    const { sensorWidthMm: w, sensorHeightMm: h, focalLengthMm: f, imageWidthPx: px, sideOverlapPct: side, frontOverlapPct: front } = camera;
                    const alt = Number(options.altitudeM);
                    const camOk =
                      [w, h, f, px, alt].every((v) => Number.isFinite(v) && v > 0) &&
                      Number.isFinite(side) && side >= 0 && side < 100 &&
                      Number.isFinite(front) && front >= 0 && front < 100;
                    if (!camOk) {
                      return (
                        <div className="qgc-stats-row">
                          <span>Camera Coverage</span>
                          <strong>Enter camera specs</strong>
                        </div>
                      );
                    }
                    const sc = alt / f;
                    const fw = w * sc;
                    const fh = h * sc;
                    const actualSpacing = livePattern.vertices > 0 ? livePattern.totalDistanceM / livePattern.vertices : NaN;
                    const achievedOverlap = Number.isFinite(actualSpacing) && fh > 0 ? Math.max(0, (1 - actualSpacing / fh) * 100) : NaN;
                    return (
                      <>
                        <div className="qgc-stats-row">
                          <span>Ground Footprint</span>
                          <strong>{fmt(fw, 1)} × {fmt(fh, 1)} m</strong>
                        </div>
                        <div className="qgc-stats-row">
                          <span>GSD</span>
                          <strong>{fmt((100 * fw) / px, 2)} cm/px</strong>
                        </div>
                        <div className="qgc-stats-row">
                          <span>Along-track Overlap</span>
                          <strong>{Number.isFinite(achievedOverlap) ? `${fmt(achievedOverlap, 0)}%` : '—'}</strong>
                        </div>
                      </>
                    );
                  })()}
                </>
              )}
              {shape === 'landing' && (
                <div className="qgc-stats-row">
                  <span>Glide Angle</span>
                  <strong>
                    {((Math.atan2(Number(options.altitudeM) || 50, Math.max(1, Number(options.widthM) || 60)) * 180) / Math.PI).toFixed(1)}°
                  </strong>
                </div>
              )}
            </div>
          )}

          <div className="tool-row" style={{ flexWrap: 'wrap', gap: 6 }}>
            {type === 'mission' && (preview || (livePattern && !livePattern.error && livePattern.legs.length > 0)) && (
              <button
                type="button"
                className="btn-primary"
                style={{ padding: '6px 12px', fontSize: 11, flex: 1 }}
                disabled={busy}
                onClick={() => {
                  const target = preview ?? livePattern;
                  if (!target) return;
                  if (
                    confirm(
                      target.kind === 'landing'
                        ? 'Replace the last point with the landing approach and touchdown? Earlier mission items will be preserved.'
                        : 'Replace the draft with the generated pattern flight path? Inspect all turns, boundaries and terrain.',
                    )
                  )
                    run(() => {
                      const next = patternCommands(target, {
                        ...advanced,
                        family,
                        vtol,
                        landMarker,
                        loiterM: flags & 16 ? loiterM : 0,
                      });
                      replaceRoute(target.kind === 'landing' ? [...items.slice(0, -1), ...next] : next, {
                        shape: target.kind,
                        options,
                        advanced,
                        camera,
                        points: items,
                        family,
                        vtol,
                        landMarker,
                        ...(target.kind === 'circular' ? { direction: circularDirection } : {}),
                      });
                      setTerrain((old: Fields) => ({ ...old, speed: options.speedMps }));
                    });
                }}
              >
                {editing ? 'Regenerate route' : 'Apply to mission'}
              </button>
            )}
            <button
              type="button"
              className="qgc-mini-btn"
              disabled={busy || !items.length}
              onClick={pattern}
            >
              Verify preview
            </button>
            {preview && (
              <button type="button" className="qgc-mini-btn" onClick={() => show(null)}>
                Clear preview
              </button>
            )}
          </div>

          <details className="qgc-pattern-details">
            <summary>Flight &amp; camera specs</summary>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <label className="qgc-pattern-field-row">
                <span>Cruise Speed</span>
                <div className="qgc-input-suffix">
                  <input
                    type="number"
                    min="0.5"
                    step="0.5"
                    value={options.speedMps}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      configure({ ...options, speedMps: val });
                      setTerrain((old: Fields) => ({ ...old, speed: val }));
                      show(null);
                    }}
                  />
                  <span>m/s</span>
                </div>
              </label>
              <label className="qgc-pattern-field-row">
                <span>Avg. Current</span>
                <div className="qgc-input-suffix">
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    value={options.averageCurrentA}
                    onChange={(e) => {
                      configure({ ...options, averageCurrentA: Number(e.target.value) });
                      show(null);
                    }}
                  />
                  <span>A</span>
                </div>
              </label>
              <PatternTools
                camera={camera}
                adjust={setCamera}
                shape={shape}
                options={options}
                load={(kind: any, values: Fields) => {
                  configure(values);
                  choose(kind);
                  show(null);
                  setTerrain((old: Fields) => ({ ...old, speed: values.speedMps }));
                }}
                applyTrigger={(triggerM: number) => {
                  adjust({ ...advanced, triggerM });
                  show(null);
                }}
              />
            </div>
          </details>

          {preview && (
            <p style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}>
              Verified preview: {preview.vertices} vertices · {fmt(preview.horizontalLegDistanceM)} m
            </p>
          )}

          {feedback}
        </div>
      )}

      {/* Tool Popover: Elevation & Terrain Following */}
      {activeTool === 'terrain' && (
        <div className={`glass-panel qgc-popover ${toolInFront ? 'is-front' : 'is-behind'}`}>
          <div className="qgc-popover-header">
            <h3>Elevation &amp; Terrain Following</h3>
            <button type="button" className="nav-icon-pill" onClick={() => setActiveTool(null)}>
              <X size={14} />
            </button>
          </div>
          <Terrain
            homeCoords={homeCoords}
            controllerHome={controllerHome}
            state={terrain}
            change={setTerrain}
            profile={profile}
            items={items}
            apply={replaceRoute}
            speed={options.speedMps}
          />
          {feedback}
        </div>
      )}

      {/* Right Floating Mission Command List & Inline Command Editor (only when Waypoint menu is active) */}
      {addMode && (
        <aside
          className={`glass-panel qgc-mission-panel ${waypointInFront ? 'is-front' : 'is-behind'}`}
          aria-label="Mission Command List"
        >
          <div className="qgc-mission-panel-top">
            <div className="qgc-layer-tabs" role="tablist">
              {types.map((t) => (
                <button
                  key={t}
                  type="button"
                  disabled={!!editing}
                  aria-pressed={type === t}
                  className={`qgc-layer-tab ${type === t ? 'active' : ''}`}
                  onClick={() => {
                    place(false);
                    switchType(t);
                    pick(0);
                    show(null);
                  }}
                >
                  <span>{t.charAt(0).toUpperCase() + t.slice(1)}</span>
                  <span className="tabular" style={{ opacity: 0.78, fontSize: 10 }}>
                    {draft[t].items.length}
                  </span>
                </button>
              ))}
            </div>

            {blocked && (
              <div className="qgc-banner-warn">
                Upload blocked · {revalidationMessage || profile.error || (!homeGate.ok ? homeGate.message : 'Terrain clearance or vertical rates outside limits')}
              </div>
            )}

            {editing && (
              <div className="qgc-banner-info">
                Editing {draft.pattern?.shape} source points. Open <strong>Pattern</strong> to regenerate or{' '}
                <strong>File</strong> to cancel.
              </div>
            )}
          </div>

          <div className="qgc-command-list">
            {wingLanding && (
              <div className="qgc-cmd-card tools" style={{ padding: 10 }}>
                <label>
                  <input
                    type="checkbox"
                    checked={!!limits}
                    onChange={(e) =>
                      setEnvelope(
                        e.target.checked
                          ? {
                              key: envelopeKey,
                              values: { maxTailwindMps: NaN, maxCrosswindMps: NaN, reserveM: 0 },
                            }
                          : null,
                      )
                    }
                  />{' '}
                  Check aircraft landing limits
                </label>
                {limits && (
                  <>
                    <FieldEditor
                      values={{ windMS: advanced.windMS, windFromDeg: advanced.windFromDeg }}
                      titles={{ windMS: 'Wind speed (m/s)', windFromDeg: 'Wind from (°)' }}
                      change={(v: any) => adjust({ ...advanced, ...v })}
                    />
                    <FieldEditor
                      values={limits}
                      titles={{
                        maxTailwindMps: 'Max tailwind (m/s)',
                        maxCrosswindMps: 'Max crosswind (m/s)',
                        reserveM: 'Reserve (m)',
                      }}
                      change={(values: Fields) => setEnvelope({ key: envelopeKey, values })}
                    />
                    <small>Use the aircraft manual. Limits apply to validation and upload in this tab only.</small>
                  </>
                )}
              </div>
            )}
            {/* Planned Home / Mission Start Row */}
            {type === 'mission' && (
              <div className={`qgc-cmd-card ${homeExpanded ? 'selected' : ''}`}>
                <button type="button" className="qgc-cmd-header" onClick={() => setHomeExpanded((v) => !v)}>
                  <div className="qgc-cmd-left">
                    <span className="qgc-seq-badge home">P</span>
                    <span className="qgc-cmd-name">Mission Start</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                    <span className="qgc-cmd-alt tabular">{options.altitudeM} m</span>
                    {homeExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                  </div>
                </button>

                {homeExpanded && (
                  <div className="qgc-cmd-editor">
                    <div className="qgc-editor-grid">
                      <div className="qgc-editor-row">
                        <label>Default Altitude</label>
                        <div className="qgc-input-suffix tabular">
                          <input
                            type="number"
                            value={options.altitudeM}
                            onChange={(e) => configure({ ...options, altitudeM: e.target.valueAsNumber || 0 })}
                          />
                          <span>m</span>
                        </div>
                      </div>
                      <div className="qgc-editor-row">
                        <label>Cruise Speed</label>
                        <div className="qgc-input-suffix tabular">
                          <input
                            type="number"
                            value={options.speedMps}
                            onChange={(e) => {
                              const s = e.target.valueAsNumber || 0;
                              configure({ ...options, speedMps: s });
                              setTerrain((old: Fields) => ({ ...old, speed: s }));
                            }}
                          />
                          <span>m/s</span>
                        </div>
                      </div>
                    </div>

                    <div className="qgc-editor-row">
                      <label>Planned Home Coordinates</label>
                      <div style={{ fontSize: 10.5, color: 'var(--text-secondary)' }} className="tabular">
                        {homeCoords[0].toFixed(5)}, {homeCoords[1].toFixed(5)}
                      </div>
                    </div>

                    <div className="tool-row" style={{ flexWrap: 'wrap', gap: 6 }}>
                      <button
                        type="button"
                        className="qgc-mini-btn"
                        aria-pressed={placing}
                        onClick={() => place(!placing)}
                      >
                        <Home size={11} /> {placing ? 'Cancel Placement' : 'Place Home'}
                      </button>
                      <button
                        type="button"
                        className="qgc-mini-btn"
                        onClick={() =>
                          run(() => {
                            const [a, b] = transitProfile(
                              items,
                              homeCoords,
                              terrain.tiles,
                              terrain.config,
                              options.speedMps,
                            );
                            if (
                              terrain.buildings &&
                              [a, b].some(
                                (path) =>
                                  checkBuildings(
                                    path.samples,
                                    terrain.buildings,
                                    terrain.config.clearanceM,
                                    false,
                                    terrain.config.obstacleBufferM,
                                  ).length,
                              )
                            )
                              throw Error('Obstacle clearance conflict on outbound or return transit.');
                            return (
                              'Outbound / return min clearance ' +
                              fmt(a.min) +
                              ' / ' +
                              fmt(b.min) +
                              ' m · Vertical-rate violations ' +
                              a.excess +
                              ' / ' +
                              b.excess
                            );
                          })
                        }
                      >
                        Check Transit
                      </button>
                    </div>

                    <details style={{ fontSize: 10.5 }}>
                      <summary style={{ cursor: 'pointer', color: 'var(--text-secondary)' }}>
                        Advanced wind &amp; performance
                      </summary>
                      <div style={{ marginTop: 6 }}>
                        <FieldEditor
                          values={advanced}
                          change={(v: any) => {
                            adjust(v);
                            show(null);
                          }}
                        />
                        <p style={{ marginTop: 4, color: 'var(--text-muted)' }}>
                          {performance?.blocked
                            ? 'Wind exceeds track capability'
                            : performance && performance.seconds !== undefined
                              ? 'Straight legs ' +
                                fmt(performance.seconds / 60) +
                                ' min · turn radius ' +
                                fmt(performance.radius) +
                                ' m'
                              : ''}
                        </p>
                      </div>
                    </details>
                  </div>
                )}
              </div>
            )}

            {/* Waypoint / Item Rows */}
            {items.length === 0 ? (
              <div className="qgc-empty-state">
                {addMode
                  ? `Click anywhere on the map to add your first ${type} point.`
                  : 'Enable Waypoint mode on the left toolbar to add points.'}
              </div>
            ) : (
              items.map((p: Fields, i: number) => {
                const selected = !homeExpanded && i === index;
                const cmdLabel = commands[p.command] || `Cmd ${p.command}`;
                return (
                  <div key={i} className={`qgc-cmd-card ${selected ? 'selected' : ''}`}>
                    <button
                      type="button"
                      className="qgc-cmd-header"
                      onClick={() => {
                        setHomeExpanded(false);
                        pick(i);
                        focus(p);
                        move({ x: 0, y: 0 });
                      }}
                    >
                      <div className="qgc-cmd-left">
                        <span className="qgc-seq-badge">{i + 1}</span>
                        <span className="qgc-cmd-name">{cmdLabel}</span>
                      </div>
                      <span className="qgc-cmd-alt tabular">
                        {type === 'fence'
                          ? p.command >= 5003
                            ? `${p.param1 || 0}m`
                            : 'Vertex'
                          : `${fmt(p.altM, 0)}m ${altitudeLabel(p.frame)}`}
                      </span>
                    </button>

                    {selected && (
                      <div className="qgc-cmd-editor">
                        <div className="qgc-editor-row">
                          <label>Command</label>
                          <select
                            aria-label="Command"
                            value={p.command}
                            onChange={(e) => edit(i, { command: Number(e.target.value) })}
                          >
                            {Object.entries(commands)
                              .filter(([c]) =>
                                type === 'mission'
                                  ? +c < 5000
                                  : type === 'rally'
                                    ? +c === 5100
                                    : +c >= 5001 && +c <= 5004,
                              )
                              .map(([c, title]) => (
                                <option value={c} key={c}>
                                  {title} ({c})
                                </option>
                              ))}
                            {!commands[p.command] && <option value={p.command}>Command {p.command}</option>}
                          </select>
                        </div>

                        {type === 'mission' && (
                          <div className="qgc-editor-row">
                            <label>Frame</label>
                            <select
                              aria-label="Altitude Frame"
                              value={Number(p.frame ?? 3)}
                              onChange={(e) => edit(i, { frame: Number(e.target.value) })}
                            >
                              <option value={3}>Above home (3)</option>
                              <option value={6}>Above home INT (6)</option>
                              <option value={0}>AMSL (0)</option>
                              <option value={5}>AMSL INT (5)</option>
                              <option value={10}>Above terrain (10)</option>
                              <option value={11}>Above terrain INT (11)</option>
                              {MISSION_FRAME_COMMANDS.has(Number(p.command)) && (
                                <option value={2}>Command / mission (2)</option>
                              )}
                              {![0, 2, 3, 5, 6, 10, 11].includes(Number(p.frame ?? 3)) && (
                                <option value={Number(p.frame)}>Frame {p.frame}</option>
                              )}
                            </select>
                          </div>
                        )}

                        <div className="qgc-editor-grid">
                          <div className="qgc-editor-row">
                            <label>Altitude ({altitudeLabel(p.frame)})</label>
                            <div className="qgc-input-suffix tabular">
                              <input
                                type="number"
                                step="any"
                                value={Number.isFinite(p.altM) ? p.altM : 0}
                                onChange={(e) => edit(i, { altM: e.target.valueAsNumber })}
                              />
                              <span>m</span>
                            </div>
                          </div>

                          <div className="qgc-editor-row">
                            <label>{type === 'fence' ? 'Param 1' : (getCommandMeta(Number(p.command))?.params.find((s) => s.index === 1)?.name ?? 'Hold / P1')}</label>
                            <div className="qgc-input-suffix tabular">
                              <input
                                type="number"
                                step="any"
                                value={Number.isFinite(p.param1) ? p.param1 : 0}
                                onChange={(e) => edit(i, { param1: e.target.valueAsNumber })}
                              />
                              <span>{getCommandMeta(Number(p.command))?.params.find((s) => s.index === 1)?.unit ?? (type === 'mission' ? 's' : '')}</span>
                            </div>
                          </div>
                        </div>

                        <div className="qgc-editor-grid">
                          <div className="qgc-editor-row">
                            <label>Latitude</label>
                            <div className="qgc-input-suffix tabular">
                              <input
                                type="number"
                                step="any"
                                value={Number.isFinite(p.latDeg) ? Number(p.latDeg.toFixed(6)) : 0}
                                onChange={(e) => edit(i, { latDeg: e.target.valueAsNumber })}
                              />
                            </div>
                          </div>
                          <div className="qgc-editor-row">
                            <label>Longitude</label>
                            <div className="qgc-input-suffix tabular">
                              <input
                                type="number"
                                step="any"
                                value={Number.isFinite(p.lonDeg) ? Number(p.lonDeg.toFixed(6)) : 0}
                                onChange={(e) => edit(i, { lonDeg: e.target.valueAsNumber })}
                              />
                            </div>
                          </div>
                        </div>

                        {!getCommandMeta(Number(p.command))?.params.some((s) => s.index === 4) && (
                        <div className="qgc-editor-row">
                          <label>Yaw / Param 4 (empty = auto)</label>
                          <div className="qgc-input-suffix tabular">
                            <input
                              type="number"
                              step="any"
                              value={p.param4 ?? ''}
                              placeholder="Auto"
                              onChange={(e) =>
                                edit(i, { param4: e.target.value === '' ? null : Number(e.target.value) })
                              }
                            />
                            <span>deg</span>
                          </div>
                        </div>
                        )}

                        {(() => {
                          // Spec-labelled editors for param2/param3/param4
                          // (tasks 065/067/068): servo/relay channel, value
                          // and timing; conditional delay/distance/yaw/speed
                          // fields; jump repeat count. Ranges come from the
                          // command metadata; validation messages below remain
                          // the enforcement point.
                          const meta = getCommandMeta(Number(p.command));
                          if (!meta) return null;
                          const specs = meta.params.filter((s) => s.index === 2 || s.index === 3 || s.index === 4);
                          if (!specs.length) return null;
                          return (
                            <div className="qgc-editor-grid">
                              {specs.map((spec) => {
                                const key = ('param' + spec.index) as 'param2' | 'param3' | 'param4';
                                const range = spec.min !== undefined || spec.max !== undefined
                                  ? ` (${spec.min ?? '−∞'}…${spec.max ?? '∞'})`
                                  : '';
                                return (
                                  <div className="qgc-editor-row" key={spec.index}>
                                    <label>{spec.name}{range}</label>
                                    <div className="qgc-input-suffix tabular">
                                      <input
                                        type="number"
                                        step={spec.integer ? 1 : 'any'}
                                        placeholder={spec.index === 4 && !spec.required ? 'Auto' : undefined}
                                        value={
                                          spec.index === 4 && p[key] == null && !spec.required
                                            ? ''
                                            : Number.isFinite(p[key])
                                              ? p[key]
                                              : 0
                                        }
                                        onChange={(e) => {
                                          if (spec.index === 4 && !spec.required && e.target.value === '')
                                            edit(i, { [key]: null });
                                          else edit(i, { [key]: e.target.valueAsNumber });
                                        }}
                                      />
                                      {spec.unit && <span>{spec.unit}</span>}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          );
                        })()}

                        {(() => {
                          const meta = getCommandMeta(Number(p.command));
                          const itemForValidation = {
                            command: Number(p.command), frame: Number(p.frame ?? 0),
                            param1: p.param1 == null ? undefined : Number(p.param1),
                            param2: p.param2 == null ? undefined : Number(p.param2),
                            param3: p.param3 == null ? undefined : Number(p.param3),
                            param4: p.param4 == null ? undefined : Number(p.param4),
                            param7: Number(p.command) === 113 ? Number(p.altM) : undefined,
                            latDeg: Number(p.latDeg ?? 0), lonDeg: Number(p.lonDeg ?? 0), altM: Number(p.altM ?? 0),
                          } as never;
                          const validation = validateMissionCommand(itemForValidation, commandContext);
                          const conditional = isConditionalCommand(Number(p.command)) ? validateConditionalItem(itemForValidation, i) : null;
                          const hasJump = type === 'mission' && items.some((it: Fields) => Number(it.command) === 177);
                          let trace: ReturnType<typeof simulateExecutionOrder> | null = null;
                          if (hasJump) { try { trace = simulateExecutionOrder(items as never); } catch { trace = null; } }
                          return (
                            <>
                              {meta && <div className="text-[11px] text-slate-400">{meta.description}</div>}
                              {!meta && <div className="text-[11px] text-amber-300">Command {p.command} is not in the known metadata set; it is preserved verbatim and not interpreted.</div>}
                              {validation.errors.map((e) => (<div key={e.code + e.message} className="text-[11px] text-rose-300">{e.message}</div>))}
                              {validation.warnings.map((e) => (<div key={e.code + e.message} className="text-[11px] text-amber-300">{e.message}</div>))}
                              {conditional?.errors.map((e) => (<div key={e.code + e.message} className="text-[11px] text-rose-300">{e.message}</div>))}
                              {conditional?.warnings.map((e) => (<div key={e.code + e.message} className="text-[11px] text-amber-300">{e.message}</div>))}
                              {trace && (
                                <div className="text-[11px] text-slate-400">
                                  Execution order: {trace.sequence.slice(0, 40).map((s) => s + 1).join(' → ')}{trace.sequence.length > 40 ? ' …' : ''}
                                  {!trace.terminated && ` (${trace.reason === 'bounded' ? 'bounded simulation' : 'invalid jump target'})`}
                                </div>
                              )}
                            </>
                          );
                        })()}

                        <button
                          type="button"
                          className="qgc-mini-btn"
                          style={{ justifyContent: 'space-between', background: 'transparent' }}
                          onClick={() => setShowAdvancedCmd((v) => !v)}
                        >
                          <span>All parameters</span>
                          {showAdvancedCmd ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                        </button>

                        {showAdvancedCmd && (
                          <FieldEditor
                            values={Object.fromEntries(
                              Object.entries(p).filter(
                                ([k, v]) =>
                                  !['seq', 'command', 'param4', 'altM', 'latDeg', 'lonDeg', 'param1'].includes(
                                    k,
                                  ) && v != null,
                              ),
                            )}
                            change={(v: any) => edit(i, v)}
                          />
                        )}

                        <div className="qgc-cmd-actions">
                          <div style={{ display: 'flex', gap: 4 }}>
                            <button
                              type="button"
                              className="qgc-mini-btn"
                              disabled={i === 0}
                              onClick={() => moveItem(i, -1)}
                              title="Move Up"
                            >
                              <ArrowUp size={12} />
                            </button>
                            <button
                              type="button"
                              className="qgc-mini-btn"
                              disabled={i === items.length - 1}
                              onClick={() => moveItem(i, 1)}
                              title="Move Down"
                            >
                              <ArrowDown size={12} />
                            </button>
                          </div>

                          <button
                            type="button"
                            className="qgc-mini-btn danger"
                            onClick={() => {
                              update(type === 'mission' ? (remapOnRemove(items, i).filter((_, j: number) => j !== i) as MissionItem[]) : items.filter((_, j: number) => j !== i));
                              pick(Math.max(0, i - 1));
                            }}
                          >
                            <Trash2 size={12} /> Delete
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          <div className="qgc-panel-footer">
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                fontSize: 10.5,
                color: 'var(--text-muted)',
              }}
            >
              <span>{addMode ? 'Click map to add · Drag to move' : 'Select & drag markers'}</span>
              {items.length > 0 && (
                <button
                  type="button"
                  className="qgc-mini-btn danger"
                  onClick={() => {
                    if (confirm('Clear this local draft layer?')) {
                      update([]);
                      pick(0);
                    }
                  }}
                >
                  Clear
                </button>
              )}
            </div>
            {!activeTool && feedback}
          </div>
        </aside>
      )}

      {/* Bottom-Left Floating Terrain / Planned Altitude Profile Card */}
      <div className="glass-panel qgc-altitude-card tabular" aria-label="Terrain Altitude Profile">
        <div className="qgc-altitude-header">
          <span>
            Terrain Altitude ·{' '}
            <strong>{items.length > 0 ? `${fmt(low, 0)}–${fmt(high, 0)} m` : 'No items'}</strong>
            {altitudeChartWarning && (
              <span style={{ fontSize: 9.5, marginLeft: 6, color: 'var(--text-muted)' }}>
                ({altitudeChartWarning})
              </span>
            )}
          </span>
          <button
            type="button"
            className="qgc-mini-btn"
            style={{ padding: '2px 6px', fontSize: 9.5 }}
            onClick={() => toggleTool('terrain')}
          >
            <Mountain size={10} /> Edit
          </button>
        </div>

        <svg width="100%" height="56" viewBox="0 0 286 56">
          <line x1="12" y1="46" x2="274" y2="46" stroke="var(--chart-grid)" strokeWidth="1" />
          <line
            x1="12"
            y1="12"
            x2="274"
            y2="12"
            stroke="var(--chart-grid-v)"
            strokeWidth="0.8"
            strokeDasharray="3 3"
          />
          {altitudes.length > 1 ? (
            <>
              <polyline
                fill="none"
                stroke="#F59E0B"
                strokeWidth="1.8"
                strokeLinejoin="round"
                points={altitudes
                  .map((a, i) => {
                    const x = 16 + (i * 254) / (altitudes.length - 1);
                    const y = 44 - (30 * (a - low)) / (high - low || 1);
                    return `${x.toFixed(1)},${y.toFixed(1)}`;
                  })
                  .join(' ')}
              />
              {altitudes.map((a, i) => {
                const x = 16 + (i * 254) / (altitudes.length - 1);
                const y = 44 - (30 * (a - low)) / (high - low || 1);
                const isHome = i === 0;
                const isSel = !homeExpanded && i - 1 === index;
                return (
                  <g key={i}>
                    <circle
                      cx={x}
                      cy={y}
                      r={isSel ? 5.5 : 4.2}
                      fill={isHome ? '#EA580C' : isSel ? '#4ADE80' : '#3B82F6'}
                      stroke="#111318"
                      strokeWidth="1"
                    />
                    <text x={x} y={54} textAnchor="middle" fill="var(--text-muted)" fontSize="7.5">
                      {isHome ? 'P' : i}
                    </text>
                  </g>
                );
              })}
            </>
          ) : (
            <text x="143" y="32" textAnchor="middle" fill="var(--text-muted)" fontSize="9.5">
              Add waypoints to preview elevation profile
            </text>
          )}
        </svg>
      </div>
    </div>
  );
}

export { empty as emptyPlan };
