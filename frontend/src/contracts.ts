import type { ParameterRow } from './planning/parameterFilter.ts';
import type { Controller } from './api/controllers.ts';

// Firmware extensions carry vendor-defined fields alongside the common API fields.
export type Fields = Record<string, any>;
export interface Vehicle extends Controller, Fields {
  armed: boolean;
  firstSeenAtMs: number;
  identity: Controller['identity'] & Fields;
}
export interface Link extends Fields {
  linkId: string;
  type: string;
}
export interface StatusText {
  text: string;
  severity: number;
  receivedAtMs: number;
}
export interface Snapshot extends Fields {
  vehicleKey: string;
  recentStatusTexts: StatusText[];
  capturedAtMs: number;
}
export interface Measurement<T> {
  freshness: string;
  validity: string;
  value: T;
}
export interface Point {
  x: number;
  y: number;
}
export interface Coordinates {
  lat: number;
  lon: number;
}
export interface LogEntry {
  id: number;
  timeUtc: number;
  sizeBytes: number;
}
export interface Setup extends Fields {
  vehicle: Vehicle;
  indexed: boolean;
  parameters: Record<string, ParameterRow & Fields>;
  total: number;
  groups: { id: string; names: string[] }[];
  calibrations: { type: string; supported: boolean }[];
  sessions: Array<Fields & { endedAtMs: number | null }>;
}
