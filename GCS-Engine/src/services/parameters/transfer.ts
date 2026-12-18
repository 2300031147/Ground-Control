import { GcsError, type VehicleKey } from '../../models/index.js';
import type { EnrichedParameter } from './index.js';

const ranges = [[0,255],[-128,127],[0,65535],[-32768,32767],[0,4294967295],[-2147483648,2147483647]] as const;

export function validateValue(param: EnrichedParameter, value: number) {
  const { name, metadata: meta, wireType } = param;
  const range = ranges[wireType - 1];
  if (meta?.readOnly) throw new GcsError('PRECONDITION_FAILED', name + ' is read-only');
  if (!Number.isFinite(value) || !Number.isFinite(Math.fround(value)) ||
      (range ? !Number.isInteger(value) || value < range[0] || value > range[1] : wireType !== 9) ||
      (meta?.min !== undefined && value < meta.min) || (meta?.max !== undefined && value > meta.max) ||
      (meta?.enumValues && !Object.hasOwn(meta.enumValues, value))) {
    throw new GcsError('VALIDATION_ERROR', 'Invalid value or unsupported type for ' + name);
  }
}

export function parameterFile(system: number, component: number, params: EnrichedParameter[]) {
  return ['# system component parameter value MAV_PARAM_TYPE',
    ...params.map(p => [system, component, p.name, p.value, p.wireType].join('\t'))].join('\n') + '\n';
}

export function planImport(key: VehicleKey, system: number, component: number, params: EnrichedParameter[], text: string) {
  const cache = new Map(params.map(p => [p.name, p]));
  const seen = new Set<string>();
  const changes = [];
  const errors: string[] = [];
  for (const [i, raw] of text.split(/\r?\n/).entries()) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const fields = line.split(/\s+/);
    const [sys, comp, name, literal, type] = fields;
    const p = name && cache.get(name);
    if (fields.length !== 5 || sys !== String(system) || comp !== String(component) ||
        !p || type !== String(p.wireType) || seen.has(name) || !literal ||
        !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(literal)) {
      errors.push('Invalid, duplicate or mismatched parameter at line ' + (i+1));
      continue;
    }
    seen.add(name);
    const value = Number(literal);
    if (value === p.value) continue;
    try {
      if (p.name === 'ESC_CALIBRATION' && ![0,9].includes(value)) {
        throw new GcsError('UNAUTHORIZED', 'ESC startup modes cannot be scheduled through bulk import');
      }
      validateValue(p, value);
      changes.push({ name, previous: p.value, value, wireType: p.wireType,
        rebootRequired: p.metadata?.rebootRequired ?? null, safetyCritical: p.metadata?.safetyCritical ?? null });
    } catch (e) { errors.push((e as Error).message); }
  }
  if (!seen.size) errors.push('No matching parameters');
  return { vehicleKey: key, changes, errors };
}
