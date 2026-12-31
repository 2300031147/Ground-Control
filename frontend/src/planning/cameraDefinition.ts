// MAVLink CAMERA_INFORMATION (259) definition handling. Flag bits are
// CAMERA_CAP_FLAGS from common.xml; control command ids match the ones
// GCS-Engine's camera service uses (zoom 531, focus 532) plus the standard
// IMAGE/VIDEO_START_CAPTURE ids (2000/2500, stops 2001/2501).

export interface CameraDefinition {
  vendorName: string;
  modelName: string;
  firmwareVersion: string;
  focalLengthMm: number;
  horizontalFovDeg: number;
  verticalFovDeg: number;
  lensId: number;
  flags: number;
  resolutionH: number;
  resolutionV: number;
}

export interface CameraParseResult {
  definition: CameraDefinition | null;
  errors: string[];
}

export const CAMERA_CAP_FLAGS = {
  CAPTURE_VIDEO: 1,
  CAPTURE_IMAGE: 2,
  HAS_MODES: 4,
  CAN_CAPTURE_IMAGE_IN_VIDEO_MODE: 8,
  CAN_CAPTURE_VIDEO_IN_IMAGE_MODE: 16,
  HAS_IMAGE_SURVEY_MODE: 32,
  HAS_BASIC_ZOOM: 64,
  HAS_BASIC_FOCUS: 128,
  HAS_VIDEO_STREAM: 256,
  HAS_TRACKING_POINT: 512,
  HAS_TRACKING_RECTANGLE: 1024,
  HAS_TRACKING_GEO_STATUS: 2048,
  HAS_THERMAL_RANGE: 4096,
  HAS_MTI: 8192,
} as const;

function numField(r: Record<string, unknown>, key: string, errors: string[], label: string): number {
  const v = r[key];
  if (typeof v !== 'number' || !Number.isFinite(v)) {
    errors.push(`${label} must be a finite number.`);
    return NaN;
  }
  return v;
}

function strField(r: Record<string, unknown>, key: string, errors: string[], label: string): string {
  const v = r[key];
  if (typeof v !== 'string') {
    errors.push(`${label} must be a string.`);
    return '';
  }
  return v;
}

/** Accept a CAMERA_INFORMATION-shaped object (camelCase as produced by the
 *  generated definitions in this repo). Unknown extra fields are ignored. */
export function parseCameraDefinition(raw: unknown): CameraParseResult {
  const errors: string[] = [];
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw))
    return { definition: null, errors: ['Camera definition must be an object.'] };
  const r = raw as Record<string, unknown>;
  const vendorName = strField(r, 'vendorName', errors, 'vendorName');
  const modelName = strField(r, 'modelName', errors, 'modelName');
  const firmwareVersion = strField(r, 'firmwareVersion', errors, 'firmwareVersion');
  if (!vendorName.trim() && !modelName.trim()) errors.push('Camera definition needs a vendor or model name.');
  const focalLengthMm = numField(r, 'focalLengthMm', errors, 'focalLengthMm');
  if (Number.isFinite(focalLengthMm) && focalLengthMm <= 0) errors.push('focalLengthMm must be > 0.');
  const horizontalFovDeg = numField(r, 'horizontalFovDeg', errors, 'horizontalFovDeg');
  if (Number.isFinite(horizontalFovDeg) && !(horizontalFovDeg > 0 && horizontalFovDeg < 360))
    errors.push('horizontalFovDeg must be in (0, 360).');
  const verticalFovDeg = numField(r, 'verticalFovDeg', errors, 'verticalFovDeg');
  if (Number.isFinite(verticalFovDeg) && !(verticalFovDeg > 0 && verticalFovDeg < 360))
    errors.push('verticalFovDeg must be in (0, 360).');
  const lensId = numField(r, 'lensId', errors, 'lensId');
  if (Number.isFinite(lensId) && (!Number.isInteger(lensId) || lensId < 0)) errors.push('lensId must be an integer >= 0.');
  const flags = numField(r, 'flags', errors, 'flags');
  if (Number.isFinite(flags) && (!Number.isInteger(flags) || flags < 0)) errors.push('flags must be an integer >= 0.');
  const resolutionH = numField(r, 'resolutionH', errors, 'resolutionH');
  const resolutionV = numField(r, 'resolutionV', errors, 'resolutionV');
  for (const [label, v] of [['resolutionH', resolutionH], ['resolutionV', resolutionV]] as const)
    if (Number.isFinite(v) && (!Number.isInteger(v) || v < 0)) errors.push(`${label} must be an integer >= 0.`);
  if (errors.length) return { definition: null, errors };
  return {
    definition: { vendorName, modelName, firmwareVersion, focalLengthMm, horizontalFovDeg, verticalFovDeg, lensId, flags, resolutionH, resolutionV },
    errors,
  };
}

export type CaptureMode = 'image' | 'video' | 'image-survey' | 'image-in-video' | 'video-in-image';

export interface CameraCapabilities {
  captureModes: CaptureMode[];
  canCaptureImage: boolean;
  canCaptureVideo: boolean;
  hasBasicZoom: boolean;
  hasBasicFocus: boolean;
  hasVideoStream: boolean;
  hasModes: boolean;
}

export function capabilitiesFromDefinition(def: CameraDefinition): CameraCapabilities {
  const has = (bit: number) => (def.flags & bit) !== 0;
  const captureModes: CaptureMode[] = [];
  if (has(CAMERA_CAP_FLAGS.CAPTURE_IMAGE)) captureModes.push('image');
  if (has(CAMERA_CAP_FLAGS.CAPTURE_VIDEO)) captureModes.push('video');
  if (has(CAMERA_CAP_FLAGS.HAS_IMAGE_SURVEY_MODE)) captureModes.push('image-survey');
  if (has(CAMERA_CAP_FLAGS.CAN_CAPTURE_IMAGE_IN_VIDEO_MODE)) captureModes.push('image-in-video');
  if (has(CAMERA_CAP_FLAGS.CAN_CAPTURE_VIDEO_IN_IMAGE_MODE)) captureModes.push('video-in-image');
  return {
    captureModes,
    canCaptureImage: has(CAMERA_CAP_FLAGS.CAPTURE_IMAGE),
    canCaptureVideo: has(CAMERA_CAP_FLAGS.CAPTURE_VIDEO),
    hasBasicZoom: has(CAMERA_CAP_FLAGS.HAS_BASIC_ZOOM),
    hasBasicFocus: has(CAMERA_CAP_FLAGS.HAS_BASIC_FOCUS),
    hasVideoStream: has(CAMERA_CAP_FLAGS.HAS_VIDEO_STREAM),
    hasModes: has(CAMERA_CAP_FLAGS.HAS_MODES),
  };
}

export type CameraControlKind = 'set-zoom' | 'set-focus' | 'start-image-capture' | 'stop-image-capture' | 'start-video-capture' | 'stop-video-capture';

export interface CameraControlDescriptor {
  kind: CameraControlKind;
  /** MAV_CMD id */
  command: number;
  /** human-readable parameter meaning, in MAVLink param order */
  paramGuide: string[];
  /** percent 0..100, present only for zoom/focus descriptors */
  percentRange?: { min: number; max: number };
}

/** Control descriptors generated ONLY for capabilities the definition advertises. */
export function buildControlDescriptors(def: CameraDefinition): CameraControlDescriptor[] {
  const caps = capabilitiesFromDefinition(def);
  const out: CameraControlDescriptor[] = [];
  if (caps.hasBasicZoom)
    out.push({
      kind: 'set-zoom', command: 531,
      paramGuide: ['zoom type (2 = percent)', 'zoom percent', 'target component (0 = default)'],
      percentRange: { min: 0, max: 100 },
    });
  if (caps.hasBasicFocus)
    out.push({
      kind: 'set-focus', command: 532,
      paramGuide: ['focus type (2 = percent, 4 = auto)', 'focus percent (0 for auto)', 'target component (0 = default)'],
      percentRange: { min: 0, max: 100 },
    });
  if (caps.canCaptureImage) {
    out.push({ kind: 'start-image-capture', command: 2000, paramGuide: ['target camera id', 'interval s (0 = single)', 'total images (-1 = unlimited)', 'sequence number'] });
    out.push({ kind: 'stop-image-capture', command: 2001, paramGuide: ['target camera id'] });
  }
  if (caps.canCaptureVideo) {
    out.push({ kind: 'start-video-capture', command: 2500, paramGuide: ['stream id', 'status frequency Hz', 'target camera id'] });
    out.push({ kind: 'stop-video-capture', command: 2501, paramGuide: ['stream id'] });
  }
  return out;
}

export function validateZoomPercent(percent: number): string[] {
  return Number.isFinite(percent) && percent >= 0 && percent <= 100 ? [] : ['Zoom percent must be in [0, 100].'];
}

/**
 * Adapt a GCS-Engine CAMERA_INFORMATION telemetry snapshot value into a
 * CameraDefinition. Live snapshots encode firmwareVersion as a number and omit
 * FOV/lensId, so this helper preserves real reported capabilities/flags and
 * metadata without failing strict JSON schema validation.
 */
export function parseCameraInfoSnapshot(raw: unknown): CameraParseResult {
  const errors: string[] = [];
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw))
    return { definition: null, errors: ['Camera information snapshot must be an object.'] };
  const r = raw as Record<string, unknown>;
  const vendorName = typeof r.vendorName === 'string' ? r.vendorName : '';
  const modelName = typeof r.modelName === 'string' ? r.modelName : '';
  if (!vendorName.trim() && !modelName.trim()) errors.push('Camera information needs a vendor or model name.');
  const firmwareVersion =
    typeof r.firmwareVersion === 'string'
      ? r.firmwareVersion
      : typeof r.firmwareVersion === 'number' && Number.isFinite(r.firmwareVersion)
        ? String(r.firmwareVersion)
        : '';
  const flags = typeof r.flags === 'number' && Number.isInteger(r.flags) && r.flags >= 0 ? r.flags : NaN;
  if (!Number.isFinite(flags)) errors.push('flags must be an integer >= 0.');
  const focalLengthMm =
    typeof r.focalLengthMm === 'number' && Number.isFinite(r.focalLengthMm) && r.focalLengthMm >= 0
      ? r.focalLengthMm
      : 0;
  const horizontalFovDeg =
    typeof r.horizontalFovDeg === 'number' && Number.isFinite(r.horizontalFovDeg) && r.horizontalFovDeg > 0 && r.horizontalFovDeg < 360
      ? r.horizontalFovDeg
      : 0;
  const verticalFovDeg =
    typeof r.verticalFovDeg === 'number' && Number.isFinite(r.verticalFovDeg) && r.verticalFovDeg > 0 && r.verticalFovDeg < 360
      ? r.verticalFovDeg
      : 0;
  const lensId =
    typeof r.lensId === 'number' && Number.isInteger(r.lensId) && r.lensId >= 0 ? r.lensId : 0;
  const resolutionH =
    typeof r.resolutionH === 'number' && Number.isInteger(r.resolutionH) && r.resolutionH >= 0 ? r.resolutionH : 0;
  const resolutionV =
    typeof r.resolutionV === 'number' && Number.isInteger(r.resolutionV) && r.resolutionV >= 0 ? r.resolutionV : 0;
  if (errors.length) return { definition: null, errors };
  return {
    definition: {
      vendorName,
      modelName,
      firmwareVersion,
      focalLengthMm,
      horizontalFovDeg,
      verticalFovDeg,
      lensId,
      flags,
      resolutionH,
      resolutionV,
    },
    errors,
  };
}

export interface CameraXmlOption {
  name: string;
  value: string;
}

export interface CameraXmlParameter {
  name: string;
  type: string;
  description: string;
  defaultValue: string | null;
  min: number | null;
  max: number | null;
  step: number | null;
  options: CameraXmlOption[];
}

export interface CameraXmlDefinition {
  vendor: string;
  model: string;
  version: string;
  parameters: CameraXmlParameter[];
}

export interface CameraXmlParseResult {
  definition: CameraXmlDefinition | null;
  errors: string[];
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function xmlAttr(attrText: string, name: string): string | null {
  const re = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`);
  const m = re.exec(attrText);
  if (!m) return null;
  return decodeXmlEntities(m[1] ?? m[2] ?? '');
}

function xmlTagText(body: string, tag: string): string | null {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'i');
  const m = re.exec(body);
  return m ? decodeXmlEntities(m[1]!.trim()) : null;
}

const NUMERIC_CAMERA_PARAM_TYPES = new Set([
  'uint8', 'int8', 'uint16', 'int16', 'uint32', 'int32', 'uint64', 'int64', 'float', 'double',
]);
const CAMERA_PARAM_TYPES = new Set([
  ...NUMERIC_CAMERA_PARAM_TYPES,
  'char', 'string', 'bool', 'custom',
  'uint8_array', 'int8_array', 'uint16_array', 'int16_array',
  'uint32_array', 'int32_array', 'uint64_array', 'int64_array',
  'float_array', 'double_array',
]);

/**
 * Parse and validate a MAVLink camera definition XML document (<mavlinkcamera>).
 * Pure TypeScript so it runs identically in browser and Node tests.
 */
export function parseCameraDefinitionXml(xml: string): CameraXmlParseResult {
  const errors: string[] = [];
  if (typeof xml !== 'string' || !xml.trim()) {
    return { definition: null, errors: ['Camera definition XML is empty.'] };
  }
  if (/<!\s*(DOCTYPE|ENTITY)\b/i.test(xml)) {
    return { definition: null, errors: ['Camera definition XML must not contain DOCTYPE or ENTITY declarations.'] };
  }
  if (!/<mavlinkcamera\b/i.test(xml) || !/<\/mavlinkcamera\s*>/i.test(xml)) {
    return { definition: null, errors: ['Missing <mavlinkcamera> root element or closing tag.'] };
  }
  const defMatch = /<definition\b([^>]*)>/i.exec(xml);
  if (!defMatch) {
    return { definition: null, errors: ['Missing <definition> metadata element.'] };
  }
  const defAttrs = defMatch[1] ?? '';
  const vendor = xmlAttr(defAttrs, 'vendor')?.trim() ?? '';
  const model = xmlAttr(defAttrs, 'model')?.trim() ?? '';
  const version = xmlAttr(defAttrs, 'version')?.trim() ?? '';
  if (!vendor) errors.push('Missing required vendor attribute on <definition>.');
  if (!model) errors.push('Missing required model attribute on <definition>.');
  if (!/^\d+(\.\d+)?$/.test(version)) errors.push('Missing or invalid numeric version attribute on <definition>.');

  const parameters: CameraXmlParameter[] = [];
  const seenNames = new Set<string>();
  const paramRe = /<parameter\b([^>]*)(?:\/>|>([\s\S]*?)<\/parameter>)/gi;
  let match: RegExpExecArray | null;
  while ((match = paramRe.exec(xml)) !== null) {
    const attrs = match[1] ?? '';
    const body = match[2] ?? '';
    const name = xmlAttr(attrs, 'name')?.trim() ?? '';
    if (!name) {
      errors.push('Skipped <parameter> missing a name attribute.');
      continue;
    }
    if (seenNames.has(name)) {
      errors.push(`Duplicate parameter name ${name}.`);
      continue;
    }
    seenNames.add(name);
    const type = xmlAttr(attrs, 'type')?.trim().toLowerCase() ?? '';
    if (!CAMERA_PARAM_TYPES.has(type)) {
      errors.push(`Parameter ${name} has unsupported or missing type "${type}".`);
      continue;
    }
    const numeric = NUMERIC_CAMERA_PARAM_TYPES.has(type);
    const readNum = (field: string): number | null => {
      const raw = xmlAttr(attrs, field);
      if (raw === null || raw.trim() === '') return null;
      const n = Number(raw);
      if (!Number.isFinite(n)) {
        errors.push(`Parameter ${name} has non-numeric ${field}="${raw}".`);
        return null;
      }
      return n;
    };
    const min = readNum('min');
    const max = readNum('max');
    const step = readNum('step');
    if (min !== null && max !== null && min > max) {
      errors.push(`Parameter ${name} has min ${min} greater than max ${max}.`);
    }
    if (step !== null && step <= 0) {
      errors.push(`Parameter ${name} has non-positive step ${step}.`);
    }
    const defaultValue = xmlAttr(attrs, 'default');
    if (numeric && defaultValue !== null && defaultValue.trim() !== '') {
      const d = Number(defaultValue);
      if (!Number.isFinite(d)) {
        errors.push(`Parameter ${name} has non-numeric default "${defaultValue}".`);
      } else if ((min !== null && d < min) || (max !== null && d > max)) {
        errors.push(`Parameter ${name} default ${d} is outside [${min}, ${max}].`);
      }
    }
    const description = xmlTagText(body, 'description') ?? name;
    const options: CameraXmlOption[] = [];
    const optionValues = new Set<string>();
    const optionNames = new Set<string>();
    const optRe = /<option\b([^>]*)(?:\/>|>[\s\S]*?<\/option>)/gi;
    let optMatch: RegExpExecArray | null;
    while ((optMatch = optRe.exec(body)) !== null) {
      const oAttrs = optMatch[1] ?? '';
      const oValue = xmlAttr(oAttrs, 'value');
      const oName = xmlAttr(oAttrs, 'name') ?? oValue;
      if (oValue === null || oName === null || oName.trim() === '') {
        errors.push(`Parameter ${name} has an <option> without a value.`);
        continue;
      }
      if (numeric) {
        const v = Number(oValue);
        if (!Number.isFinite(v)) {
          errors.push(`Parameter ${name} option "${oValue}" is not numeric.`);
          continue;
        }
        if ((min !== null && v < min) || (max !== null && v > max)) {
          errors.push(`Parameter ${name} option ${v} is outside [${min}, ${max}].`);
          continue;
        }
      }
      if (optionValues.has(oValue) || optionNames.has(oName)) {
        errors.push(`Parameter ${name} has duplicate option ${oName}.`);
        continue;
      }
      optionValues.add(oValue);
      optionNames.add(oName);
      options.push({ name: oName, value: oValue });
    }
    parameters.push({ name, type, description, defaultValue, min, max, step, options });
  }
  if (errors.length > 0) {
    return { definition: null, errors };
  }
  return {
    definition: { vendor, model, version, parameters },
    errors,
  };
}
