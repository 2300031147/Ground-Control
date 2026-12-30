// Pure Betaflight Cloud Build selection helpers (browser-safe, no I/O).
// The option catalog comes from the official build server via the engine;
// these helpers turn the operator's choices into the flat define list the
// API expects and classify polled build states.

export interface CloudBuildOption {
  name: string;
  value: string;
  default: boolean;
  includesTelemetry?: boolean;
}

export interface CloudBuildOptionsCatalog {
  release: string;
  radioProtocols: CloudBuildOption[];
  telemetryProtocols: CloudBuildOption[];
  generalOptions: CloudBuildOption[];
  motorProtocols: CloudBuildOption[];
}

export interface CloudBuildSelection {
  /** Checked radio protocols (multi-select). */
  radio: string[];
  /** Selected telemetry protocol value ('' for none). */
  telemetry: string;
  /** Checked motor protocols (multi-select). */
  motor: string[];
  /** Checked general options (GPS, OSD, LED strip, VTX, ...). */
  general: string[];
}

/** Initial selection from the server catalog defaults. */
export function defaultCloudSelection(catalog: CloudBuildOptionsCatalog): CloudBuildSelection {
  const pick = (options: CloudBuildOption[]) =>
    options.filter((o) => o.default && o.value).map((o) => o.value);
  const telemetryDefault = catalog.telemetryProtocols.find((o) => o.default);
  return {
    radio: pick(catalog.radioProtocols),
    telemetry: telemetryDefault?.value ?? '',
    motor: pick(catalog.motorProtocols),
    general: pick(catalog.generalOptions),
  };
}

/** Flatten a selection into the define list submitted to the build server (deduped, order-stable). */
export function cloudBuildOptions(selection: CloudBuildSelection): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of [...selection.radio, selection.telemetry, ...selection.motor, ...selection.general]) {
    if (!value || seen.has(value)) continue;
    seen.add(value);
    out.push(value);
  }
  return out;
}

export type CloudBuildPollState = 'queued' | 'building' | 'success' | 'failure' | 'unknown';

export function isCloudBuildDone(state: string | undefined): boolean {
  return state === 'success';
}

export function isCloudBuildFailed(state: string | undefined): boolean {
  return state === 'failure';
}

/** Prefer the first Stable release; fall back to the first listed. */
export function preferredCloudRelease(
  releases: { release: string; type?: string }[],
): string {
  return releases.find((r) => r.type?.toLowerCase() === 'stable')?.release ?? releases[0]?.release ?? '';
}
