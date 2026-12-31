// Clean-room QGroundControl .plan JSON import/export for the SINGLE-pattern
// scope: SimpleItem mission items, rally points and home position only.
// Complex items (Survey/StructureScan/CorridorScan/...) are reported in
// `unsupported`, never converted or fabricated.
import type { MissionItem } from './mission.ts';

export interface QgcGeoFence {
  circles: unknown[];
  polygons: unknown[];
  enable: boolean;
  maxAltitude: number;
}

export interface QgcSimpleItem {
  type: 'SimpleItem';
  command: number;
  frame: number;
  autoContinue: boolean;
  params: [number, number, number, number, number, number, number];
  AMSLAltAboveTerrain: number | null;
  Altitude: number;
  AltitudeMode: number;
  coordinate: [number, number, number];
  doJumpId: number;
}

export interface QgcMissionPlan {
  items: (QgcSimpleItem & Record<string, unknown>)[];
  plannedHomePosition: [number, number, number];
  cruiseSpeed: number;
  hoverSpeed: number;
  vehicleType: number;
  firmwareType: number;
}

export interface QgcPlanFile {
  fileType: 'Plan';
  version: number;
  geoFence: QgcGeoFence;
  rallyPoints: { coordinate: [number, number, number] }[];
  missionPlan: QgcMissionPlan;
}

export interface QgcUnsupportedItem {
  index: number;
  complexItemType: string | null;
  reason: string;
}

export interface QgcImportResult {
  items: MissionItem[];
  rallyPoints: MissionItem[];
  homePosition: [number, number, number] | null;
  unsupported: QgcUnsupportedItem[];
  geoFence: QgcGeoFence | null;
  errors: string[];
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function coord3(v: unknown): [number, number, number] | null {
  if (!Array.isArray(v) || v.length < 3) return null;
  const [a, b, c] = v;
  if (![a, b, c].every((n) => typeof n === 'number' && Number.isFinite(n))) return null;
  return [a as number, b as number, c as number];
}

export function parseQgcPlan(raw: unknown): QgcImportResult {
  const errors: string[] = [];
  const unsupported: QgcUnsupportedItem[] = [];
  const items: MissionItem[] = [];
  const rallyPoints: MissionItem[] = [];
  let homePosition: [number, number, number] | null = null;
  let geoFence: QgcGeoFence | null = null;

  if (!isRecord(raw)) {
    errors.push('Plan file must be a JSON object.');
    return { items, rallyPoints, homePosition, unsupported, geoFence, errors };
  }
  if (raw.fileType !== 'Plan') errors.push(`Expected fileType 'Plan', got ${JSON.stringify(raw.fileType)}.`);
  if (typeof raw.version !== 'number') errors.push('Plan version is missing or not a number.');

  if (isRecord(raw.geoFence)) {
    const g = raw.geoFence;
    geoFence = {
      circles: Array.isArray(g.circles) ? g.circles : [],
      polygons: Array.isArray(g.polygons) ? g.polygons : [],
      enable: g.enable === true,
      maxAltitude: typeof g.maxAltitude === 'number' && Number.isFinite(g.maxAltitude) ? g.maxAltitude : 0,
    };
    if ((geoFence.circles.length || geoFence.polygons.length) && !geoFence.enable)
      errors.push('GeoFence has shapes but enable is false; shapes preserved, fence state kept as-is.');
  }

  if (Array.isArray(raw.rallyPoints)) {
    raw.rallyPoints.forEach((rp, i) => {
      const c = isRecord(rp) ? coord3(rp.coordinate) : null;
      if (!c) errors.push(`rallyPoints[${i}] has no usable coordinate [lat, lon, alt]; skipped.`);
      else rallyPoints.push({ command: 511, frame: 3, latDeg: c[0], lonDeg: c[1], altM: c[2] });
    });
  }

  const mp = raw.missionPlan;
  if (!isRecord(mp)) {
    errors.push('missionPlan is missing or not an object.');
    return { items, rallyPoints, homePosition, unsupported, geoFence, errors };
  }
  homePosition = coord3(mp.plannedHomePosition);
  if (!homePosition) errors.push('plannedHomePosition is missing/invalid; home left unset.');

  const rawItems = Array.isArray(mp.items) ? mp.items : [];
  rawItems.forEach((entry, i) => {
    if (!isRecord(entry)) {
      unsupported.push({ index: i, complexItemType: null, reason: 'Item is not an object.' });
      return;
    }
    if (entry.type === 'ComplexItem') {
      const type = typeof entry.complexItemType === 'string' ? entry.complexItemType : null;
      unsupported.push({
        index: i,
        complexItemType: type,
        reason: `Complex item '${type ?? 'unknown'}' is not supported by this single-pattern importer; it was not converted.`,
      });
      return;
    }
    if (entry.type !== 'SimpleItem') {
      unsupported.push({ index: i, complexItemType: null, reason: `Unknown item type ${JSON.stringify(entry.type)}; preserved only in this report, not converted.` });
      return;
    }
    const command = entry.command;
    if (typeof command !== 'number' || !Number.isFinite(command)) {
      errors.push(`items[${i}] SimpleItem has no finite command; skipped.`);
      return;
    }
    const params = Array.isArray(entry.params) ? entry.params : [];
    const p = (idx: number): number => {
      const v = params[idx];
      return typeof v === 'number' && Number.isFinite(v) ? v : 0;
    };
    const coord = coord3(entry.coordinate);
    const latDeg = coord ? coord[0] : p(4);
    const lonDeg = coord ? coord[1] : p(5);
    const altM = coord ? coord[2] : typeof entry.AMSLAltAboveTerrain === 'number' ? entry.AMSLAltAboveTerrain : p(6);
    const item: MissionItem = {
      command,
      frame: typeof entry.frame === 'number' ? entry.frame : 3,
      latDeg,
      lonDeg,
      altM,
      autocontinue: entry.autoContinue !== false,
      param1: p(0), param2: p(1), param3: p(2), param4: p(3),
    };
    // Preserve any extra fields QGC wrote so a round trip loses nothing.
    for (const [k, v] of Object.entries(entry)) {
      if (!(k in item) && !['type', 'command', 'frame', 'autoContinue', 'params', 'coordinate', 'Altitude', 'AMSLAltAboveTerrain', 'AltitudeMode', 'doJumpId'].includes(k))
        item[k] = v;
    }
    items.push(item);
  });

  return { items, rallyPoints, homePosition, unsupported, geoFence, errors };
}

export interface QgcExportInput {
  items: MissionItem[];
  rallyPoints?: MissionItem[];
  homePosition?: [number, number, number] | null;
  cruiseSpeed?: number;
  hoverSpeed?: number;
  vehicleType?: number;
  firmwareType?: number;
  geoFence?: QgcGeoFence;
}

export function exportQgcPlan(input: QgcExportInput): QgcPlanFile {
  const home = input.homePosition ?? [0, 0, 0];
  if (!home.every((n) => Number.isFinite(n))) throw new Error('Home position must be finite [lat, lon, alt].');
  const toSimple = (item: MissionItem, idx: number): QgcSimpleItem & Record<string, unknown> => {
    if (!Number.isFinite(item.command)) throw new Error(`Item ${idx} has no finite command.`);
    const lat = Number(item.latDeg ?? 0);
    const lon = Number(item.lonDeg ?? 0);
    const alt = Number(item.altM ?? 0);
    if (![lat, lon, alt].every(Number.isFinite)) throw new Error(`Item ${idx} has non-finite position/altitude.`);
    const p = (k: string): number => {
      const v = Number(item[k] ?? 0);
      return Number.isFinite(v) ? v : 0;
    };
    const extra: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(item)) {
      if (!['command', 'frame', 'latDeg', 'lonDeg', 'altM', 'autocontinue', 'param1', 'param2', 'param3', 'param4', 'seq'].includes(k))
        extra[k] = v;
    }
    return {
      ...extra,
      type: 'SimpleItem',
      command: item.command,
      frame: typeof item.frame === 'number' ? item.frame : 3,
      autoContinue: item.autocontinue !== false,
      params: [p('param1'), p('param2'), p('param3'), p('param4'), lat, lon, alt],
      AMSLAltAboveTerrain: alt,
      Altitude: alt,
      AltitudeMode: 1,
      coordinate: [lat, lon, alt],
      doJumpId: idx + 1,
    };
  };
  return {
    fileType: 'Plan',
    version: 2,
    geoFence: input.geoFence ?? { circles: [], polygons: [], enable: false, maxAltitude: 0 },
    rallyPoints: (input.rallyPoints ?? []).map((rp, i) => {
      const lat = Number(rp.latDeg ?? 0), lon = Number(rp.lonDeg ?? 0), alt = Number(rp.altM ?? 0);
      if (![lat, lon, alt].every(Number.isFinite)) throw new Error(`Rally point ${i} has non-finite position.`);
      return { coordinate: [lat, lon, alt] as [number, number, number] };
    }),
    missionPlan: {
      items: input.items.map(toSimple),
      plannedHomePosition: [home[0]!, home[1]!, home[2]!],
      cruiseSpeed: input.cruiseSpeed ?? 5,
      hoverSpeed: input.hoverSpeed ?? 5,
      vehicleType: input.vehicleType ?? 2,
      firmwareType: input.firmwareType ?? 12,
    },
  };
}
