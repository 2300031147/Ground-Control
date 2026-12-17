import fs from 'node:fs';
import path from 'node:path';
import { XMLParser } from 'fast-xml-parser';
import { computeCrcExtra } from '../src/utilities/crc.js';

interface XmlField {
  name: string;
  type: string;
  baseType: string;
  arrayLength: number;
  elementSize: number;
  byteLength: number;
  offset: number;
  isExtension: boolean;
  units?: string;
  enumName?: string;
  invalid?: string;
}

interface GeneratedMessage {
  id: number;
  name: string;
  dialect: string;
  crcExtra: number;
  baseLength: number;
  fullLength: number;
  fields: XmlField[];
}

interface GeneratedEnumEntry {
  value: number;
  name: string;
  description?: string;
}

interface GeneratedEnum {
  name: string;
  bitmask: boolean;
  entries: GeneratedEnumEntry[];
}

const TYPE_SIZE: Record<string, number> = {
  uint8_t: 1,
  int8_t: 1,
  char: 1,
  uint8_t_mavlink_version: 1,
  uint16_t: 2,
  int16_t: 2,
  uint32_t: 4,
  int32_t: 4,
  float: 4,
  uint64_t: 8,
  int64_t: 8,
  double: 8,
};

function asArray<T>(val: T | T[] | undefined): T[] {
  if (val === undefined || val === null) return [];
  return Array.isArray(val) ? val : [val];
}

function parseFieldType(rawType: string): { baseType: string; arrayLength: number; elementSize: number } {
  const match = /^([a-zA-Z0-9_]+)(?:\[(\d+)\])?$/.exec(rawType.trim());
  if (!match) throw new Error(`Unsupported MAVLink field type: ${rawType}`);
  const baseType = match[1]!;
  const arrayLength = match[2] ? Number(match[2]) : 0;
  const elementSize = TYPE_SIZE[baseType];
  if (!elementSize) throw new Error(`Unknown MAVLink base type: ${baseType}`);
  return { baseType, arrayLength, elementSize };
}

function parseXmlFile(
  filePath: string,
  seen: Set<string>,
  messages: Map<number, GeneratedMessage>,
  enums: Map<string, GeneratedEnum>,
): void {
  const abs = path.resolve(filePath);
  if (seen.has(abs)) return;
  seen.add(abs);

  const xmlText = fs.readFileSync(abs, 'utf8');
  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
    preserveOrder: true,
    commentPropName: '#comment',
  });
  const doc = parser.parse(xmlText) as Array<Record<string, unknown>>;
  const mavlinkNode = doc.find((n) => 'mavlink' in n)?.mavlink as Array<Record<string, unknown>> | undefined;
  if (!mavlinkNode) return;

  const dialectName = path.basename(abs, '.xml');

  // First process includes
  for (const child of mavlinkNode) {
    if ('include' in child) {
      const textArr = child.include as Array<Record<string, unknown>>;
      const incRel = String(textArr[0]?.['#text'] ?? '').trim();
      if (incRel) {
        parseXmlFile(path.join(path.dirname(abs), incRel), seen, messages, enums);
      }
    }
  }

  // Enums & Messages
  for (const child of mavlinkNode) {
    if ('enums' in child) {
      const enumNodes = child.enums as Array<Record<string, unknown>>;
      for (const enWrap of enumNodes) {
        if (!('enum' in enWrap)) continue;
        const attrs = (enWrap[':@'] ?? {}) as Record<string, string>;
        const enumName = attrs['@_name'];
        if (!enumName) continue;
        const bitmask = attrs['@_bitmask'] === 'true';
        const existing = enums.get(enumName) ?? { name: enumName, bitmask, entries: [] };
        const enChildren = enWrap.enum as Array<Record<string, unknown>>;
        let nextAutoVal = existing.entries.length > 0
          ? Math.max(...existing.entries.map((e) => e.value)) + 1
          : 0;

        for (const item of enChildren) {
          if (!('entry' in item)) continue;
          const eAttrs = (item[':@'] ?? {}) as Record<string, string>;
          const eName = eAttrs['@_name'];
          if (!eName) continue;
          const rawVal = eAttrs['@_value'];
          const value = rawVal !== undefined ? Number(rawVal) : nextAutoVal;
          nextAutoVal = value + 1;
          if (!existing.entries.some((e) => e.name === eName)) {
            existing.entries.push({ value, name: eName });
          }
        }
        enums.set(enumName, existing);
      }
    }

    if ('messages' in child) {
      const msgNodes = child.messages as Array<Record<string, unknown>>;
      for (const msgWrap of msgNodes) {
        if (!('message' in msgWrap)) continue;
        const mAttrs = (msgWrap[':@'] ?? {}) as Record<string, string>;
        const id = Number(mAttrs['@_id']);
        const name = mAttrs['@_name'];
        if (!name || Number.isNaN(id)) continue;

        const mChildren = msgWrap.message as Array<Record<string, unknown>>;
        const baseFields: XmlField[] = [];
        const extFields: XmlField[] = [];
        let inExtensions = false;

        for (const node of mChildren) {
          if ('extensions' in node) {
            inExtensions = true;
            continue;
          }
          if (!('field' in node)) continue;
          const fAttrs = (node[':@'] ?? {}) as Record<string, string>;
          const fName = fAttrs['@_name'];
          const fType = fAttrs['@_type'];
          if (!fName || !fType) continue;

          const { baseType, arrayLength, elementSize } = parseFieldType(fType);
          const count = arrayLength > 0 ? arrayLength : 1;
          const field: XmlField = {
            name: fName,
            type: fType,
            baseType,
            arrayLength,
            elementSize,
            byteLength: elementSize * count,
            offset: 0,
            isExtension: inExtensions,
            units: fAttrs['@_units'],
            enumName: fAttrs['@_enum'],
            invalid: fAttrs['@_invalid'],
          };
          if (inExtensions) {
            extFields.push(field);
          } else {
            baseFields.push(field);
          }
        }

        // Stable sort base fields by elementSize descending (JS Array.sort is guaranteed stable since ES2019)
        baseFields.sort((a, b) => b.elementSize - a.elementSize);

        let offset = 0;
        for (const f of baseFields) {
          f.offset = offset;
          offset += f.byteLength;
        }
        const baseLength = offset;

        for (const f of extFields) {
          f.offset = offset;
          offset += f.byteLength;
        }
        const fullLength = offset;

        const crcExtra = computeCrcExtra(
          name,
          baseFields.map((f) => ({ type: f.baseType, name: f.name, arrayLength: f.arrayLength })),
        );

        messages.set(id, {
          id,
          name,
          dialect: dialectName,
          crcExtra,
          baseLength,
          fullLength,
          fields: [...baseFields, ...extFields],
        });
      }
    }
  }
}

function main(): void {
  const root = process.cwd();
  const xmlEntry = path.join(root, 'third-party', 'mavlink', 'message_definitions', 'v1.0', 'ardupilotmega.xml');
  const messages = new Map<number, GeneratedMessage>();
  const enums = new Map<string, GeneratedEnum>();
  parseXmlFile(xmlEntry, new Set(), messages, enums);

  // Sanity verify well-known MAVLink CRC_EXTRA values
  const expected: Record<number, [string, number]> = {
    0: ['HEARTBEAT', 50],
    1: ['SYS_STATUS', 124],
    22: ['PARAM_VALUE', 220],
    30: ['ATTITUDE', 39],
    76: ['COMMAND_LONG', 152],
  };
  for (const [idStr, [name, crc]] of Object.entries(expected)) {
    const id = Number(idStr);
    const msg = messages.get(id);
    if (!msg || msg.name !== name || msg.crcExtra !== crc) {
      throw new Error(`CRC_EXTRA sanity check failed for ${name} (${id}): got ${msg?.crcExtra}, expected ${crc}`);
    }
  }

  const sortedMessages = [...messages.values()].sort((a, b) => a.id - b.id);
  const sortedEnums = [...enums.values()].sort((a, b) => a.name.localeCompare(b.name));

  const outDir = path.join(root, 'src', 'protocol', 'generated');
  fs.mkdirSync(outDir, { recursive: true });

  const defsJson = JSON.stringify(sortedMessages, null, 2);
  const enumsObj: Record<string, Record<string, number>> = {};
  for (const en of sortedEnums) {
    const map: Record<string, number> = {};
    for (const e of en.entries) map[e.name] = e.value;
    enumsObj[en.name] = map;
  }

  const tsContent = `// AUTO-GENERATED from third-party/mavlink/message_definitions/v1.0/ardupilotmega.xml
// Source commit: ef5e12c9bdff60818a8852897ec794ef698ea630 (MIT-licensed generated output)
// Do not edit manually; regenerate via: npm run generate:mavlink

export interface MavFieldDef {
  readonly name: string;
  readonly type: string;
  readonly baseType: string;
  readonly arrayLength: number;
  readonly elementSize: number;
  readonly byteLength: number;
  readonly offset: number;
  readonly isExtension: boolean;
  readonly units?: string;
  readonly enumName?: string;
  readonly invalid?: string;
}

export interface MavMessageDef {
  readonly id: number;
  readonly name: string;
  readonly dialect: string;
  readonly crcExtra: number;
  readonly baseLength: number;
  readonly fullLength: number;
  readonly fields: readonly MavFieldDef[];
}

export const GENERATED_MESSAGES: readonly MavMessageDef[] = ${defsJson} as const;

export const GENERATED_ENUMS = ${JSON.stringify(enumsObj, null, 2)} as const;

export const MESSAGE_ID_BY_NAME: Readonly<Record<string, number>> = Object.freeze(
  Object.fromEntries(GENERATED_MESSAGES.map((m) => [m.name, m.id])),
);
`;

  fs.writeFileSync(path.join(outDir, 'mavlink-definitions.ts'), tsContent);
  console.log(
    `Generated ${sortedMessages.length} MAVLink messages and ${sortedEnums.length} enums into src/protocol/generated/mavlink-definitions.ts`,
  );
}

main();
