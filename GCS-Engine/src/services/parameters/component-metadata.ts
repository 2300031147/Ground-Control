import zlib from 'node:zlib';
import type { ParameterMetadata } from '../../firmware/index.js';

interface RawCompMetaParameter {
  name: string;
  type?: string;
  shortDesc?: string;
  longDesc?: string;
  units?: string;
  default?: number;
  min?: number;
  max?: number;
  increment?: number;
  readOnly?: boolean;
  rebootRequired?: boolean;
  volatile?: boolean;
  values?: Array<{ value: number; description: string }>;
  bitmask?: Array<{ index: number; description: string }>;
}

interface RawCompMetaDocument {
  version: number;
  parameters?: RawCompMetaParameter[];
}

export interface GeneralComponentMetadata {
  version: number;
  vendorName?: string;
  modelName?: string;
  firmwareVersion?: string;
  metadataTypes: Array<{
    type: number;
    uri: string;
    fileCrc?: number;
    uriFallback?: string;
  }>;
}

export function decodeMetadataPayload(raw: Uint8Array): string {
  // Handle gzip-compressed metadata (.json.gz) or plain UTF-8 JSON
  if (raw.length >= 2 && raw[0] === 0x1f && raw[1] === 0x8b) {
    return zlib.gunzipSync(raw).toString('utf8');
  }
  return new TextDecoder('utf-8').decode(raw);
}

export function parseGeneralMetadata(raw: Uint8Array): GeneralComponentMetadata {
  const parsed = JSON.parse(decodeMetadataPayload(raw)) as GeneralComponentMetadata;
  if (!parsed || !Array.isArray(parsed.metadataTypes)) {
    throw new Error('Invalid COMP_METADATA_TYPE_GENERAL document');
  }
  return parsed;
}

/**
 * Parses official MAVLink COMP_METADATA_TYPE_PARAMETER JSON into an index supporting exact names and `{n}` templates.
 */
export class ComponentParameterMetadataStore {
  private readonly exact = new Map<string, ParameterMetadata>();
  private readonly templates: Array<{ regex: RegExp; raw: RawCompMetaParameter }> = [];

  loadFromBytes(raw: Uint8Array): number {
    const doc = JSON.parse(decodeMetadataPayload(raw)) as RawCompMetaDocument;
    if (!doc || !Array.isArray(doc.parameters)) {
      throw new Error('Invalid COMP_METADATA_TYPE_PARAMETER document');
    }
    let count = 0;
    for (const p of doc.parameters) {
      if (!p.name) continue;
      count++;
      if (p.name.includes('{n}')) {
        const escaped = p.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace('\\{n\\}', '(\\d+)');
        this.templates.push({ regex: new RegExp(`^${escaped}$`), raw: p });
      } else {
        this.exact.set(p.name, this.toMetadata(p.name, p));
      }
    }
    return count;
  }

  lookup(paramName: string): ParameterMetadata | undefined {
    const direct = this.exact.get(paramName);
    if (direct) return direct;
    for (const tpl of this.templates) {
      const m = tpl.regex.exec(paramName);
      if (m) {
        return this.toMetadata(paramName, tpl.raw, m[1]);
      }
    }
    return undefined;
  }

  private toMetadata(name: string, p: RawCompMetaParameter, indexSub?: string): ParameterMetadata {
    const sub = (s?: string) => (s && indexSub ? s.replace(/\{n\}/g, indexSub) : s);
    const enumValues: Record<number, string> | undefined =
      p.values && p.values.length > 0
        ? Object.fromEntries(p.values.map((v) => [v.value, v.description]))
        : undefined;
    const bitmaskFlags: Record<number, string> | undefined =
      p.bitmask && p.bitmask.length > 0
        ? Object.fromEntries(p.bitmask.map((b) => [b.index, b.description]))
        : undefined;

    return {
      name,
      description: sub(p.longDesc || p.shortDesc) ?? '',
      units: p.units,
      min: p.min,
      max: p.max,
      step: p.increment,
      defaultValue: p.default,
      enumValues,
      bitmaskFlags,
      readOnly: p.readOnly,
      rebootRequired: p.rebootRequired,
    };
  }
}
