// Configurable warning-rule engine over telemetry samples. Mirrors the
// alertState.ts doctrine: acknowledgement silences a *notification*, never
// an active fault — and a mandatory critical rule cannot be disabled or
// acknowledged away at all. This complements, and does not duplicate,
// flightReadiness.ts (which decides arming from one-shot evidence).

export type WarningComparator = '>' | '>=' | '<' | '<=' | '==' | '!=';
export type WarningSeverity = 'info' | 'warning' | 'critical';

export interface WarningRule {
  id: string;
  /**
   * Telemetry rules compare `metric` samples. Message rules (source
   * 'message') match a case-insensitive substring `pattern` in controller
   * STATUSTEXT messages; metric/comparator/threshold are unused for them.
   * Absent means 'telemetry' (persisted rules stay compatible).
   */
  source?: 'telemetry' | 'message';
  metric: string;
  comparator: WarningComparator;
  threshold: number;
  pattern?: string;
  severity: WarningSeverity;
  /** condition must hold continuously this long before it fires (ms) */
  durationMs?: number;
  enabled?: boolean;
  /** critical severity implies mandatory; may also be set explicitly */
  mandatory?: boolean;
  /** Optional audio alert on new active instances (default: on). */
  audio?: boolean;
  message: string;
}

export interface WarningMessageSample {
  text: string;
  timestampMs: number;
}

export interface TelemetrySample {
  metric: string;
  value: number;
  timestampMs: number;
}

export type WarningInstanceState = 'active' | 'acked' | 'pending' | 'expired';

export interface WarningInstance {
  ruleId: string;
  state: WarningInstanceState;
  severity: WarningSeverity;
  metric: string;
  value: number | null;
  /** start of the current/last continuous violating streak */
  sinceMs: number | null;
  message: string;
  canAcknowledge: boolean;
}

export function isMandatoryRule(rule: WarningRule): boolean {
  return rule.severity === 'critical' || rule.mandatory === true;
}

export function ackKey(rule: WarningInstance): string {
  return `${rule.ruleId}@${rule.sinceMs ?? ''}`;
}

export function validateWarningRules(rules: readonly WarningRule[]): { errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  const seen = new Set<string>();
  for (const r of rules) {
    if (!r.id.trim()) errors.push('Warning rule id must be non-empty.');
    else if (seen.has(r.id)) errors.push(`Duplicate warning rule id '${r.id}'.`);
    seen.add(r.id);
    if (r.source === 'message') {
      if (!r.pattern?.trim()) errors.push(`Rule '${r.id}': message rules need a non-empty pattern.`);
      else if (r.pattern.trim().length > 200) errors.push(`Rule '${r.id}': pattern exceeds 200 characters.`);
    } else {
      if (!r.metric.trim()) errors.push(`Rule '${r.id}': metric must be non-empty.`);
      if (r.pattern !== undefined) errors.push(`Rule '${r.id}': pattern is only valid for message rules.`);
    }
    if (!Number.isFinite(r.threshold)) errors.push(`Rule '${r.id}': threshold must be finite.`);
    if (r.durationMs !== undefined && (!Number.isFinite(r.durationMs) || r.durationMs < 0))
      errors.push(`Rule '${r.id}': durationMs must be >= 0.`);
    if (!r.message.trim()) errors.push(`Rule '${r.id}': message must be non-empty.`);
    if (isMandatoryRule(r) && r.enabled === false)
      errors.push(`Rule '${r.id}' is mandatory (critical) and cannot be disabled.`);
    if (r.severity === 'critical' && r.mandatory === false)
      warnings.push(`Rule '${r.id}': critical severity overrides mandatory=false; it remains mandatory.`);
  }
  return { errors, warnings };
}

/** Ack a rule instance. Mandatory critical rules refuse: the ack set is returned unchanged. */
export function acknowledgeRule(
  acked: ReadonlySet<string>,
  rule: WarningRule,
  sinceMs: number | null,
): Set<string> {
  const out = new Set(acked);
  if (isMandatoryRule(rule)) return out;
  out.add(`${rule.id}@${sinceMs ?? ''}`);
  return out;
}

function holds(rule: WarningRule, value: number): boolean {
  switch (rule.comparator) {
    case '>': return value > rule.threshold;
    case '>=': return value >= rule.threshold;
    case '<': return value < rule.threshold;
    case '<=': return value <= rule.threshold;
    case '==': return value === rule.threshold;
    case '!=': return value !== rule.threshold;
  }
}

/**
 * Evaluate rules against samples (any order — sorted internally per metric).
 * - A rule with no samples produces no instance.
 * - Violating streak shorter than durationMs -> 'pending'.
 * - Streak met -> 'active', or 'acked' when its ack key is present
 *   (mandatory rules can never be acked, so they stay 'active').
 * - Streak ended at the latest sample -> 'expired' (was triggered, now clear).
 */
export function evaluateWarningRules(
  rules: readonly WarningRule[],
  samples: readonly TelemetrySample[],
  acked: ReadonlySet<string> = new Set(),
): WarningInstance[] {
  const instances: WarningInstance[] = [];
  for (const rule of rules) {
    if (rule.source === 'message') continue;
    if (rule.enabled === false && !isMandatoryRule(rule)) continue;
    const metricSamples = samples
      .filter((s) => s.metric === rule.metric && Number.isFinite(s.value) && Number.isFinite(s.timestampMs))
      .sort((a, b) => a.timestampMs - b.timestampMs);
    if (!metricSamples.length) continue;
    const durationMs = rule.durationMs ?? 0;

    // Find the latest violating streak and whether it is still running.
    let streakStart: number | null = null;
    let currentStart: number | null = null;
    let lastViolation: TelemetrySample | null = null;
    let streakrunning = false;
    for (const s of metricSamples) {
      if (holds(rule, s.value)) {
        if (currentStart === null) currentStart = s.timestampMs;
        streakStart = currentStart;
        lastViolation = s;
        streakrunning = true;
      } else {
        currentStart = null;
        streakrunning = false;
      }
    }
    if (!lastViolation || streakStart === null) continue;

    const latest = metricSamples.at(-1)!;
    const heldMs = (lastViolation.timestampMs) - streakStart;
    const mandatory = isMandatoryRule(rule);

    if (!streakrunning) {
      if (heldMs >= durationMs)
        instances.push({
          ruleId: rule.id, state: 'expired', severity: rule.severity, metric: rule.metric,
          value: lastViolation.value, sinceMs: streakStart, message: rule.message, canAcknowledge: false,
        });
      continue;
    }
    void latest;
    if (heldMs < durationMs) {
      instances.push({
        ruleId: rule.id, state: 'pending', severity: rule.severity, metric: rule.metric,
        value: lastViolation.value, sinceMs: streakStart, message: rule.message, canAcknowledge: false,
      });
      continue;
    }
    const key = `${rule.id}@${streakStart}`;
    const isAcked = !mandatory && acked.has(key);
    instances.push({
      ruleId: rule.id,
      state: isAcked ? 'acked' : 'active',
      severity: rule.severity,
      metric: rule.metric,
      value: lastViolation.value,
      sinceMs: streakStart,
      message: rule.message,
      canAcknowledge: !mandatory,
    });
  }
  return instances;
}

/**
 * Evaluate message-pattern rules over controller messages (any order —
 * sorted internally). A streak is a run of consecutive matching messages;
 * any non-matching message breaks it. Mirrors evaluateWarningRules states:
 * pending below durationMs, active/acked when met, expired when the last
 * streak cleared. Instance value is always null; metric is 'message'.
 */
export function evaluateMessageRules(
  rules: readonly WarningRule[],
  messages: readonly WarningMessageSample[],
  acked: ReadonlySet<string> = new Set(),
): WarningInstance[] {
  const instances: WarningInstance[] = [];
  const sorted = messages
    .filter((m) => typeof m.text === 'string' && Number.isFinite(m.timestampMs))
    .sort((a, b) => a.timestampMs - b.timestampMs);
  if (!sorted.length) return instances;
  for (const rule of rules) {
    if (rule.source !== 'message') continue;
    const pattern = rule.pattern?.trim().toLowerCase();
    if (!pattern) continue;
    if (rule.enabled === false && !isMandatoryRule(rule)) continue;
    const durationMs = rule.durationMs ?? 0;
    let streakStart: number | null = null;
    let currentStart: number | null = null;
    let lastMatch: WarningMessageSample | null = null;
    let running = false;
    for (const m of sorted) {
      if (m.text.toLowerCase().includes(pattern)) {
        if (currentStart === null) currentStart = m.timestampMs;
        streakStart = currentStart;
        lastMatch = m;
        running = true;
      } else {
        currentStart = null;
        running = false;
      }
    }
    if (!lastMatch || streakStart === null) continue;
    const heldMs = lastMatch.timestampMs - streakStart;
    const mandatory = isMandatoryRule(rule);
    if (!running) {
      if (heldMs >= durationMs)
        instances.push({
          ruleId: rule.id, state: 'expired', severity: rule.severity, metric: 'message',
          value: null, sinceMs: streakStart, message: rule.message, canAcknowledge: false,
        });
      continue;
    }
    if (heldMs < durationMs) {
      instances.push({
        ruleId: rule.id, state: 'pending', severity: rule.severity, metric: 'message',
        value: null, sinceMs: streakStart, message: rule.message, canAcknowledge: false,
      });
      continue;
    }
    const isAcked = !mandatory && acked.has(`${rule.id}@${streakStart}`);
    instances.push({
      ruleId: rule.id, state: isAcked ? 'acked' : 'active', severity: rule.severity, metric: 'message',
      value: null, sinceMs: streakStart, message: rule.message, canAcknowledge: !mandatory,
    });
  }
  return instances;
}
