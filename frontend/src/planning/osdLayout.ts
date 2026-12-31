// Pure OSD screen grid model and editing helpers (task 041).
// Builds on parseOsdLayout/clampOsdPosition from osdEditor.ts without ever
// inventing undocumented firmware coordinate packing. An element is placed on
// the interactive grid ONLY when a caller supplies verified decoded (x, y)
// coordinates or a codec for its position parameter; otherwise it remains in
// the explicit unpositioned list while visibility and raw reported parameters
// remain editable.

import {
  clampOsdPosition,
  parseOsdLayout,
  type OsdIssue,
  type ParamValues,
} from './osdEditor.ts';

export type { OsdIssue, ParamValues };
export { clampOsdPosition };

export interface OsdGridSize {
  width: number;
  height: number;
}

export const OSD_DEFAULT_GRID: OsdGridSize = { width: 30, height: 18 };

export interface OsdPositionCodec {
  decode: (rawValue: number, paramName: string) => { x: number; y: number } | null;
  encode?: (x: number, y: number, paramName: string) => number;
  label?: string;
}

export interface OsdGridItem {
  screen: number;
  element: string;
  enableParam: string;
  visible: boolean;
  positionParam: string | null;
  x: number | null;
  y: number | null;
  rawParams: Record<string, number>;
  hasDecodedPosition: boolean;
  unpositionedReason: string | null;
}

export interface OsdCellCollision {
  screen: number;
  x: number;
  y: number;
  elements: string[];
  visibleCount: number;
}

export interface OsdBoundsIssue {
  screen: number;
  element: string;
  x: number;
  y: number;
  grid: OsdGridSize;
  message: string;
}

export interface OsdScreenModel {
  index: number;
  items: OsdGridItem[];
  positioned: OsdGridItem[];
  unpositioned: OsdGridItem[];
  collisions: OsdCellCollision[];
  outOfBounds: OsdBoundsIssue[];
}

export interface BuildOsdScreenModelsOptions {
  grid?: OsdGridSize;
  codecs?: Readonly<Record<string, OsdPositionCodec>>;
  decodedPositions?: Readonly<Record<string, { x: number; y: number }>>;
}

function isFiniteCoord(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

export function detectOsdCollisions(
  items: readonly OsdGridItem[],
  screenIndex?: number,
): OsdCellCollision[] {
  const buckets = new Map<string, { screen: number; x: number; y: number; items: OsdGridItem[] }>();
  for (const item of items) {
    if (screenIndex !== undefined && item.screen !== screenIndex) continue;
    if (!isFiniteCoord(item.x) || !isFiniteCoord(item.y)) continue;
    const key = `${item.screen}:${item.x},${item.y}`;
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { screen: item.screen, x: item.x, y: item.y, items: [] };
      buckets.set(key, bucket);
    }
    bucket.items.push(item);
  }
  return [...buckets.values()]
    .filter((b) => b.items.length > 1)
    .map((b) => ({
      screen: b.screen,
      x: b.x,
      y: b.y,
      elements: b.items.map((i) => i.element).sort(),
      visibleCount: b.items.filter((i) => i.visible).length,
    }))
    .sort((a, b) => a.screen - b.screen || a.y - b.y || a.x - b.x);
}

export function detectOsdOutOfBounds(
  items: readonly OsdGridItem[],
  grid: OsdGridSize = OSD_DEFAULT_GRID,
): OsdBoundsIssue[] {
  const issues: OsdBoundsIssue[] = [];
  for (const item of items) {
    if (!isFiniteCoord(item.x) || !isFiniteCoord(item.y)) continue;
    const inBounds =
      Number.isInteger(item.x) &&
      Number.isInteger(item.y) &&
      item.x >= 0 &&
      item.x < grid.width &&
      item.y >= 0 &&
      item.y < grid.height;
    if (!inBounds) {
      issues.push({
        screen: item.screen,
        element: item.element,
        x: item.x,
        y: item.y,
        grid,
        message: `${item.enableParam} position (${item.x}, ${item.y}) is outside grid ${grid.width}×${grid.height}.`,
      });
    }
  }
  return issues;
}

export function annotateScreenModel(
  index: number,
  items: readonly OsdGridItem[],
  grid: OsdGridSize = OSD_DEFAULT_GRID,
): OsdScreenModel {
  const cloned = [...items];
  const positioned = cloned.filter((i) => isFiniteCoord(i.x) && isFiniteCoord(i.y));
  const unpositioned = cloned.filter((i) => !isFiniteCoord(i.x) || !isFiniteCoord(i.y));
  return {
    index,
    items: cloned,
    positioned,
    unpositioned,
    collisions: detectOsdCollisions(cloned, index),
    outOfBounds: detectOsdOutOfBounds(cloned, grid),
  };
}

export function buildOsdScreenModels(
  params: ParamValues,
  opts: BuildOsdScreenModelsOptions = {},
): {
  screens: OsdScreenModel[];
  preservedParams: Record<string, number>;
  parseIssues: OsdIssue[];
} {
  const grid = opts.grid ?? OSD_DEFAULT_GRID;
  // Never pass synthetic positionParams to parseOsdLayout; coordinate decoding
  // only comes from explicit caller-supplied codecs or decodedPositions.
  const parsed = parseOsdLayout(params);
  const screens: OsdScreenModel[] = parsed.screens.map((screen) => {
    const items: OsdGridItem[] = screen.elements.map((el) => {
      let x: number | null = null;
      let y: number | null = null;
      let unpositionedReason: string | null = null;

      const direct =
        (el.positionParam ? opts.decodedPositions?.[el.positionParam] : undefined) ??
        opts.decodedPositions?.[el.enableParam] ??
        opts.decodedPositions?.[`OSD${el.screen}_${el.element}`];

      // Literal ArduPilot OSD{screen}_{element}_X / _Y integer coordinate pairs (no invented bit-packing).
      const literalX = params[`OSD${el.screen}_${el.element}_X`];
      const literalY = params[`OSD${el.screen}_${el.element}_Y`];

      if (direct && isFiniteCoord(direct.x) && isFiniteCoord(direct.y)) {
        x = Math.trunc(direct.x);
        y = Math.trunc(direct.y);
      } else if (isFiniteCoord(literalX) && isFiniteCoord(literalY)) {
        x = Math.trunc(literalX);
        y = Math.trunc(literalY);
      } else if (el.positionParam && opts.codecs?.[el.positionParam]) {
        const raw = el.rawParams[el.positionParam];
        if (typeof raw === 'number' && Number.isFinite(raw)) {
          const decoded = opts.codecs[el.positionParam]!.decode(raw, el.positionParam);
          if (decoded && isFiniteCoord(decoded.x) && isFiniteCoord(decoded.y)) {
            x = Math.trunc(decoded.x);
            y = Math.trunc(decoded.y);
          } else {
            unpositionedReason = `Caller codec for ${el.positionParam} could not decode raw value ${raw}.`;
          }
        } else {
          unpositionedReason = `Raw value for ${el.positionParam} is missing or non-numeric.`;
        }
      } else if (el.positionParam) {
        unpositionedReason = `${el.positionParam} has no verified firmware coordinate decoding; raw value preserved for numeric editing.`;
      } else {
        unpositionedReason = 'No position parameter reported for this element; visibility only.';
      }

      return {
        screen: el.screen,
        element: el.element,
        enableParam: el.enableParam,
        visible: el.visible,
        positionParam: el.positionParam,
        x,
        y,
        rawParams: { ...el.rawParams },
        hasDecodedPosition: x !== null && y !== null,
        unpositionedReason,
      };
    });
    return annotateScreenModel(screen.index, items, grid);
  });

  return { screens, preservedParams: parsed.preservedParams, parseIssues: parsed.issues };
}

export function moveOsdItem(
  items: readonly OsdGridItem[],
  element: string,
  targetX: number,
  targetY: number,
  opts: { grid?: OsdGridSize; clamp?: boolean } = {},
): { items: OsdGridItem[]; moved: boolean; clamped: boolean } {
  const idx = items.findIndex((i) => i.element === element);
  if (idx < 0) return { items: [...items], moved: false, clamped: false };

  const shouldClamp = opts.clamp ?? opts.grid !== undefined;
  let nx = Math.trunc(targetX);
  let ny = Math.trunc(targetY);
  let clamped = false;
  if (shouldClamp && opts.grid) {
    const c = clampOsdPosition(targetX, targetY, opts.grid);
    nx = c.x;
    ny = c.y;
    clamped = c.clamped;
  }

  const current = items[idx]!;
  if (current.x === nx && current.y === ny && current.hasDecodedPosition) {
    return { items: [...items], moved: false, clamped };
  }
  const next = items.map((item, i) =>
    i === idx
      ? {
          ...item,
          x: nx,
          y: ny,
          hasDecodedPosition: true,
          unpositionedReason: null,
        }
      : item,
  );
  return { items: next, moved: true, clamped };
}

export function nudgeOsdItem(
  items: readonly OsdGridItem[],
  element: string,
  dx: number,
  dy: number,
  grid: OsdGridSize = OSD_DEFAULT_GRID,
): { items: OsdGridItem[]; moved: boolean; clamped: boolean } {
  const current = items.find((i) => i.element === element);
  if (!current || !isFiniteCoord(current.x) || !isFiniteCoord(current.y)) {
    return { items: [...items], moved: false, clamped: false };
  }
  return moveOsdItem(items, element, current.x + dx, current.y + dy, { grid, clamp: true });
}

export function setOsdItemVisible(
  items: readonly OsdGridItem[],
  element: string,
  visible: boolean,
): OsdGridItem[] {
  return items.map((item) => (item.element === element ? { ...item, visible } : item));
}

export function computeOsdParamChanges(
  screens: readonly OsdScreenModel[],
  originalParams: ParamValues,
  opts: {
    codecs?: Readonly<Record<string, OsdPositionCodec>>;
    rawOverrides?: Readonly<Record<string, number>>;
    initialPositions?: Readonly<Record<string, { x: number | null; y: number | null }>>;
  } = {},
): {
  changes: Record<string, number>;
  skippedPositionWrites: string[];
  preservedParams: Record<string, number>;
} {
  const changes: Record<string, number> = {};
  const skippedPositionWrites: string[] = [];
  const known = new Set<string>();

  for (const screen of screens) {
    for (const item of screen.items) {
      known.add(item.enableParam);
      const nextVis = item.visible ? 1 : 0;
      if (originalParams[item.enableParam] !== nextVis) {
        changes[item.enableParam] = nextVis;
      }
      for (const name of Object.keys(item.rawParams)) {
        known.add(name);
      }
      if (item.positionParam && item.hasDecodedPosition && item.x !== null && item.y !== null) {
        const initKey = `${item.screen}:${item.element}`;
        const initPos = opts.initialPositions?.[initKey];
        const positionChanged = initPos
          ? initPos.x !== item.x || initPos.y !== item.y
          : true;
        const codec = opts.codecs?.[item.positionParam];
        if (codec?.encode) {
          const encoded = codec.encode(item.x, item.y, item.positionParam);
          if (Number.isFinite(encoded) && originalParams[item.positionParam] !== encoded) {
            changes[item.positionParam] = encoded;
          }
        } else if (positionChanged) {
          skippedPositionWrites.push(item.positionParam);
        }
      }
    }
  }

  if (opts.rawOverrides) {
    for (const [name, value] of Object.entries(opts.rawOverrides)) {
      if (typeof originalParams[name] !== 'number' || !Number.isFinite(value)) continue;
      known.add(name);
      if (originalParams[name] !== value) {
        changes[name] = value;
      }
    }
  }

  const preservedParams: Record<string, number> = {};
  for (const [name, value] of Object.entries(originalParams)) {
    if (typeof value === 'number' && Number.isFinite(value) && !known.has(name)) {
      preservedParams[name] = value;
    }
  }

  return { changes, skippedPositionWrites, preservedParams };
}
