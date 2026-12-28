interface Position {
  latDeg: number;
  lonDeg: number;
}

export const types = ['mission', 'fence', 'rally'] as const;
export type MissionType = (typeof types)[number];
export interface MissionItem extends Position, Record<string, any> {
  command: number;
  altM?: number;
}
export interface Plan {
  plannedHomePosition?: [number, number, number];
  type: MissionType;
  items: MissionItem[];
  landingEnvelope?: Record<string, number>;
  home?: Record<string, any>;
}
export type MissionDraft = Record<MissionType, Plan> & {
  pattern?: Record<string, any> | null;
  settings?: Record<string, any>;
};
export const empty = (): MissionDraft => ({
  mission: { type: 'mission', items: [] },
  fence: { type: 'fence', items: [] },
  rally: { type: 'rally', items: [] },
});
const radians = (d: number) => (d * Math.PI) / 180;

export function distance(a: Position, b: Position) {
  const s =
    Math.sin(radians(a.latDeg - b.latDeg) / 2) ** 2 +
    Math.cos(radians(a.latDeg)) * Math.cos(radians(b.latDeg)) * Math.sin(radians(a.lonDeg - b.lonDeg) / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(Math.min(1, s)));
}

export function bearingBetween(a: Position, b: Position) {
  const lat1 = radians(a.latDeg);
  const lat2 = radians(b.latDeg);
  const dLon = radians(b.lonDeg - a.lonDeg);
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

export function formatTime(sec: number | null | undefined) {
  if (sec == null || !Number.isFinite(sec)) return '00:00:00';
  const total = Math.max(0, Math.round(sec));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
