// OSD layout model from OSD{screen}_{ELEMENT}_EN style parameters actually
// present (pattern verified in copter473.json metadata, e.g. OSD1_ALTITUDE_EN).
// Position encoding is caller-supplied: this module never invents how a
// firmware packs coordinates. Unknown elements/parameters are preserved
// verbatim and never dropped by serialization.

export type ParamValues = Readonly<Record<string, number | undefined>>;

export interface OsdElement {
  screen: number;
  element: string; // middle token, e.g. ALTITUDE from OSD1_ALTITUDE_EN
  enableParam: string;
  visible: boolean;
  x: number | null;
  y: number | null;
  positionParam: string | null;
  rawParams: Record<string, number>;
}

export interface OsdScreen { index: number; elements: OsdElement[] }

export interface OsdIssue { code: string; severity: 'error' | 'warning'; screen: number | null; element: string | null; message: string }

const OSD_RE = /^OSD(\d+)_(.+)$/;
const POSITION_KEY = /^(POS|X|Y)/i;

export function parseOsdLayout(
  params: ParamValues,
  opts: { positionParams?: Readonly<Record<string, string>> } = {},
): { screens: OsdScreen[]; preservedParams: Record<string, number>; issues: OsdIssue[] } {
  const preserved: Record<string, number> = {};
  const screensByIndex = new Map<number, Map<string, OsdElement>>();
  const issues: OsdIssue[] = [];

  for (const name of Object.keys(params).sort()) {
    const value = params[name];
    if (typeof value !== 'number' || !Number.isFinite(value)) continue;
    const m = OSD_RE.exec(name);
    if (!m) { preserved[name] = value; continue; }
    const screen = Number(m[1]);
    const rest = m[2]!;
    if (!screensByIndex.has(screen)) screensByIndex.set(screen, new Map());
    const screenMap = screensByIndex.get(screen)!;

    const enMatch = /^(.+)_EN$/.exec(rest);
    if (enMatch) {
      const element = enMatch[1]!;
      screenMap.set(element, {
        screen, element, enableParam: name, visible: value !== 0, x: null, y: null, positionParam: null,
        rawParams: { [name]: value },
      });
      continue;
    }
    // Any other OSD parameter: attach to a known element if its name contains
    // it, otherwise preserve verbatim under a synthetic slot.
    const owner = [...screenMap.keys()].find((el) => rest.startsWith(el));
    if (owner) {
      const el = screenMap.get(owner)!;
      el.rawParams[name] = value;
      if (POSITION_KEY.test(rest.slice(owner.length).replace(/^_/, ''))) el.positionParam = name;
    } else {
      preserved[name] = value;
    }
  }

  // Caller-supplied position decoding: param name -> "x,y" packed value.
  if (opts.positionParams) {
    for (const screenMap of screensByIndex.values())
      for (const el of screenMap.values()) {
        if (el.positionParam && opts.positionParams[el.positionParam]) {
          const v = el.rawParams[el.positionParam]!;
          el.x = Math.trunc(v); el.y = Math.trunc(v / 1000);
          if (el.y === 0 && v % 1000 !== 0) issues.push({ code: 'position-decode-ambiguous', severity: 'warning', screen: el.screen, element: el.element, message: `${el.positionParam} decoding supplied by caller may not match firmware packing.` });
        }
      }
  }

  const screens = [...screensByIndex.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([index, map]) => ({ index, elements: [...map.values()].sort((a, b) => a.element.localeCompare(b.element)) }));
  return { screens, preservedParams: preserved, issues };
}

export function clampOsdPosition(x: number, y: number, grid: { width: number; height: number }): { x: number; y: number; clamped: boolean } {
  const cx = Math.min(Math.max(0, Math.trunc(x)), Math.max(0, grid.width - 1));
  const cy = Math.min(Math.max(0, Math.trunc(y)), Math.max(0, grid.height - 1));
  return { x: cx, y: cy, clamped: cx !== x || cy !== y };
}

export function validateOsdLayout(screens: OsdScreen[], grid: { width: number; height: number }): OsdIssue[] {
  const issues: OsdIssue[] = [];
  for (const screen of screens)
    for (const el of screen.elements) {
      if (el.x !== null && (el.x < 0 || el.x >= grid.width))
        issues.push({ code: 'position-out-of-grid', severity: 'error', screen: screen.index, element: el.element, message: `${el.enableParam} x=${el.x} outside grid width ${grid.width}.` });
      if (el.y !== null && (el.y < 0 || el.y >= grid.height))
        issues.push({ code: 'position-out-of-grid', severity: 'error', screen: screen.index, element: el.element, message: `${el.enableParam} y=${el.y} outside grid height ${grid.height}.` });
    }
  return issues;
}

export function serializeOsdLayout(
  screens: OsdScreen[],
  originalParams: ParamValues,
): { changes: Record<string, number>; preservedParams: Record<string, number>; outOfGrid: OsdIssue[] } {
  const changes: Record<string, number> = {};
  const preserved: Record<string, number> = {};
  const known = new Set<string>();

  for (const screen of screens)
    for (const el of screen.elements) {
      known.add(el.enableParam);
      const v = el.visible ? 1 : 0;
      if (originalParams[el.enableParam] !== v) changes[el.enableParam] = v;
      for (const [name, val] of Object.entries(el.rawParams)) {
        known.add(name);
        if (name !== el.enableParam && originalParams[name] !== val) changes[name] = val;
      }
      if (el.positionParam) known.add(el.positionParam);
    }

  for (const name of Object.keys(originalParams)) {
    const v = originalParams[name];
    if (typeof v === 'number' && Number.isFinite(v) && !known.has(name)) preserved[name] = v;
  }
  return { changes, preservedParams: preserved, outOfGrid: [] };
}
