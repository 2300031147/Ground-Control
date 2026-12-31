// DO_JUMP (177) / DO_JUMP_TAG (601) reference validation, remapping and a
// bounded execution-order simulation. ArduPilot DO_JUMP param1 is a 1-based
// sequence number; PX4 DO_JUMP param1 is a tag defined by a DO_JUMP_TAG item.
// Mode 'auto' (default) uses tags when any tag item exists, else sequences.
import type { MissionItem } from './mission.ts';
import { CMD } from './missionCommands.ts';

export type JumpMode = 'sequence' | 'tag' | 'auto';
export type JumpItem = MissionItem;

export interface JumpIssue {
  index: number;
  code: string;
  severity: 'error' | 'warning';
  message: string;
}

function num(item: JumpItem, key: string): number | undefined {
  const v = item[key];
  return typeof v === 'number' && Number.isFinite(v) ? v : v == null ? undefined : Number(v);
}

export function jumpModeFor(items: JumpItem[], mode: JumpMode = 'auto'): Exclude<JumpMode, 'auto'> {
  if (mode !== 'auto') return mode;
  return items.some((i) => i.command === CMD.DO_JUMP_TAG) ? 'tag' : 'sequence';
}

/** 0-based index a jump at `jumpIndex` targets, or null when unresolvable. */
export function resolveJumpTarget(items: JumpItem[], jumpIndex: number, mode: JumpMode = 'auto'): number | null {
  const item = items[jumpIndex];
  if (!item || item.command !== CMD.DO_JUMP) return null;
  const target = num(item, 'param1');
  if (target === undefined || !Number.isInteger(target)) return null;
  if (jumpModeFor(items, mode) === 'sequence') {
    return target >= 1 && target <= items.length ? target - 1 : null;
  }
  const tagged = items.findIndex((i) => i.command === CMD.DO_JUMP_TAG && num(i, 'param1') === target);
  return tagged === -1 ? null : tagged;
}

export function taggedIndices(items: JumpItem[]): Map<number, number> {
  const tags = new Map<number, number>();
  items.forEach((item, i) => {
    if (item.command !== CMD.DO_JUMP_TAG) return;
    const tag = num(item, 'param1');
    if (tag !== undefined && Number.isInteger(tag) && !tags.has(tag)) tags.set(tag, i);
  });
  return tags;
}

/** Fallthrough edge: a -1 (infinite) jump never falls through. */
function fallsThrough(item: JumpItem): boolean {
  return num(item, 'param2') !== -1;
}

export function validateMissionJumps(items: JumpItem[], mode: JumpMode = 'auto'): JumpIssue[] {
  const issues: JumpIssue[] = [];
  const effective = jumpModeFor(items, mode);

  const seenTags = new Map<number, number>();
  items.forEach((item, i) => {
    if (item.command !== CMD.DO_JUMP_TAG) return;
    const tag = num(item, 'param1');
    if (tag === undefined || !Number.isInteger(tag) || tag < 1) {
      issues.push({ index: i, code: 'invalid-tag', severity: 'error', message: `DO_JUMP_TAG at position ${i + 1} needs an integer tag >= 1.` });
    } else if (seenTags.has(tag)) {
      issues.push({ index: i, code: 'duplicate-tag', severity: 'error', message: `Tag ${tag} is also defined at position ${seenTags.get(tag)! + 1}; a jump to it is ambiguous.` });
    } else seenTags.set(tag, i);
  });

  items.forEach((item, i) => {
    if (item.command !== CMD.DO_JUMP) return;
    const target = num(item, 'param1');
    const repeats = num(item, 'param2');
    if (target === undefined || !Number.isInteger(target) || target < 1)
      issues.push({ index: i, code: 'invalid-target', severity: 'error', message: `DO_JUMP at position ${i + 1} needs an integer ${effective === 'tag' ? 'tag' : 'sequence number'} >= 1.` });
    else if (resolveJumpTarget(items, i, effective) === null)
      issues.push({
        index: i, code: effective === 'tag' ? 'missing-tag' : 'target-out-of-range', severity: 'error',
        message: effective === 'tag'
          ? `DO_JUMP at position ${i + 1} refers to tag ${target}, which no DO_JUMP_TAG defines.`
          : `DO_JUMP at position ${i + 1} targets sequence ${target}, outside 1..${items.length}.`,
      });
    if (repeats === undefined || !Number.isInteger(repeats))
      issues.push({ index: i, code: 'invalid-repeats', severity: 'error', message: `DO_JUMP at position ${i + 1} needs an integer repeat count.` });
    else if (repeats < -1)
      issues.push({ index: i, code: 'invalid-repeats', severity: 'error', message: `DO_JUMP at position ${i + 1} repeat count must be >= -1.` });
    else if (repeats === -1)
      issues.push({ index: i, code: 'infinite-jump', severity: 'warning', message: `DO_JUMP at position ${i + 1} repeats forever (-1); the mission loops until the operator intervenes.` });
    const resolved = resolveJumpTarget(items, i, effective);
    if (resolved !== null && resolved === i)
      issues.push({ index: i, code: 'self-loop', severity: 'error', message: `DO_JUMP at position ${i + 1} targets itself; with repeats remaining it never advances (${repeats === -1 ? 'infinite' : 'repeat-bounded'} loop).` });
    else if (resolved !== null && resolved > i && repeats !== 0)
      issues.push({ index: i, code: 'forward-jump', severity: 'warning', message: `DO_JUMP at position ${i + 1} jumps forward to position ${resolved + 1}, skipping the items between.` });
  });

  for (const idx of unreachableIndices(items, effective))
    issues.push({ index: idx, code: 'unreachable', severity: 'warning', message: `Item at position ${idx + 1} can never execute (no path reaches it).` });

  return issues;
}

export function unreachableIndices(items: JumpItem[], mode: JumpMode = 'auto'): number[] {
  if (!items.length) return [];
  const effective = jumpModeFor(items, mode);
  const seen = new Set<number>([0]);
  const stack = [0];
  while (stack.length) {
    const i = stack.pop()!;
    const item = items[i]!;
    const edges: number[] = [];
    if (item.command === CMD.DO_JUMP) {
      const t = resolveJumpTarget(items, i, effective);
      if (t !== null) edges.push(t);
      if (fallsThrough(item)) edges.push(i + 1);
    } else edges.push(i + 1);
    for (const e of edges)
      if (e < items.length && !seen.has(e)) { seen.add(e); stack.push(e); }
  }
  return items.map((_, i) => i).filter((i) => !seen.has(i));
}

/**
 * Rewrite sequence-mode DO_JUMP targets through `transform` (old 0-based
 * index -> new 0-based index, null = target gone -> param1 set to 0 and
 * flagged by validateMissionJumps). Tag-mode targets are tag ids, not
 * positions, so they are left untouched.
 */
export function remapJumpReferences(
  items: JumpItem[],
  transform: (oldIndex: number) => number | null,
  mode: JumpMode = 'sequence',
): JumpItem[] {
  if (jumpModeFor(items, mode) !== 'sequence') return items.map((i) => ({ ...i }));
  return items.map((item) => {
    if (item.command !== CMD.DO_JUMP) return { ...item };
    const target = num(item, 'param1');
    if (target === undefined || !Number.isInteger(target) || target < 1) return { ...item };
    const mapped = transform(target - 1);
    return { ...item, param1: mapped === null ? 0 : mapped + 1 };
  });
}

export function remapOnInsert(items: JumpItem[], insertAt: number, count: number): JumpItem[] {
  if (!Number.isInteger(insertAt) || insertAt < 0 || insertAt > items.length || !Number.isInteger(count) || count < 1)
    throw new Error('Insert position/count out of range.');
  return remapJumpReferences(items, (old) => (old >= insertAt ? old + count : old));
}

export function remapOnRemove(items: JumpItem[], removedIndex: number): JumpItem[] {
  if (!Number.isInteger(removedIndex) || removedIndex < 0 || removedIndex >= items.length)
    throw new Error('Removed index out of range.');
  return remapJumpReferences(items, (old) =>
    old === removedIndex ? null : old > removedIndex ? old - 1 : old,
  );
}

/** newOrder[newIndex] = oldIndex. Every old index must appear exactly once. */
export function remapOnReorder(items: JumpItem[], newOrder: number[]): JumpItem[] {
  if (newOrder.length !== items.length || new Set(newOrder).size !== items.length ||
      newOrder.some((o) => !Number.isInteger(o) || o < 0 || o >= items.length))
    throw new Error('Reorder must be a permutation of the current indices.');
  const oldToNew = new Map<number, number>();
  newOrder.forEach((old, nw) => oldToNew.set(old, nw));
  return remapJumpReferences(items, (old) => oldToNew.get(old) ?? null);
}

export interface ExecutionTrace {
  sequence: number[];
  terminated: boolean;
  /** why execution stopped: finished, bounded by maxSteps, or an unresolvable jump */
  reason: 'completed' | 'bounded' | 'invalid-target';
  jumpExecutions: Record<number, number>;
}

/** Simulate execution order; a DO_JUMP fires while its remaining repeats allow. */
export function simulateExecutionOrder(
  items: JumpItem[],
  opts: { maxSteps?: number; mode?: JumpMode } = {},
): ExecutionTrace {
  const maxSteps = opts.maxSteps ?? 1000;
  if (!Number.isInteger(maxSteps) || maxSteps < 1) throw new Error('maxSteps must be a positive integer.');
  const effective = jumpModeFor(items, opts.mode ?? 'auto');
  const remaining = new Map<number, number>();
  const jumpExecutions: Record<number, number> = {};
  const sequence: number[] = [];
  let pc = 0;
  while (pc >= 0 && pc < items.length) {
    if (sequence.length >= maxSteps)
      return { sequence, terminated: false, reason: 'bounded', jumpExecutions };
    sequence.push(pc);
    const item = items[pc]!;
    if (item.command === CMD.DO_JUMP) {
      const repeats = num(item, 'param2') ?? 0;
      const left = remaining.get(pc) ?? Math.max(0, repeats);
      if (repeats === -1 || left > 0) {
        const target = resolveJumpTarget(items, pc, effective);
        if (target === null) return { sequence, terminated: false, reason: 'invalid-target', jumpExecutions };
        if (repeats !== -1) remaining.set(pc, left - 1);
        jumpExecutions[pc] = (jumpExecutions[pc] ?? 0) + 1;
        pc = target;
        continue;
      }
    }
    pc += 1;
  }
  return { sequence, terminated: true, reason: 'completed', jumpExecutions };
}
