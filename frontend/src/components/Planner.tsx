import {saveBytes} from '../api/browserFiles.ts';
import {readKml,readShp,routeDraft,routeExport} from '../planning/routeFiles.ts';
import { altitudeLabel } from '../planning/altitudeFrame.ts';
import type { Fields } from '../contracts.ts';
import type { Vehicle } from '../contracts.ts';
import { MissionMetrics } from './MissionMetrics.tsx';
import { types, empty, type MissionDraft, type MissionType, type MissionItem } from '../planning/mission.ts';
import { landingPlan, checkFinal, transition, fixedWingFinal } from '../planning/vtol.ts';
import { checkBuildings } from '../planning/obstacles.ts';
import { packProject, unpackProject } from '../planning/project.ts';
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
import { terrainProfile } from '../planning/terrain.ts';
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
  18: 'Loiter turns',
  82: 'Spline waypoint',
  178: 'Change speed',
  195: 'ROI location',
  205: 'Mount control',
  31: 'Loiter to altitude',
  189: 'Land sequence start',
  17: 'Loiter',
  19: 'Timed loiter',
  20: 'Return',
  21: 'Land',
  84: 'VTOL takeoff',
  85: 'VTOL land',
  22: 'Takeoff',
  201: 'ROI',
  206: 'Camera trigger distance',
  5001: 'Inclusion boundary',
  5002: 'Exclusion boundary',
  5003: 'Inclusion circle',
  5004: 'Exclusion circle',
  5100: 'Rally',
};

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
  const [preview, show] = useState<Fields | null>(null);
  const [crossGrid, setCrossGrid] = useState(false);
  const [rotateEntry, setRotateEntry] = useState(0);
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
      const hits = checkBuildings(
        result.samples,
        terrain.buildings,
        terrain.config.clearanceM,
        draft.mission.items.at(-1)?.command === 85,
        terrain.config.obstacleBufferM,
      );
      hits.sort((a, b) => a.distance - b.distance);
      return {
        ...result,
        hits,
        pass: result.pass && !hits.length,
        error: hits.length
          ? 'Obstacle clearance conflict near ' +
            Math.round(hits[0]!.distance) +
            ' m along route. ' +
            (hits[0]!.height === null
              ? 'Height unknown.'
              : 'Estimated roof clearance ' + fmt(hits[0]!.clearance) + ' m.')
          : null,
      };
    } catch (cause) {
      const e = cause instanceof Error ? cause : new Error(String(cause));

      return { error: e.message };
    }
  }, [draft.mission.items, terrain, options.speedMps, orbitRadiusM]);

  const blocked = type === 'mission' && (terrain.enabled || terrain.buildings) && !profile.pass;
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
    update(next);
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
    if (blocked) throw Error(profile.error || 'Draft fails the sampled clearance or vertical-rate limits.');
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
      setTerrain((old: Fields) => ({
        ...old,
        origin: null,
        config: { ...old.config, homeM: importedHome?.[2] ?? NaN },
      }));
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
          : await station('plans/pattern', { kind: shape, ...spec[shape as keyof typeof spec] }),
      );
    });

  const upload = () =>
    run(async () => {
      const plan = transferPlan();
      const report = await validate(plan);
      if (
        type === 'mission' &&
        terrain.buildings &&
        (!Number.isFinite(controllerHome?.altM) || Math.abs(controllerHome!.altM - terrain.config.homeM) > 0.01)
      )
        throw Error('Match planned home to the current controller elevation and recheck buildings.');
      if (
        type === 'mission' &&
        terrain.enabled &&
        controllerHome &&
        (!Number.isFinite(controllerHome.altM) ||
          (profile.landing
            ? Math.abs(controllerHome!.altM - terrain.config.homeM) > 0.5
            : profile.min + controllerHome.altM - terrain.config.homeM < terrain.config.clearanceM - 1e-6))
      )
        throw Error(
          'Controller home elevation does not support the requested clearance. Reconcile the elevations and recheck.',
        );
      if (
        items.some(
          (p: Fields) =>
            !commands[p.command] || (![0, 3, 5, 6].includes(p.frame) && !([20, 178, 189, 205, 206].includes(p.command) && p.frame === 2)),
        )
      )
        throw Error('Unsupported command or terrain frame. Review in a compatible planner.');
      if (
        !confirm(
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
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file)
      run(async () => {
        if (/\.(kml|shp)$/i.test(file.name)) {
          if (file.size > 8*1024*1024) throw Error('Split the geometry into smaller files.');
          const points = /\.shp$/i.test(file.name) ? readShp(await file.arrayBuffer()) : readKml(await file.text());
          const route = routeDraft(points,options.altitudeM);
          if (confirm('Import ' + points.length + ' WGS84 waypoints? Confirm longitude/latitude in degrees and absolute heights in metres. 2D points use ' + options.altitudeM + ' m above home. Only geometry is imported.'))
            receive(route);
          return;
        }
        if (file.name.toLowerCase().endsWith('.aero')) {
          if (file.size > 12 * 1024 * 1024) throw Error('Project exceeds 12 MB');
          receive(await unpackProject(await file.text(), station));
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
        const { data } = await station('plans/import', { format, text, type, firstRow });
        receive(data);
      });
  };

  const canUpload =
    !busy &&
    !blocked &&
    !preview &&
    !!controller?.identity.trusted &&
    controller?.armed === false &&
    items.length > 0;

  const altitudes = items.length ? [0, ...items.map((p: Fields) => p.altM ?? 0)] : [0];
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
              <input type="file" accept=".aero,.plan,.json,.txt,.waypoints,.wpl,.kml,.shp" onChange={fileChange} />
              <div className="tool-row" style={{ flexWrap: 'wrap', gap: 6 }}>
                {type==='mission' && (['kml','shp'] as const).map(format=>
                  <button key={format} className="qgc-mini-btn" title="Export waypoint geometry only" onClick={()=>run(async()=>{
                    const result=routeExport(draft.mission.items,terrain.config.homeM,format);
                    if(typeof result==='string')download('route.kml',result);
                    else saveBytes('route-shp.zip',result);
                    return 'Exported waypoint geometry only. Use a plan file for commands.';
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
                        download(draft.pattern.shape + '.aero', packProject(text, draft.pattern));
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

            {(shape === 'survey' || shape === 'landing') && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                <label className="qgc-pattern-field-row">
                  <span>{shape === 'landing' ? 'Heading' : 'Angle'}</span>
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

            {(shape === 'corridor' || shape === 'landing') && (
              <label className="qgc-pattern-field-row">
                <span>{shape === 'landing' ? 'Approach Length' : 'Corridor Width'}</span>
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
                Upload blocked · {profile.error || 'Terrain clearance or vertical rates outside limits'}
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
                            <label>{type === 'fence' ? 'Param 1' : 'Hold / P1'}</label>
                            <div className="qgc-input-suffix tabular">
                              <input
                                type="number"
                                step="any"
                                value={Number.isFinite(p.param1) ? p.param1 : 0}
                                onChange={(e) => edit(i, { param1: e.target.valueAsNumber })}
                              />
                              <span>{type === 'mission' ? 's' : ''}</span>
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
                              update(items.filter((_, j: number) => j !== i));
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
