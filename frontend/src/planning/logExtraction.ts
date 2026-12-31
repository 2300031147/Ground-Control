// Extract mission items and parameter snapshots from recorded MAVLink messages.
// Inputs mirror decoded log records (typed fields keyed by message name).

export type FieldValue = number | string;

export interface RecordedMessage {
  name: string;
  fields: Record<string, FieldValue>;
  tMs: number;
}

export interface ExtractedMissionItem {
  seq: number;
  command: number;
  frame: number;
  /** Degrees, from MISSION_ITEM_INT x (deg*1e7). */
  latDeg: number;
  /** Degrees, from MISSION_ITEM_INT y (deg*1e7). */
  lonDeg: number;
  /** Metres in the item frame's datum; frame interpretation is preserved, not converted. */
  altM: number;
  param1: number;
  param2: number;
  param3: number;
  param4: number;
  autocontinue: boolean;
  current: boolean;
  messageIndex: number;
}

export interface ParameterSnapshot {
  paramId: string;
  value: number;
  capturedAtMs: number;
  messageIndex: number;
  paramCount?: number;
  paramIndex?: number;
}

export interface ExpectedCounts {
  expectedMissionCount?: number | null;
  expectedParameterCount?: number | null;
}

export interface CompletenessReport {
  complete: boolean;
  partial: boolean;
  seqGaps: number[];
  duplicateSeqs: number[];
  missingCount: number;
  expectedMissionCount: number | null;
  expectedParameterCount: number | null;
  reasons: string[];
}

function num(fields: Record<string, FieldValue>, key: string, fallback = 0): number {
  const v = fields[key];
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

export function extractMissionItems(messages: readonly RecordedMessage[]): ExtractedMissionItem[] {
  const out: ExtractedMissionItem[] = [];
  messages.forEach((m, messageIndex) => {
    const f = m.fields;
    if (m.name === 'MISSION_ITEM_INT') {
      out.push({
        seq: Math.round(num(f, 'seq')),
        command: Math.round(num(f, 'command')),
        frame: Math.round(num(f, 'frame')),
        latDeg: num(f, 'x') / 1e7,
        lonDeg: num(f, 'y') / 1e7,
        altM: num(f, 'z'),
        param1: num(f, 'param1'),
        param2: num(f, 'param2'),
        param3: num(f, 'param3'),
        param4: num(f, 'param4'),
        autocontinue: num(f, 'autocontinue') !== 0,
        current: num(f, 'current') !== 0,
        messageIndex,
      });
    } else if (m.name === 'MISSION_ITEM') {
      out.push({
        seq: Math.round(num(f, 'seq')),
        command: Math.round(num(f, 'command')),
        frame: Math.round(num(f, 'frame')),
        latDeg: num(f, 'x'),
        lonDeg: num(f, 'y'),
        altM: num(f, 'z'),
        param1: num(f, 'param1'),
        param2: num(f, 'param2'),
        param3: num(f, 'param3'),
        param4: num(f, 'param4'),
        autocontinue: num(f, 'autocontinue') !== 0,
        current: num(f, 'current') !== 0,
        messageIndex,
      });
    } else if (m.name === 'CMD') {
      const latRaw = num(f, 'Lat');
      const lonRaw = num(f, 'Lng');
      out.push({
        seq: Math.round(num(f, 'CNum')),
        command: Math.round(num(f, 'CId')),
        frame: Math.round(num(f, 'Frame')),
        latDeg: Math.abs(latRaw) > 90 ? latRaw / 1e7 : latRaw,
        lonDeg: Math.abs(lonRaw) > 180 ? lonRaw / 1e7 : lonRaw,
        altM: num(f, 'Alt'),
        param1: num(f, 'Prm1'),
        param2: num(f, 'Prm2'),
        param3: num(f, 'Prm3'),
        param4: num(f, 'Prm4'),
        autocontinue: true,
        current: false,
        messageIndex,
      });
    }
  });
  return out.sort((a, b) => a.seq - b.seq || a.messageIndex - b.messageIndex);
}

export function extractParameters(messages: readonly RecordedMessage[]): ParameterSnapshot[] {
  const out: ParameterSnapshot[] = [];
  messages.forEach((m, messageIndex) => {
    if (m.name === 'PARAM_VALUE') {
      const id = m.fields['param_id'];
      if (typeof id !== 'string' || !id.trim()) return;
      const value = m.fields['param_value'];
      if (typeof value !== 'number' || !Number.isFinite(value)) return;
      const rawCount = m.fields['param_count'];
      const rawIndex = m.fields['param_index'];
      const paramCount =
        typeof rawCount === 'number' && Number.isInteger(rawCount) && rawCount > 0 ? rawCount : undefined;
      const paramIndex =
        typeof rawIndex === 'number' && Number.isInteger(rawIndex) && rawIndex >= 0 ? rawIndex : undefined;
      out.push({
        paramId: id,
        value,
        capturedAtMs: m.tMs,
        messageIndex,
        ...(paramCount !== undefined ? { paramCount } : {}),
        ...(paramIndex !== undefined ? { paramIndex } : {}),
      });
    } else if (m.name === 'PARM') {
      const id = m.fields['Name'];
      if (typeof id !== 'string' || !id.trim()) return;
      const value = m.fields['Value'];
      if (typeof value !== 'number' || !Number.isFinite(value)) return;
      out.push({
        paramId: id,
        value,
        capturedAtMs: m.tMs,
        messageIndex,
      });
    }
  });
  return out;
}

export function extractExpectedMissionCount(messages: readonly RecordedMessage[]): number | null {
  let expected: number | null = null;
  for (const m of messages) {
    if (m.name !== 'MISSION_COUNT') continue;
    const count = m.fields['count'];
    if (typeof count === 'number' && Number.isInteger(count) && count >= 0) {
      expected = count;
    }
  }
  return expected;
}

export function extractExpectedParameterCount(messages: readonly RecordedMessage[]): number | null {
  let expected: number | null = null;
  for (const m of messages) {
    if (m.name !== 'PARAM_VALUE') continue;
    const count = m.fields['param_count'];
    if (typeof count === 'number' && Number.isInteger(count) && count > 0) {
      expected = count;
    }
  }
  return expected;
}

/** Latest snapshot per parameter, in first-seen order. */
export function latestParameters(snapshots: readonly ParameterSnapshot[]): Map<string, ParameterSnapshot> {
  const map = new Map<string, ParameterSnapshot>();
  for (const s of snapshots) map.set(s.paramId, s);
  return map;
}

export function validateCompleteness(
  mission: readonly ExtractedMissionItem[],
  parameterCount: number,
  expected: ExpectedCounts = {},
): CompletenessReport {
  const reasons: string[] = [];
  const expectedMissionCount =
    typeof expected.expectedMissionCount === 'number' &&
    Number.isInteger(expected.expectedMissionCount) &&
    expected.expectedMissionCount >= 0
      ? expected.expectedMissionCount
      : null;
  const expectedParameterCount =
    typeof expected.expectedParameterCount === 'number' &&
    Number.isInteger(expected.expectedParameterCount) &&
    expected.expectedParameterCount > 0
      ? expected.expectedParameterCount
      : null;

  if (!mission.length && expectedMissionCount !== 0) reasons.push('no-mission-items');
  if (parameterCount <= 0) reasons.push('no-parameters');

  const counts = new Map<number, number>();
  for (const item of mission) counts.set(item.seq, (counts.get(item.seq) ?? 0) + 1);
  const duplicateSeqs = [...counts.entries()].filter(([, n]) => n > 1).map(([seq]) => seq).sort((a, b) => a - b);
  if (duplicateSeqs.length) reasons.push(`duplicate-sequences:${duplicateSeqs.join(',')}`);

  const seqGaps: number[] = [];
  const present = new Set(mission.map((i) => i.seq));
  if (mission.length) {
    const maxPresent = Math.max(...present);
    const upper = expectedMissionCount !== null && expectedMissionCount > 0
      ? Math.max(maxPresent, expectedMissionCount - 1)
      : maxPresent;
    for (let s = 0; s <= upper; s++) if (!present.has(s)) seqGaps.push(s);
    if (seqGaps.length) reasons.push(`sequence-gaps:${seqGaps.join(',')}`);
    if (!present.has(0)) reasons.push('missing-sequence-0');
  } else if (expectedMissionCount !== null && expectedMissionCount > 0) {
    for (let s = 0; s < expectedMissionCount; s++) seqGaps.push(s);
    reasons.push(`sequence-gaps:${seqGaps.join(',')}`);
  }

  if (expectedMissionCount !== null && present.size !== expectedMissionCount) {
    reasons.push(`mission-count-mismatch:${present.size}/${expectedMissionCount}`);
  }
  if (expectedParameterCount !== null && parameterCount !== expectedParameterCount) {
    reasons.push(`parameter-count-mismatch:${parameterCount}/${expectedParameterCount}`);
  }

  const missingMission =
    expectedMissionCount !== null && expectedMissionCount > present.size
      ? expectedMissionCount - present.size
      : 0;
  const partial = reasons.length > 0;
  return {
    complete: !partial,
    partial,
    seqGaps,
    duplicateSeqs,
    missingCount: Math.max(seqGaps.length, missingMission),
    expectedMissionCount,
    expectedParameterCount,
    reasons,
  };
}

export interface LogExtractionExport {
  missionItems: ExtractedMissionItem[];
  parameters: Array<{ paramId: string; value: number; capturedAtMs: number }>;
  parameterSnapshots: number;
  completeness: CompletenessReport;
}

export function buildExtractionExport(messages: readonly RecordedMessage[]): LogExtractionExport {
  const missionItems = extractMissionItems(messages);
  const snapshots = extractParameters(messages);
  const latest = latestParameters(snapshots);
  const expectedMissionCount = extractExpectedMissionCount(messages);
  const expectedParameterCount = extractExpectedParameterCount(messages);
  return {
    missionItems,
    parameters: [...latest.values()].map((s) => ({ paramId: s.paramId, value: s.value, capturedAtMs: s.capturedAtMs })),
    parameterSnapshots: snapshots.length,
    completeness: validateCompleteness(missionItems, latest.size, {
      expectedMissionCount,
      expectedParameterCount,
    }),
  };
}
