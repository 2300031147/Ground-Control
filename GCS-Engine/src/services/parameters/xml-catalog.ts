import { XMLParser } from 'fast-xml-parser';
import type { ParameterMetadata } from '../../firmware/index.js';

function asArray<T>(val: T | T[] | undefined): T[] {
  if (val === undefined || val === null) return [];
  return Array.isArray(val) ? val : [val];
}

/**
 * Parses official ArduPilot `apm.pdef.xml` and PX4 `parameters.xml` offline parameter metadata catalogs.
 */
export function parseParameterXmlCatalog(xmlText: string): ParameterMetadata[] {
  const parser = new XMLParser({
    processEntities: false,
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
    textNodeName: '#text',
  });
  const doc = parser.parse(xmlText) as Record<string, unknown>;
  const out: ParameterMetadata[] = [];

  // 1. ArduPilot apm.pdef.xml: <paramfile><vehicles><parameters><param name="..." humanName="..." documentation="...">
  const paramfile = doc.paramfile as Record<string, unknown> | undefined;
  if (paramfile) {
    const containers = [
      ...asArray((paramfile.vehicles as Record<string, unknown> | undefined)?.parameters as Record<string, unknown> | Record<string, unknown>[] | undefined),
      ...asArray((paramfile.libraries as Record<string, unknown> | undefined)?.parameters as Record<string, unknown> | Record<string, unknown>[] | undefined),
    ];
    for (const c of containers) {
      for (const p of asArray((c as Record<string, unknown>).param as Record<string, unknown> | Record<string, unknown>[] | undefined)) {
        const fullName = String(p['@_name'] ?? '');
        const shortName = fullName.includes(':') ? fullName.split(':').pop()! : fullName;
        if (!shortName) continue;

        let min: number | undefined;
        let max: number | undefined;
        let units: string | undefined;
        let rebootRequired = false;
        let readOnly = false;
        let step: number | undefined;
        let bitmaskFlags: Record<number, string> | undefined;

        for (const f of asArray(p.field as Record<string, unknown> | Record<string, unknown>[] | undefined)) {
          const fname = String(f['@_name'] ?? '');
          const fval = String(f['#text'] ?? '');
          if (fname === 'Range') {
            const parts = fval.trim().split(/\s+/);
            if (parts.length >= 2) {
              min = Number(parts[0]);
              max = Number(parts[1]);
            }
          } else if (fname === 'Bitmask') {
            for (const item of fval.split(/,(?=\s*\d+:)/)) {
              const match = /^\s*(\d+):(.+)$/.exec(item);
              if (match) (bitmaskFlags ??= {})[Number(match[1])] = match[2]!.trim();
            }
          } else if (fname === 'Units') {
            units = fval;
          } else if (fname === 'Increment') {
            step = Number(fval);
          } else if (fname === 'RebootRequired') {
            rebootRequired = fval.toLowerCase() === 'true';
          } else if (fname === 'ReadOnly') {
            readOnly = fval.toLowerCase() === 'true';
          }
        }

        let enumValues: Record<number, string> | undefined;
        const valuesNode = p.values as Record<string, unknown> | undefined;
        if (valuesNode) {
          const entries = asArray(valuesNode.value as Record<string, unknown> | Record<string, unknown>[] | undefined);
          if (entries.length > 0) {
            enumValues = {};
            for (const v of entries) {
              const code = Number(v['@_code']);
              if (Number.isFinite(code)) enumValues[code] = String(v['#text'] ?? '');
            }
          }
        }

        const bitmaskNode = p.bitmask as Record<string, unknown> | undefined;
        if (bitmaskNode) {
          const entries = asArray(bitmaskNode.bit as Record<string, unknown> | Record<string, unknown>[] | undefined);
          if (entries.length > 0) {
            bitmaskFlags = {};
            for (const b of entries) {
              const code = Number(b['@_code']);
              if (Number.isFinite(code)) bitmaskFlags[code] = String(b['#text'] ?? '');
            }
          }
        }

        out.push({
          name: shortName,
          description: String(p['@_documentation'] ?? p['@_humanName'] ?? ''),
          units,
          min: Number.isFinite(min) ? min : undefined,
          max: Number.isFinite(max) ? max : undefined,
          step: Number.isFinite(step) ? step : undefined,
          enumValues,
          bitmaskFlags,
          rebootRequired,
          readOnly,
        });
      }
    }
    return out;
  }

  // 2. PX4 parameters.xml: <parameters><group><parameter name="..." default="...">
  const px4Params = doc.parameters as Record<string, unknown> | undefined;
  if (px4Params) {
    for (const grp of asArray(px4Params.group as Record<string, unknown> | Record<string, unknown>[] | undefined)) {
      for (const p of asArray(grp.parameter as Record<string, unknown> | Record<string, unknown>[] | undefined)) {
        const name = String(p['@_name'] ?? '');
        if (!name) continue;
        const defVal = p['@_default'] !== undefined ? Number(p['@_default']) : undefined;
        const min = p.min !== undefined ? Number(p.min) : undefined;
        const max = p.max !== undefined ? Number(p.max) : undefined;
        const units = p.unit !== undefined ? String(p.unit) : undefined;
        const desc = String(p.long_desc ?? p.short_desc ?? '');
        const rebootRequired = p.reboot_required === 'true' || p.reboot_required === true;

        let enumValues: Record<number, string> | undefined;
        const valsNode = p.values as Record<string, unknown> | undefined;
        if (valsNode) {
          const entries = asArray(valsNode.value as Record<string, unknown> | Record<string, unknown>[] | undefined);
          if (entries.length > 0) {
            enumValues = {};
            for (const v of entries) {
              const code = Number(v['@_code']);
              if (Number.isFinite(code)) enumValues[code] = String(v['#text'] ?? '');
            }
          }
        }

        let bitmaskFlags: Record<number, string> | undefined;
        const bitsNode = p.bitmask as Record<string, unknown> | undefined;
        if (bitsNode) {
          const entries = asArray(bitsNode.bit as Record<string, unknown> | Record<string, unknown>[] | undefined);
          if (entries.length > 0) {
            bitmaskFlags = {};
            for (const b of entries) {
              const idx = Number(b['@_index']);
              if (Number.isFinite(idx)) bitmaskFlags[idx] = String(b['#text'] ?? '');
            }
          }
        }

        out.push({
          name,
          description: desc,
          units,
          min: Number.isFinite(min) ? min : undefined,
          max: Number.isFinite(max) ? max : undefined,
          defaultValue: Number.isFinite(defVal) ? defVal : undefined,
          enumValues,
          bitmaskFlags,
          rebootRequired,
        });
      }
    }
  }

  return out;
}
