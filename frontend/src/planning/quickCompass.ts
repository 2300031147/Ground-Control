import type { Fields, Point } from '../contracts.ts';
export function validPosition(lat: number | string, lon: number | string) {
  return (
    [lat, lon].every((n) => n != null && String(n).trim() !== '' && Number.isFinite(Number(n))) &&
    Math.abs(+lat) <= 90 &&
    Math.abs(+lon) <= 180 &&
    (+lat !== 0 || +lon !== 0)
  );
}

interface Receiver {
  fixType: number;
  latDeg: number;
  lonDeg: number;
}
export function compassFix(receivers: Receiver[]) {
  return receivers.find((r: Receiver) => r?.fixType >= 3 && validPosition(r.latDeg, r.lonDeg));
}

// Invert the flight map's 256-pixel Web Mercator tiles at the viewport centre.
export interface MapCentreProps {
  lat: number;
  lon: number;
  zoom: number;
  panOffset: Point;
}

export function mapCentre({ lat, lon, zoom, panOffset: { x, y } }: MapCentreProps) {
  const size = 256 * 2 ** zoom;
  const northing = Math.asinh(Math.tan((lat * Math.PI) / 180)) + (2 * Math.PI * y) / size;
  const latitude = (Math.atan(Math.sinh(northing)) * 180) / Math.PI;
  const longitude = ((((lon - (360 * x) / size + 180) % 360) + 360) % 360) - 180;
  return { latitude: +latitude.toFixed(7), longitude: +longitude.toFixed(7) };
}

export function northCalibration(position?: { latitude: number | string; longitude: number | string } | null) {
  if (!position || !validPosition(position.latitude, position.longitude)) return null;
  return { headingDeg: 0, latitude: position.latitude, longitude: position.longitude };
}

export function installedCompasses(parameters: Fields) {
  const value = (name: string) => parameters[name]?.value;
  return [1, 2, 3].flatMap((number) => {
    const suffix = number === 1 ? '' : number;
    const id = value('COMPASS_DEV_ID' + suffix);
    if (!(id > 0)) return [];
    const external = value(number === 1 ? 'COMPASS_EXTERNAL' : 'COMPASS_EXTERN' + number);
    return [
      {
        number,
        id,
        mask: 1 << (number - 1),
        primary: value('COMPASS_PRIO1_ID') === id,
        location: external === 0 ? 'Internal' : external > 0 ? 'External' : '',
        enabled: value('COMPASS_USE' + suffix) !== 0,
      },
    ];
  });
}

// A display-only site fallback is not a measured vehicle position.
export interface FlightMap extends MapCentreProps {
  defaultSite?: boolean;
  mapStyle: string;
  pack: string;
}
export function calibrationMap<T extends MapCentreProps & { defaultSite?: boolean }>(view: T) {
  return view.defaultSite
    ? { ...view, lat: 0, lon: 0, zoom: 2, panOffset: { x: 0, y: 0 }, defaultSite: false }
    : view;
}
