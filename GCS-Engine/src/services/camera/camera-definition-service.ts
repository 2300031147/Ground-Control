import { lookup as dnsLookupDefault } from 'node:dns/promises';
import { isIP } from 'node:net';
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { GcsError } from '../../models/index.js';
import type { MavlinkRouter } from '../../protocol/index.js';

/**
 * Camera definition XML fetch & MAVLink PARAM_EXT read/write service (Task 062).
 *
 * - `fetchCameraDefinitionXml`: validates scheme (`http:`/`https:`), enforces SSRF
 *   guards against private/loopback/link-local/metadata IP targets (with explicit
 *   `allowPrivateHosts` opt-in for LAN camera rigs), bounds response size and timeout,
 *   and validates a `<mavlinkcamera>` root element without executing fetched content.
 * - `CameraParamService`: component-isolated MAVLink `PARAM_EXT_REQUEST_READ` (320),
 *   `PARAM_EXT_REQUEST_LIST` (321), `PARAM_EXT_VALUE` (322), `PARAM_EXT_SET` (323),
 *   and `PARAM_EXT_ACK` (324) workflow with explicit `accepted: false` handling for
 *   `PARAM_ACK_VALUE_UNSUPPORTED` / `PARAM_ACK_FAILED` / `PARAM_ACK_IN_PROGRESS`.
 */

export const CAMERA_PARAM_MSG_ID = {
  PARAM_EXT_REQUEST_READ: 320,
  PARAM_EXT_REQUEST_LIST: 321,
  PARAM_EXT_VALUE: 322,
  PARAM_EXT_SET: 323,
  PARAM_EXT_ACK: 324,
} as const;

export const PARAM_EXT_ACK_RESULT = {
  ACCEPTED: 0,
  VALUE_UNSUPPORTED: 1,
  FAILED: 2,
  IN_PROGRESS: 3,
} as const;

export type ParamExtAckStatus = 'ACCEPTED' | 'VALUE_UNSUPPORTED' | 'FAILED' | 'IN_PROGRESS' | 'UNKNOWN';

export const MAV_PARAM_EXT_TYPE = {
  UINT8: 1,
  INT8: 2,
  UINT16: 3,
  INT16: 4,
  UINT32: 5,
  INT32: 6,
  UINT64: 7,
  INT64: 8,
  REAL32: 9,
  REAL64: 10,
  CUSTOM: 11,
} as const;

const DEFAULT_MAX_BYTES = 512 * 1024; // 512 KiB
const DEFAULT_TIMEOUT_MS = 5_000;
const DEFAULT_MAX_REDIRECTS = 3;

const BLOCKED_METADATA_HOSTS = new Set([
  'metadata.google.internal',
  'metadata.goog',
  'metadata.azure.internal',
]);

export type DnsLookupFn = (hostname: string) => Promise<Array<{ address: string; family: number }>>;

export interface FetchCameraDefinitionOptions {
  /** Opt in to private/loopback RFC1918 targets (e.g. local 192.168.x.x camera rigs). Cloud metadata IPs remain blocked. */
  allowPrivateHosts?: boolean;
  /** Maximum response body size in bytes (default: 512 KiB). */
  maxBytes?: number;
  /** Fetch timeout in ms (default: 5000). */
  timeoutMs?: number;
  /** Maximum HTTP redirects to follow (default: 3). Each redirect is re-validated against SSRF rules. */
  maxRedirects?: number;
  /** Injectable fetch implementation for testing. */
  fetchImpl?: typeof fetch;
  /** Optional injectable DNS lookup function for hostname SSRF verification. */
  dnsLookup?: DnsLookupFn;
}

export interface CameraDefinitionResult {
  uri: string;
  finalUri: string;
  xml: string;
  byteLength: number;
  contentType: string | null;
  vendor: string | null;
  model: string | null;
  version: string | null;
}

function parseIpv4Octets(ip: string): [number, number, number, number] | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return nums as [number, number, number, number];
}

function isMetadataIpv4(ip: string): boolean {
  const octets = parseIpv4Octets(ip);
  if (!octets) return false;
  // AWS / GCP / Azure IMDS 169.254.169.254
  return octets[0] === 169 && octets[1] === 254 && octets[2] === 169 && octets[3] === 254;
}

function isPrivateOrRestrictedIpv4(ip: string): boolean {
  const octets = parseIpv4Octets(ip);
  if (!octets) return false;
  const [a, b] = octets;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // RFC1918
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
  if (a === 127) return true; // Loopback
  if (a === 169 && b === 254) return true; // Link-local / metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918
  if (a === 192 && b === 168) return true; // RFC1918
  if (a === 198 && (b === 18 || b === 19)) return true; // Benchmarking
  if (a >= 224) return true; // Multicast & reserved
  return false;
}

function normalizeHostname(hostname: string): string {
  const stripped = hostname.startsWith('[') && hostname.endsWith(']') ? hostname.slice(1, -1) : hostname;
  return stripped.toLowerCase().replace(/\.$/, '');
}

function extractMappedIpv4(ipv6: string): string | null {
  const lower = ipv6.toLowerCase();
  const dottedMatch = /^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/.exec(lower);
  if (dottedMatch) return dottedMatch[1]!;
  // Handle Node URL normalized hex form like `::ffff:7f00:1` or `::ffff:a9fe:a9fe`
  const hexMatch = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(lower);
  if (hexMatch) {
    const hi = parseInt(hexMatch[1]!, 16);
    const lo = parseInt(hexMatch[2]!, 16);
    return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
  }
  return null;
}

function checkIpAddress(ip: string, allowPrivateHosts: boolean): string | null {
  const version = isIP(ip);
  if (version === 4) {
    if (isMetadataIpv4(ip)) {
      return `Blocked cloud metadata IP address: ${ip}`;
    }
    if (!allowPrivateHosts && isPrivateOrRestrictedIpv4(ip)) {
      return `Blocked private/restricted IP address: ${ip}`;
    }
    return null;
  }
  if (version === 6) {
    const lower = ip.toLowerCase();
    const mapped = extractMappedIpv4(lower);
    if (mapped) {
      return checkIpAddress(mapped, allowPrivateHosts);
    }
    if (!allowPrivateHosts) {
      if (lower === '::' || lower === '::1') {
        return `Blocked loopback/unspecified IPv6 address: ${ip}`;
      }
      if (/^f[cd][0-9a-f]{2}:/.test(lower) || /^f[cd][0-9a-f]{0,1}$/.test(lower)) {
        return `Blocked private IPv6 ULA address: ${ip}`;
      }
      if (/^fe[89ab][0-9a-f]:/.test(lower)) {
        return `Blocked link-local IPv6 address: ${ip}`;
      }
      if (/^ff[0-9a-f]{2}:/.test(lower)) {
        return `Blocked multicast IPv6 address: ${ip}`;
      }
    }
    return null;
  }
  return null;
}

async function validateTargetUrl(
  rawUri: string,
  allowPrivateHosts: boolean,
  dnsLookup?: DnsLookupFn,
): Promise<URL> {
  let url: URL;
  try {
    url = new URL(rawUri);
  } catch (err) {
    throw new GcsError('VALIDATION_ERROR', `Invalid camera definition URI: ${rawUri}`, { cause: err });
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new GcsError(
      'VALIDATION_ERROR',
      `Unsupported camera definition URI scheme "${url.protocol}"; only http: and https: are allowed`,
    );
  }

  if (url.username || url.password) {
    throw new GcsError('VALIDATION_ERROR', 'Camera definition URI must not contain embedded credentials');
  }

  const host = normalizeHostname(url.hostname);
  if (!host) {
    throw new GcsError('VALIDATION_ERROR', 'Camera definition URI is missing a hostname');
  }

  // Always block cloud metadata hostnames even if allowPrivateHosts is enabled.
  if (BLOCKED_METADATA_HOSTS.has(host)) {
    throw new GcsError('VALIDATION_ERROR', `Blocked cloud metadata host: ${host}`);
  }

  const ipVersion = isIP(host);
  if (ipVersion !== 0) {
    const blocked = checkIpAddress(host, allowPrivateHosts);
    if (blocked) {
      throw new GcsError('VALIDATION_ERROR', blocked);
    }
    return url;
  }

  if (!allowPrivateHosts && (host === 'localhost' || host.endsWith('.localhost'))) {
    throw new GcsError('VALIDATION_ERROR', `Blocked loopback hostname: ${host}`);
  }

  if (dnsLookup) {
    let records: Array<{ address: string; family: number }>;
    try {
      records = await dnsLookup(host);
    } catch (err) {
      throw new GcsError('TRANSPORT_ERROR', `DNS lookup failed for camera host ${host}`, { cause: err });
    }
    if (records.length === 0) {
      throw new GcsError('TRANSPORT_ERROR', `DNS lookup returned no addresses for camera host ${host}`);
    }
    for (const rec of records) {
      const blocked = checkIpAddress(rec.address, allowPrivateHosts);
      if (blocked) {
        throw new GcsError('VALIDATION_ERROR', `Host ${host} resolved to restricted address: ${blocked}`);
      }
    }
  }

  return url;
}

async function readResponseWithLimit(response: Response, maxBytes: number): Promise<Uint8Array> {
  const contentLengthHeader = response.headers.get('content-length');
  if (contentLengthHeader) {
    const declared = Number(contentLengthHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      throw new GcsError(
        'VALIDATION_ERROR',
        `Camera definition response exceeds maxBytes limit (${declared} > ${maxBytes})`,
      );
    }
  }

  if (response.body && typeof response.body.getReader === 'function') {
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => {});
          throw new GcsError(
            'VALIDATION_ERROR',
            `Camera definition response exceeded maxBytes limit (${total} > ${maxBytes})`,
          );
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock?.();
    }
    const combined = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      combined.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return combined;
  }

  const buffer = new Uint8Array(await response.arrayBuffer());
  if (buffer.byteLength > maxBytes) {
    throw new GcsError(
      'VALIDATION_ERROR',
      `Camera definition response exceeded maxBytes limit (${buffer.byteLength} > ${maxBytes})`,
    );
  }
  return buffer;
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

function parseAndValidateCameraXml(xmlRaw: string): {
  vendor: string | null;
  model: string | null;
  version: string | null;
} {
  const xml = xmlRaw.replace(/^\uFEFF/, '');
  if (!xml.trim()) {
    throw new GcsError('VALIDATION_ERROR', 'Camera definition XML is empty');
  }
  if (/<!\s*(DOCTYPE|ENTITY)\b/i.test(xml)) {
    throw new GcsError('VALIDATION_ERROR', 'Camera definition XML must not contain DOCTYPE or ENTITY declarations');
  }
  const wellFormed = XMLValidator.validate(xml);
  if (wellFormed !== true) {
    const detail =
      typeof wellFormed === 'object' && wellFormed && 'err' in wellFormed
        ? `: ${String((wellFormed as { err?: { msg?: string } }).err?.msg ?? 'malformed XML')}`
        : '';
    throw new GcsError('VALIDATION_ERROR', `Camera definition XML is malformed${detail}`);
  }

  const parser = new XMLParser({
    processEntities: false,
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
    textNodeName: '#text',
  });

  let doc: Record<string, unknown>;
  try {
    doc = parser.parse(xml) as Record<string, unknown>;
  } catch (err) {
    throw new GcsError('VALIDATION_ERROR', 'Failed to parse camera definition XML', { cause: err });
  }

  const root = doc?.mavlinkcamera as Record<string, unknown> | undefined;
  if (!root || typeof root !== 'object') {
    throw new GcsError('VALIDATION_ERROR', 'Camera definition XML missing required <mavlinkcamera> root element');
  }

  const def = (root.definition ?? {}) as Record<string, unknown>;
  const readStr = (obj: Record<string, unknown>, ...keys: string[]): string | null => {
    for (const key of keys) {
      const val = obj[key];
      if (typeof val === 'string' && val.trim().length > 0) return val.trim();
      if (typeof val === 'number') return String(val);
    }
    return null;
  };
  const asArray = (v: unknown): unknown[] => (v === undefined || v === null ? [] : Array.isArray(v) ? v : [v]);

  if (!def || typeof def !== 'object' || Object.keys(def).length === 0) {
    throw new GcsError('VALIDATION_ERROR', 'Camera definition XML missing <definition> metadata');
  }
  const vendor = readStr(def, '@_vendor', 'vendor') ?? readStr(root, '@_vendor', 'vendor');
  const model = readStr(def, '@_model', 'model') ?? readStr(root, '@_model', 'model');
  const version = readStr(def, '@_version', 'version') ?? readStr(root, '@_version', 'version');
  if (!vendor) throw new GcsError('VALIDATION_ERROR', 'Camera definition XML missing required vendor attribute');
  if (!model) throw new GcsError('VALIDATION_ERROR', 'Camera definition XML missing required model attribute');
  if (!version || !/^\d+(\.\d+)?$/.test(version)) {
    throw new GcsError('VALIDATION_ERROR', 'Camera definition XML missing required numeric version attribute');
  }

  const parametersNode = def.parameters as Record<string, unknown> | undefined;
  const rawParams =
    parametersNode && typeof parametersNode === 'object' ? asArray(parametersNode.parameter) : [];
  const seenNames = new Set<string>();
  for (const raw of rawParams) {
    if (!raw || typeof raw !== 'object') {
      throw new GcsError('VALIDATION_ERROR', 'Camera definition contains an invalid <parameter> entry');
    }
    const p = raw as Record<string, unknown>;
    const name = readStr(p, '@_name', 'name');
    if (!name) throw new GcsError('VALIDATION_ERROR', 'Camera definition <parameter> is missing a name attribute');
    if (seenNames.has(name)) {
      throw new GcsError('VALIDATION_ERROR', `Camera definition has duplicate parameter name ${name}`);
    }
    seenNames.add(name);
    const type = (readStr(p, '@_type', 'type') ?? '').toLowerCase();
    if (!CAMERA_PARAM_TYPES.has(type)) {
      throw new GcsError(
        'VALIDATION_ERROR',
        `Camera definition parameter ${name} has unsupported type "${type || '(missing)'}"`,
      );
    }
    const numeric = NUMERIC_CAMERA_PARAM_TYPES.has(type);
    const readNum = (attr: string): number | null => {
      const rawValue = readStr(p, `@_${attr}`, attr);
      if (rawValue === null) return null;
      const n = Number(rawValue);
      if (!Number.isFinite(n)) {
        throw new GcsError('VALIDATION_ERROR', `Camera definition parameter ${name} has non-numeric ${attr}="${rawValue}"`);
      }
      return n;
    };
    const min = readNum('min');
    const max = readNum('max');
    const step = readNum('step');
    if (min !== null && max !== null && min > max) {
      throw new GcsError('VALIDATION_ERROR', `Camera definition parameter ${name} has min ${min} greater than max ${max}`);
    }
    if (step !== null && step <= 0) {
      throw new GcsError('VALIDATION_ERROR', `Camera definition parameter ${name} has non-positive step ${step}`);
    }
    const defaultRaw = readStr(p, '@_default', 'default');
    if (numeric && defaultRaw !== null) {
      const d = Number(defaultRaw);
      if (!Number.isFinite(d)) {
        throw new GcsError('VALIDATION_ERROR', `Camera definition parameter ${name} has non-numeric default "${defaultRaw}"`);
      }
      if ((min !== null && d < min) || (max !== null && d > max)) {
        throw new GcsError('VALIDATION_ERROR', `Camera definition parameter ${name} default ${d} is outside [${min}, ${max}]`);
      }
    }
    const optionValues = new Set<string>();
    const optionNames = new Set<string>();
    for (const rawOption of asArray(p.option)) {
      if (!rawOption || typeof rawOption !== 'object') {
        throw new GcsError('VALIDATION_ERROR', `Camera definition parameter ${name} has an invalid <option>`);
      }
      const o = rawOption as Record<string, unknown>;
      const value = readStr(o, '@_value', 'value');
      const optionName = readStr(o, '@_name', 'name') ?? value;
      if (value === null || !optionName) {
        throw new GcsError('VALIDATION_ERROR', `Camera definition parameter ${name} has an <option> without a value`);
      }
      if (numeric) {
        const v = Number(value);
        if (!Number.isFinite(v)) {
          throw new GcsError('VALIDATION_ERROR', `Camera definition parameter ${name} option "${value}" is not numeric`);
        }
        if ((min !== null && v < min) || (max !== null && v > max)) {
          throw new GcsError('VALIDATION_ERROR', `Camera definition parameter ${name} option ${v} is outside [${min}, ${max}]`);
        }
      }
      if (optionValues.has(value) || optionNames.has(optionName)) {
        throw new GcsError('VALIDATION_ERROR', `Camera definition parameter ${name} has duplicate option ${optionName}`);
      }
      optionValues.add(value);
      optionNames.add(optionName);
    }
  }

  return { vendor, model, version };
}

/**
 * Safely fetch and validate a MAVLink camera definition XML document.
 * Never executes fetched content.
 */
export async function fetchCameraDefinitionXml(
  uri: string,
  opts: FetchCameraDefinitionOptions = {},
): Promise<CameraDefinitionResult> {
  const allowPrivateHosts = opts.allowPrivateHosts ?? false;
  const maxBytes = opts.maxBytes ?? DEFAULT_MAX_BYTES;
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxRedirects = opts.maxRedirects ?? DEFAULT_MAX_REDIRECTS;
  const fetchImpl = opts.fetchImpl ?? globalThis.fetch;
  // Run real DNS lookup by default for live fetches; skip implicit DNS when a stub fetch is injected without dnsLookup.
  const dnsLookup: DnsLookupFn | undefined =
    opts.dnsLookup ?? (fetchImpl === globalThis.fetch ? (h) => dnsLookupDefault(h, { all: true }) : undefined);

  let currentUri = uri;
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(new GcsError('TIMEOUT', `Camera definition fetch timed out after ${timeoutMs}ms`));
  }, timeoutMs);
  timer.unref?.();

  try {
    for (let redirects = 0; redirects <= maxRedirects; redirects++) {
      const targetUrl = await validateTargetUrl(currentUri, allowPrivateHosts, dnsLookup);

      let response: Response;
      try {
        response = await fetchImpl(targetUrl.toString(), {
          method: 'GET',
          redirect: 'manual',
          signal: controller.signal,
          headers: { Accept: 'application/xml, text/xml;q=0.9, */*;q=0.1' },
        });
      } catch (err) {
        if (controller.signal.aborted) {
          throw new GcsError('TIMEOUT', `Camera definition fetch timed out after ${timeoutMs}ms`, { cause: err });
        }
        throw new GcsError('TRANSPORT_ERROR', `Failed to fetch camera definition XML: ${String(err)}`, {
          cause: err,
        });
      }

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location) {
          throw new GcsError('PROTOCOL_ERROR', `Redirect response (${response.status}) missing Location header`);
        }
        if (redirects >= maxRedirects) {
          throw new GcsError('VALIDATION_ERROR', `Camera definition exceeded maximum redirects (${maxRedirects})`);
        }
        currentUri = new URL(location, targetUrl).toString();
        continue;
      }

      if (!response.ok) {
        throw new GcsError(
          'TRANSPORT_ERROR',
          `Camera definition fetch returned HTTP ${response.status} ${response.statusText}`,
        );
      }

      const bytes = await readResponseWithLimit(response, maxBytes);
      const xml = Buffer.from(bytes).toString('utf8');
      const meta = parseAndValidateCameraXml(xml);

      return {
        uri,
        finalUri: targetUrl.toString(),
        xml,
        byteLength: bytes.byteLength,
        contentType: response.headers.get('content-type'),
        vendor: meta.vendor,
        model: meta.model,
        version: meta.version,
      };
    }

    throw new GcsError('VALIDATION_ERROR', `Camera definition exceeded maximum redirects (${maxRedirects})`);
  } finally {
    clearTimeout(timer);
  }
}

// ---------------------------------------------------------------------------
// MAVLink PARAM_EXT camera parameter service
// ---------------------------------------------------------------------------

export type CameraParamOutboundMessageName =
  | 'PARAM_EXT_REQUEST_READ'
  | 'PARAM_EXT_REQUEST_LIST'
  | 'PARAM_EXT_SET';

export interface CameraParamInboundPacket {
  sysId: number;
  compId: number;
  msgId: number;
  msgName?: string;
  fields: Record<string, unknown>;
}

export interface CameraParamTransport {
  sendMessage(msgName: CameraParamOutboundMessageName, fields: Record<string, unknown>): Promise<void>;
  onPacket(handler: (pkt: CameraParamInboundPacket) => void): () => void;
}

/** Adapter binding a `MavlinkRouter` + `linkId` to `CameraParamTransport`. */
export function createCameraParamTransport(router: MavlinkRouter, linkId: string): CameraParamTransport {
  return {
    sendMessage: async (msgName, fields) => {
      await router.sendMessage(linkId, msgName, fields);
    },
    onPacket: (handler) =>
      router.onPacket(({ linkId: pktLinkId, packet }) => {
        if (pktLinkId !== linkId) return;
        handler({
          sysId: packet.sysId,
          compId: packet.compId,
          msgId: packet.msgId,
          msgName: packet.msgName,
          fields: packet.fields,
        });
      }),
  };
}

export interface CameraExtParamValue {
  systemId: number;
  componentId: number;
  paramId: string;
  paramValue: string;
  paramType: number;
  paramIndex: number;
  paramCount: number;
}

export interface CameraParamListResult {
  systemId: number;
  componentId: number;
  totalExpected: number;
  receivedCount: number;
  missingIndices: number[];
  complete: boolean;
  params: CameraExtParamValue[];
}

export interface CameraParamSetInput {
  paramId: string;
  paramValue: string;
  paramType?: number;
}

export interface CameraParamSetResult {
  systemId: number;
  componentId: number;
  paramId: string;
  requestedValue: string;
  paramValue: string;
  paramType: number;
  result: number;
  status: ParamExtAckStatus;
  accepted: boolean;
  valueMatched: boolean;
  readbackValue?: string;
}

function cleanCString(raw: unknown): string {
  return String(raw ?? '').replace(/\0+$/, '');
}

function mapAckStatus(result: number): ParamExtAckStatus {
  switch (result) {
    case PARAM_EXT_ACK_RESULT.ACCEPTED:
      return 'ACCEPTED';
    case PARAM_EXT_ACK_RESULT.VALUE_UNSUPPORTED:
      return 'VALUE_UNSUPPORTED';
    case PARAM_EXT_ACK_RESULT.FAILED:
      return 'FAILED';
    case PARAM_EXT_ACK_RESULT.IN_PROGRESS:
      return 'IN_PROGRESS';
    default:
      return 'UNKNOWN';
  }
}

/**
 * Pack a typed `MAV_PARAM_EXT_TYPE` value into its 128-byte little-endian wire buffer
 * per MAVLink `PARAM_EXT_SET`/`PARAM_EXT_VALUE` specification (#062).
 */
export function encodeParamExtValue(value: number | string, paramType: number): Buffer {
  const buf = Buffer.alloc(128, 0);
  if (paramType === MAV_PARAM_EXT_TYPE.CUSTOM || typeof value === 'string' && !Number.isFinite(Number(value))) {
    const bytes = Buffer.from(String(value), 'utf8');
    bytes.subarray(0, 128).copy(buf, 0);
    return buf;
  }
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) throw new GcsError('VALIDATION_ERROR', `Invalid numeric PARAM_EXT value: ${String(value)}`);
  switch (paramType) {
    case MAV_PARAM_EXT_TYPE.UINT8: buf.writeUInt8(n >>> 0 & 0xff, 0); break;
    case MAV_PARAM_EXT_TYPE.INT8: buf.writeInt8(Math.trunc(n), 0); break;
    case MAV_PARAM_EXT_TYPE.UINT16: buf.writeUInt16LE(n >>> 0 & 0xffff, 0); break;
    case MAV_PARAM_EXT_TYPE.INT16: buf.writeInt16LE(Math.trunc(n), 0); break;
    case MAV_PARAM_EXT_TYPE.UINT32: buf.writeUInt32LE(n >>> 0, 0); break;
    case MAV_PARAM_EXT_TYPE.INT32: buf.writeInt32LE(Math.trunc(n), 0); break;
    case MAV_PARAM_EXT_TYPE.UINT64: buf.writeBigUInt64LE(BigInt(Math.trunc(n)), 0); break;
    case MAV_PARAM_EXT_TYPE.INT64: buf.writeBigInt64LE(BigInt(Math.trunc(n)), 0); break;
    case MAV_PARAM_EXT_TYPE.REAL32: buf.writeFloatLE(n, 0); break;
    case MAV_PARAM_EXT_TYPE.REAL64: buf.writeDoubleLE(n, 0); break;
    default: {
      const bytes = Buffer.from(String(value), 'utf8');
      bytes.subarray(0, 128).copy(buf, 0);
    }
  }
  return buf;
}

/**
 * Unpack a typed `MAV_PARAM_EXT_TYPE` value from its 128-byte little-endian wire buffer.
 */
export function decodeParamExtValue(raw: Uint8Array, paramType: number): number | string {
  const buf = Buffer.alloc(128, 0);
  Buffer.from(raw).subarray(0, 128).copy(buf, 0);
  switch (paramType) {
    case MAV_PARAM_EXT_TYPE.UINT8: return buf.readUInt8(0);
    case MAV_PARAM_EXT_TYPE.INT8: return buf.readInt8(0);
    case MAV_PARAM_EXT_TYPE.UINT16: return buf.readUInt16LE(0);
    case MAV_PARAM_EXT_TYPE.INT16: return buf.readInt16LE(0);
    case MAV_PARAM_EXT_TYPE.UINT32: return buf.readUInt32LE(0);
    case MAV_PARAM_EXT_TYPE.INT32: return buf.readInt32LE(0);
    case MAV_PARAM_EXT_TYPE.UINT64: return Number(buf.readBigUInt64LE(0));
    case MAV_PARAM_EXT_TYPE.INT64: return Number(buf.readBigInt64LE(0));
    case MAV_PARAM_EXT_TYPE.REAL32: return buf.readFloatLE(0);
    case MAV_PARAM_EXT_TYPE.REAL64: return buf.readDoubleLE(0);
    case MAV_PARAM_EXT_TYPE.CUSTOM:
    default:
      return cleanCString(buf.toString('utf8'));
  }
}

export class CameraParamService {
  constructor(private readonly transport: CameraParamTransport) {}

  /**
   * Request and collect all `PARAM_EXT_VALUE` (322) parameters for a specific
   * `(targetSystem, targetComponent)` using `PARAM_EXT_REQUEST_LIST` (321).
   */
  async listParams(
    targetSystem: number,
    targetComponent: number,
    opts: { timeoutMs?: number } = {},
  ): Promise<CameraParamListResult> {
    const timeoutMs = opts.timeoutMs ?? 4_000;
    const received = new Map<number, CameraExtParamValue>();
    let totalExpected = 0;

    return new Promise<CameraParamListResult>((resolve, reject) => {
      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        unsub();
        const missingIndices: number[] = [];
        for (let i = 0; i < totalExpected; i++) {
          if (!received.has(i)) missingIndices.push(i);
        }
        resolve({
          systemId: targetSystem,
          componentId: targetComponent,
          totalExpected,
          receivedCount: received.size,
          missingIndices,
          complete: totalExpected > 0 && missingIndices.length === 0,
          params: [...received.values()].sort((a, b) => a.paramIndex - b.paramIndex),
        });
      };

      const unsub = this.transport.onPacket((pkt) => {
        if (finished) return;
        if (pkt.sysId !== targetSystem || pkt.compId !== targetComponent) return;
        if (pkt.msgId !== CAMERA_PARAM_MSG_ID.PARAM_EXT_VALUE && pkt.msgName !== 'PARAM_EXT_VALUE') return;

        const val: CameraExtParamValue = {
          systemId: pkt.sysId,
          componentId: pkt.compId,
          paramId: cleanCString(pkt.fields.param_id),
          paramValue: cleanCString(pkt.fields.param_value),
          paramType: Number(pkt.fields.param_type ?? MAV_PARAM_EXT_TYPE.CUSTOM),
          paramIndex: Number(pkt.fields.param_index ?? 0),
          paramCount: Number(pkt.fields.param_count ?? 0),
        };
        if (val.paramCount <= 0 || val.paramIndex < 0 || val.paramIndex >= val.paramCount) return;

        totalExpected = val.paramCount;
        received.set(val.paramIndex, val);
        if (received.size >= totalExpected) finish();
      });

      const timer = setTimeout(finish, timeoutMs);
      timer.unref?.();

      this.transport
        .sendMessage('PARAM_EXT_REQUEST_LIST', {
          target_system: targetSystem,
          target_component: targetComponent,
        })
        .catch((err) => {
          if (finished) return;
          finished = true;
          clearTimeout(timer);
          unsub();
          reject(err);
        });
    });
  }

  /**
   * Read a single extended parameter from `(targetSystem, targetComponent)` using
   * `PARAM_EXT_REQUEST_READ` (320), matching `PARAM_EXT_VALUE` (322).
   */
  async readParam(
    targetSystem: number,
    targetComponent: number,
    ref: { paramId: string } | { paramIndex: number },
    opts: { timeoutMs?: number } = {},
  ): Promise<CameraExtParamValue> {
    const timeoutMs = opts.timeoutMs ?? 2_000;
    const byId = 'paramId' in ref;
    const requestedId = byId ? ref.paramId : '';
    const requestedIndex = byId ? -1 : ref.paramIndex;

    if (byId && (Buffer.byteLength(requestedId, 'utf8') === 0 || Buffer.byteLength(requestedId, 'utf8') > 16)) {
      throw new GcsError('VALIDATION_ERROR', `Invalid paramId length: "${requestedId}" (must be 1..16 bytes)`);
    }
    if (!byId && (!Number.isInteger(requestedIndex) || requestedIndex < 0)) {
      throw new GcsError('VALIDATION_ERROR', `Invalid paramIndex: ${requestedIndex}`);
    }

    return new Promise<CameraExtParamValue>((resolve, reject) => {
      let finished = false;
      const cleanup = () => {
        clearTimeout(timer);
        unsub();
      };

      const unsub = this.transport.onPacket((pkt) => {
        if (finished) return;
        if (pkt.sysId !== targetSystem || pkt.compId !== targetComponent) return;
        if (pkt.msgId !== CAMERA_PARAM_MSG_ID.PARAM_EXT_VALUE && pkt.msgName !== 'PARAM_EXT_VALUE') return;

        const val: CameraExtParamValue = {
          systemId: pkt.sysId,
          componentId: pkt.compId,
          paramId: cleanCString(pkt.fields.param_id),
          paramValue: cleanCString(pkt.fields.param_value),
          paramType: Number(pkt.fields.param_type ?? MAV_PARAM_EXT_TYPE.CUSTOM),
          paramIndex: Number(pkt.fields.param_index ?? 0),
          paramCount: Number(pkt.fields.param_count ?? 0),
        };

        const matches = byId ? val.paramId === requestedId : val.paramIndex === requestedIndex;
        if (!matches) return;

        finished = true;
        cleanup();
        resolve(val);
      });

      const timer = setTimeout(() => {
        if (finished) return;
        finished = true;
        cleanup();
        const label = byId ? requestedId : `#${requestedIndex}`;
        reject(
          new GcsError(
            'TIMEOUT',
            `PARAM_EXT_REQUEST_READ timed out for ${label} on ${targetSystem}:${targetComponent}`,
          ),
        );
      }, timeoutMs);
      timer.unref?.();

      this.transport
        .sendMessage('PARAM_EXT_REQUEST_READ', {
          target_system: targetSystem,
          target_component: targetComponent,
          param_id: requestedId,
          param_index: requestedIndex,
        })
        .catch((err) => {
          if (finished) return;
          finished = true;
          cleanup();
          reject(err);
        });
    });
  }

  /**
   * Set an extended parameter on `(targetSystem, targetComponent)` using
   * `PARAM_EXT_SET` (323), validating `PARAM_EXT_ACK` (324).
   *
   * Explicitly returns `accepted: false` for `PARAM_ACK_VALUE_UNSUPPORTED`,
   * `PARAM_ACK_FAILED`, `PARAM_ACK_IN_PROGRESS`, or when the acknowledged value
   * does not match the requested value.
   */
  async setParam(
    targetSystem: number,
    targetComponent: number,
    input: CameraParamSetInput,
    opts: { timeoutMs?: number; verifyReadback?: boolean; waitOnInProgress?: boolean } = {},
  ): Promise<CameraParamSetResult> {
    const idLen = Buffer.byteLength(input.paramId, 'utf8');
    if (idLen === 0 || idLen > 16) {
      throw new GcsError('VALIDATION_ERROR', `Invalid paramId length: "${input.paramId}" (must be 1..16 bytes)`);
    }
    const valLen = Buffer.byteLength(input.paramValue, 'utf8');
    if (valLen > 128) {
      throw new GcsError('VALIDATION_ERROR', `paramValue exceeds 128-byte MAVLink limit (${valLen} bytes)`);
    }

    const timeoutMs = opts.timeoutMs ?? 2_000;
    const paramType = input.paramType ?? MAV_PARAM_EXT_TYPE.CUSTOM;
    const waitOnInProgress = opts.waitOnInProgress ?? false;

    const ack = await new Promise<{ paramValue: string; paramType: number; result: number }>((resolve, reject) => {
      let finished = false;
      let lastInProgress: { paramValue: string; paramType: number; result: number } | null = null;
      const cleanup = () => {
        clearTimeout(timer);
        unsub();
      };

      const unsub = this.transport.onPacket((pkt) => {
        if (finished) return;
        if (pkt.sysId !== targetSystem || pkt.compId !== targetComponent) return;
        if (pkt.msgId !== CAMERA_PARAM_MSG_ID.PARAM_EXT_ACK && pkt.msgName !== 'PARAM_EXT_ACK') return;
        if (cleanCString(pkt.fields.param_id) !== input.paramId) return;

        const parsed = {
          paramValue: cleanCString(pkt.fields.param_value),
          paramType: Number(pkt.fields.param_type ?? paramType),
          result: Number(pkt.fields.param_result ?? PARAM_EXT_ACK_RESULT.FAILED),
        };

        if (parsed.result === PARAM_EXT_ACK_RESULT.IN_PROGRESS && waitOnInProgress) {
          lastInProgress = parsed;
          return;
        }

        finished = true;
        cleanup();
        resolve(parsed);
      });

      const timer = setTimeout(() => {
        if (finished) return;
        finished = true;
        cleanup();
        if (lastInProgress) {
          resolve(lastInProgress);
          return;
        }
        reject(
          new GcsError(
            'TIMEOUT',
            `PARAM_EXT_SET timed out for ${input.paramId} on ${targetSystem}:${targetComponent}`,
          ),
        );
      }, timeoutMs);
      timer.unref?.();

      this.transport
        .sendMessage('PARAM_EXT_SET', {
          target_system: targetSystem,
          target_component: targetComponent,
          param_id: input.paramId,
          param_value: input.paramValue,
          param_type: paramType,
        })
        .catch((err) => {
          if (finished) return;
          finished = true;
          cleanup();
          reject(err);
        });
    });

    const status = mapAckStatus(ack.result);
    const ackValueMatched = ack.paramValue === input.paramValue;
    if (ack.result !== PARAM_EXT_ACK_RESULT.ACCEPTED) {
      return {
        systemId: targetSystem,
        componentId: targetComponent,
        paramId: input.paramId,
        requestedValue: input.paramValue,
        paramValue: ack.paramValue,
        paramType: ack.paramType,
        result: ack.result,
        status,
        accepted: false,
        valueMatched: ackValueMatched,
      };
    }

    let readbackValue: string | undefined;
    let valueMatched = ackValueMatched;
    if (opts.verifyReadback) {
      const readback = await this.readParam(targetSystem, targetComponent, { paramId: input.paramId }, { timeoutMs });
      readbackValue = readback.paramValue;
      valueMatched = ackValueMatched && readback.paramValue === input.paramValue;
    }

    return {
      systemId: targetSystem,
      componentId: targetComponent,
      paramId: input.paramId,
      requestedValue: input.paramValue,
      paramValue: ack.paramValue,
      paramType: ack.paramType,
      result: ack.result,
      status,
      accepted: valueMatched,
      valueMatched,
      ...(readbackValue !== undefined ? { readbackValue } : {}),
    };
  }
}
