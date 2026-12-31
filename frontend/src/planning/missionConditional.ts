// Conditional/blocking mission items: CONDITION_DELAY (112),
// CONDITION_CHANGE_ALT (113), CONDITION_DISTANCE (114), CONDITION_YAW (115),
// NAV_DELAY (93) and DO_CHANGE_SPEED (178). A "condition" item blocks the
// sequence until its predicate is met; the execution-order view marks that.
import type { MissionItem } from './mission.ts';
import { CMD, getCommandMeta, type CommandIssue } from './missionCommands.ts';

export const CONDITIONAL_COMMANDS = [
  CMD.CONDITION_DELAY, CMD.CONDITION_CHANGE_ALT, CMD.CONDITION_DISTANCE,
  CMD.CONDITION_YAW, CMD.NAV_DELAY,
] as const;

export function isConditionalCommand(id: number): boolean {
  return (CONDITIONAL_COMMANDS as readonly number[]).includes(id);
}

/** Blocking = execution cannot advance past this item until it completes. */
export function isBlockingCommand(id: number): boolean {
  return isConditionalCommand(id);
}

export interface ConditionalValidation {
  errors: CommandIssue[];
  warnings: CommandIssue[];
}

function finiteParam(item: MissionItem, key: string): number | undefined {
  const v = item[key];
  if (v == null) return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

export function validateConditionalItem(item: MissionItem, index?: number): ConditionalValidation {
  const errors: CommandIssue[] = [];
  const warnings: CommandIssue[] = [];
  const at = index === undefined ? '' : ` at position ${index + 1}`;
  const meta = getCommandMeta(item.command);
  if (!meta || !isConditionalCommand(item.command)) {
    if (meta) warnings.push({ code: 'not-conditional', message: `Command ${item.command} (${meta.name}) is not a conditional item${at}.` });
    else errors.push({ code: 'unknown-command', message: `Command ${item.command} is not known${at}.` });
    return { errors, warnings };
  }
  const p1 = finiteParam(item, 'param1');
  switch (item.command) {
    case CMD.CONDITION_DELAY:
      if (p1 === undefined) errors.push({ code: 'param-required', message: `CONDITION_DELAY${at} needs a delay in seconds.`, paramIndex: 1 });
      else if (p1 < 0) errors.push({ code: 'param-below-min', message: `CONDITION_DELAY${at} delay must be >= 0 s.`, paramIndex: 1 });
      else if (p1 === 0) warnings.push({ code: 'zero-delay', message: `CONDITION_DELAY${at} is 0 s and blocks for nothing.` });
      else if (p1 > 600) warnings.push({ code: 'long-delay', message: `CONDITION_DELAY${at} blocks for ${p1} s; confirm the aircraft can hold/loiter that long.` });
      break;
    case CMD.NAV_DELAY:
      if (p1 === undefined && finiteParam(item, 'param2') === undefined)
        errors.push({ code: 'param-required', message: `NAV_DELAY${at} needs a delay (param1 seconds or param2-4 wall clock).`, paramIndex: 1 });
      else if ((p1 ?? 0) < 0) errors.push({ code: 'param-below-min', message: `NAV_DELAY${at} delay must be >= 0 s.`, paramIndex: 1 });
      break;
    case CMD.CONDITION_DISTANCE:
      if (p1 === undefined) errors.push({ code: 'param-required', message: `CONDITION_DISTANCE${at} needs a distance in metres.`, paramIndex: 1 });
      else if (p1 < 0) errors.push({ code: 'param-below-min', message: `CONDITION_DISTANCE${at} distance must be >= 0 m.`, paramIndex: 1 });
      else if (p1 === 0) warnings.push({ code: 'zero-distance', message: `CONDITION_DISTANCE${at} is 0 m and never blocks.` });
      break;
    case CMD.CONDITION_YAW: {
      if (p1 === undefined) errors.push({ code: 'param-required', message: `CONDITION_YAW${at} needs a yaw angle.`, paramIndex: 1 });
      const speed = finiteParam(item, 'param2');
      if (speed !== undefined && speed < 0)
        errors.push({ code: 'param-below-min', message: `CONDITION_YAW${at} angular speed must be >= 0 deg/s.`, paramIndex: 2 });
      else if (speed === 0)
        warnings.push({ code: 'zero-yaw-speed', message: `CONDITION_YAW${at} angular speed is 0; firmware default rate applies.` });
      break;
    }
    case CMD.CONDITION_CHANGE_ALT: {
      if (p1 === undefined) errors.push({ code: 'param-required', message: `CONDITION_CHANGE_ALT${at} needs a climb rate.`, paramIndex: 1 });
      else if (p1 <= 0) errors.push({ code: 'param-below-min', message: `CONDITION_CHANGE_ALT${at} rate must be > 0 m/s.`, paramIndex: 1 });
      if (finiteParam(item, 'param7') === undefined)
        warnings.push({ code: 'missing-target-alt', message: `CONDITION_CHANGE_ALT${at} has no target altitude (param7); it will change altitude at the rate until the next item.` });
      break;
    }
  }
  return { errors, warnings };
}

/**
 * Conditionals that measure something from the previous leg (distance, yaw
 * after arriving somewhere) are meaningless before any navigation item.
 * Returns warnings (not errors): the firmware still executes them, the
 * planner just cannot promise the intended semantics.
 */
export function validateConditionalPlacement(items: MissionItem[]): CommandIssue[] {
  const warnings: CommandIssue[] = [];
  let seenNavigation = false;
  items.forEach((item, i) => {
    const meta = getCommandMeta(item.command);
    if (meta?.category === 'navigation') seenNavigation = true;
    if (
      (item.command === CMD.CONDITION_DISTANCE || item.command === CMD.CONDITION_YAW) && !seenNavigation
    )
      warnings.push({
        code: 'no-previous-navigation',
        message: `${meta?.name ?? item.command} at position ${i + 1} comes before any navigation item; its reference leg/heading is undefined.`,
      });
  });
  return warnings;
}

export type StepKind = 'navigation' | 'blocking-condition' | 'do-action' | 'jump' | 'other';

export interface ExecutionStep {
  index: number;
  seq: number;
  command: number;
  name: string;
  kind: StepKind;
  blocking: boolean;
  label: string;
}

export function buildExecutionSteps(items: MissionItem[]): ExecutionStep[] {
  return items.map((item, i) => {
    const meta = getCommandMeta(item.command);
    const name = meta?.name ?? `UNKNOWN_${item.command}`;
    let kind: StepKind = 'other';
    if (isBlockingCommand(item.command)) kind = 'blocking-condition';
    else if (meta?.category === 'navigation') kind = 'navigation';
    else if (meta?.category === 'jump') kind = 'jump';
    else if (meta?.category === 'do' || item.command === CMD.DO_CHANGE_SPEED) kind = 'do-action';
    const p1 = finiteParam(item, 'param1');
    let label = name;
    if (item.command === CMD.CONDITION_DELAY && p1 !== undefined) label = `${name} — wait ${p1} s`;
    else if (item.command === CMD.CONDITION_DISTANCE && p1 !== undefined) label = `${name} — until ${p1} m travelled`;
    else if (item.command === CMD.CONDITION_YAW && p1 !== undefined) label = `${name} — yaw ${p1}°`;
    else if (item.command === CMD.NAV_DELAY && p1 !== undefined) label = `${name} — wait ${p1} s`;
    else if (item.command === CMD.DO_JUMP) label = `${name} — to param1=${finiteParam(item, 'param1') ?? '?'} ×${finiteParam(item, 'param2') ?? '?'}`;
    return { index: i, seq: i + 1, command: item.command, name, kind, blocking: kind === 'blocking-condition', label };
  });
}

export interface BlockingSummary {
  totalDelayS: number;
  distanceGatesM: number[];
  blockingIndices: number[];
}

/** Sum of fixed delays only; distance/yaw gates are listed, not guessed into time. */
export function summarizeBlocking(items: MissionItem[]): BlockingSummary {
  let totalDelayS = 0;
  const distanceGatesM: number[] = [];
  const blockingIndices: number[] = [];
  items.forEach((item, i) => {
    if (!isBlockingCommand(item.command)) return;
    blockingIndices.push(i);
    const p1 = finiteParam(item, 'param1');
    if ((item.command === CMD.CONDITION_DELAY || item.command === CMD.NAV_DELAY) && p1 !== undefined && p1 > 0)
      totalDelayS += p1;
    if (item.command === CMD.CONDITION_DISTANCE && p1 !== undefined) distanceGatesM.push(p1);
  });
  return { totalDelayS, distanceGatesM, blockingIndices };
}

/** Return a copy with param1 set; throws on a non-finite/negative delay or distance. */
export function withConditionParam(item: MissionItem, value: number): MissionItem {
  if (!isConditionalCommand(item.command)) throw new Error('Item is not a conditional command.');
  if (!Number.isFinite(value) || value < 0) throw new Error('Conditional param1 must be a finite number >= 0.');
  return { ...item, param1: value };
}

export function withConditionDelay(item: MissionItem, seconds: number): MissionItem {
  if (item.command !== CMD.CONDITION_DELAY && item.command !== CMD.NAV_DELAY)
    throw new Error('Delay can only be edited on CONDITION_DELAY/NAV_DELAY items.');
  return withConditionParam(item, seconds);
}
