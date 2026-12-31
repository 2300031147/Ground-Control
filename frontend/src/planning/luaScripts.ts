// MAVFTP/Lua script entry modelling. Pure path and operation policy:
// allowed roots, no traversal, and destructive operations always require an
// explicit confirmation flag from the caller. This module performs no I/O.

export interface ScriptEntry {
  path: string;
  sizeBytes?: number | null;
  isDirectory?: boolean;
}

export type ScriptOperationKind = 'list' | 'read' | 'upload-new' | 'upload-overwrite' | 'delete' | 'rename';

export interface ScriptOperationPlan {
  operation: ScriptOperationKind;
  path: string;
  allowed: boolean;
  requiresConfirmation: boolean;
  confirmed: boolean;
  reasons: string[];
}

export const DEFAULT_ALLOWED_ROOTS = ['APM/scripts', 'scripts'] as const;

export function validateScriptPath(
  path: string,
  opts: { allowedRoots?: readonly string[] } = {},
): { valid: boolean; normalized: string | null; reasons: string[] } {
  const reasons: string[] = [];
  const roots = opts.allowedRoots ?? [...DEFAULT_ALLOWED_ROOTS];
  if (typeof path !== 'string' || path.trim() === '')
    return { valid: false, normalized: null, reasons: ['Path is empty.'] };
  if (/[\0-\x1f\x7f]/.test(path)) reasons.push('Path contains control characters.');
  if (path.includes('\\')) reasons.push('Backslash separators are not accepted; use forward slashes.');
  const segments = path.split('/').filter((s) => s.length > 0);
  if (segments.some((s) => s === '..')) reasons.push('Path contains ".." traversal.');
  if (segments.some((s) => s === '.')) reasons.push('Path contains "." segments.');
  if (path.startsWith('/') && !roots.some((r) => path === `/${r}` || path.startsWith(`/${r}/`)))
    reasons.push('Absolute path is outside the allowed script roots.');
  const normalized = segments.join('/');
  if (!normalized) reasons.push('Path has no usable segments.');
  const underRoot = roots.some((r) => normalized === r || normalized.startsWith(`${r}/`));
  if (normalized && !underRoot) reasons.push(`Path is not under an allowed root (${roots.join(', ')}).`);
  return { valid: reasons.length === 0, normalized: reasons.length === 0 ? normalized : null, reasons };
}

export function evaluateScriptEntry(entry: ScriptEntry): {
  path: string;
  valid: boolean;
  issues: string[];
  destructiveOpsRequireConfirmation: string[];
} {
  const v = validateScriptPath(entry.path);
  const issues = [...v.reasons];
  if (!entry.isDirectory && (entry.sizeBytes === null || entry.sizeBytes === undefined))
    issues.push('Size unknown; storage accounting will be incomplete.');
  return {
    path: entry.path, valid: v.valid && issues.length === 0, issues,
    destructiveOpsRequireConfirmation: ['upload-overwrite', 'delete'],
  };
}

export function planScriptOperation(input: {
  operation: ScriptOperationKind;
  path: string;
  existingPaths?: readonly string[];
  confirmed?: boolean;
  allowedRoots?: readonly string[];
}): ScriptOperationPlan {
  const reasons: string[] = [];
  const v = validateScriptPath(input.path, { allowedRoots: input.allowedRoots });
  reasons.push(...v.reasons);
  const exists = (input.existingPaths ?? []).includes(input.path);
  const destructive = input.operation === 'delete' || input.operation === 'upload-overwrite' || (input.operation === 'rename' && !exists);
  const requiresConfirmation = destructive || (input.operation === 'upload-new' && exists) || input.operation === 'rename';
  if (input.operation === 'upload-overwrite' && !exists) reasons.push('Overwrite requested but no existing entry at path; use upload-new.');
  if (input.operation === 'delete' && !exists) reasons.push('Delete requested but no existing entry at path.');
  const confirmed = input.confirmed === true;
  if (requiresConfirmation && !confirmed) reasons.push('Destructive operation requires explicit confirmation flag.');
  return {
    operation: input.operation, path: input.path,
    allowed: reasons.length === 0, requiresConfirmation, confirmed, reasons,
  };
}

export function evaluateScriptStorage(input: {
  entries: ScriptEntry[];
  capacityBytes?: number | null;
}): { status: 'ok' | 'over-capacity' | 'unknown'; usedBytes: number | null; capacityBytes: number | null; reason: string } {
  const sizes = input.entries.map((e) => e.sizeBytes).filter((n): n is number => typeof n === 'number' && Number.isFinite(n));
  const allKnown = input.entries.every((e) => e.isDirectory || (typeof e.sizeBytes === 'number' && Number.isFinite(e.sizeBytes)));
  const usedBytes = allKnown ? sizes.reduce((a, b) => a + b, 0) : null;
  const capacity = typeof input.capacityBytes === 'number' && Number.isFinite(input.capacityBytes) && input.capacityBytes > 0 ? input.capacityBytes : null;
  if (usedBytes === null || capacity === null)
    return { status: 'unknown', usedBytes, capacityBytes: capacity, reason: 'Capacity or per-entry sizes missing; storage status unverified.' };
  return {
    status: usedBytes > capacity ? 'over-capacity' : 'ok', usedBytes, capacityBytes: capacity,
    reason: usedBytes > capacity ? `${usedBytes} bytes exceeds capacity ${capacity}.` : `${usedBytes} of ${capacity} bytes used.`,
  };
}

export type LuaDiagnosticSeverity = 'error' | 'warning' | 'info';

export interface LuaDiagnostic {
  code: string;
  severity: LuaDiagnosticSeverity;
  line: number | null;
  message: string;
}

export interface LuaHeapEstimate {
  scrHeapSizeBytes: number | null;
  scriptBytes: number;
  estimatedRuntimeBytes: number;
  headroomBytes: number | null;
  utilizationPct: number | null;
  status: 'ok' | 'tight' | 'exceeds' | 'unknown';
  note: string;
}

export interface LuaScriptAnalysis {
  byteSize: number;
  lineCount: number;
  codeLineCount: number;
  hasReturnStatement: boolean;
  hasSchedulerReturn: boolean;
  hasInfiniteLoopWithoutYield: boolean;
  diagnostics: LuaDiagnostic[];
  heapEstimate: LuaHeapEstimate;
  summary: string;
  ok: boolean;
}

export interface AnalyzeLuaScriptOptions {
  scrHeapSizeBytes?: number | null;
  fileName?: string;
}

/**
 * Strip Lua comments and string literal contents while preserving newlines so
 * regex scans do not trigger false positives on comments or text strings and
 * line numbers remain exact.
 */
function stripCommentsAndStrings(source: string): string {
  const chars = [...source];
  const out = new Array<string>(chars.length);
  let i = 0;
  const blankRange = (start: number, end: number) => {
    for (let k = start; k < end; k++) {
      out[k] = chars[k] === '\n' ? '\n' : ' ';
    }
  };
  const matchLongBracket = (pos: number): number | null => {
    if (chars[pos] !== '[') return null;
    let eq = 0;
    let p = pos + 1;
    while (chars[p] === '=') { eq++; p++; }
    if (chars[p] !== '[') return null;
    return eq;
  };
  const findLongBracketClose = (pos: number, eq: number): number => {
    for (let p = pos; p < chars.length; p++) {
      if (chars[p] !== ']') continue;
      let matched = true;
      for (let e = 0; e < eq; e++) {
        if (chars[p + 1 + e] !== '=') { matched = false; break; }
      }
      if (matched && chars[p + 1 + eq] === ']') return p + 2 + eq;
    }
    return chars.length;
  };

  while (i < chars.length) {
    const ch = chars[i]!;
    if (ch === '-' && chars[i + 1] === '-') {
      const longEq = matchLongBracket(i + 2);
      if (longEq !== null) {
        const end = findLongBracketClose(i + 4 + longEq, longEq);
        blankRange(i, end);
        i = end;
        continue;
      }
      let end = i + 2;
      while (end < chars.length && chars[end] !== '\n') end++;
      blankRange(i, end);
      i = end;
      continue;
    }
    if (ch === '"' || ch === "'") {
      out[i] = ch;
      let p = i + 1;
      while (p < chars.length && chars[p] !== ch) {
        if (chars[p] === '\\' && p + 1 < chars.length) {
          out[p] = ' ';
          out[p + 1] = chars[p + 1] === '\n' ? '\n' : ' ';
          p += 2;
          continue;
        }
        out[p] = chars[p] === '\n' ? '\n' : ' ';
        p++;
      }
      if (p < chars.length) {
        out[p] = ch;
        i = p + 1;
      } else {
        i = p;
      }
      continue;
    }
    const longEq = matchLongBracket(i);
    if (longEq !== null) {
      const close = findLongBracketClose(i + 2 + longEq, longEq);
      out[i] = '"';
      blankRange(i + 1, Math.max(i + 1, close - 1));
      if (close > i + 1) out[close - 1] = '"';
      i = close;
      continue;
    }
    out[i] = ch;
    i++;
  }
  return out.join('');
}

function lineOfIndex(text: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i++) {
    if (text[i] === '\n') line++;
  }
  return line;
}

const RISKY_PATTERNS: ReadonlyArray<{
  code: string;
  severity: LuaDiagnosticSeverity;
  re: RegExp;
  message: string;
}> = [
  {
    code: 'unsafe-os-execute',
    severity: 'error',
    re: /\bos\s*\.\s*execute\s*\(|\bio\s*\.\s*popen\s*\(/g,
    message: 'Shell execution (os.execute / io.popen) is unsafe and unsupported in the flight controller Lua sandbox.',
  },
  {
    code: 'deprecated-loadstring',
    severity: 'warning',
    re: /\bloadstring\s*\(/g,
    message: 'loadstring() is deprecated in Lua 5.3; avoid dynamic code loading on flight controllers.',
  },
  {
    code: 'dynamic-code-execution',
    severity: 'warning',
    re: /\b(?:load|dofile)\s*\(/g,
    message: 'Dynamic code loading (load/dofile) increases heap churn and complicates static review.',
  },
  {
    code: 'deprecated-lua51-api',
    severity: 'warning',
    re: /\btable\s*\.\s*(?:getn|setn|foreach|foreachi)\s*\(|\bmath\s*\.\s*(?:atan2|pow|log10)\s*\(/g,
    message: 'Deprecated Lua 5.0/5.1 API detected; ArduPilot scripting runs Lua 5.3.',
  },
  {
    code: 'manual-gc-spike',
    severity: 'warning',
    re: /\bcollectgarbage\s*\(/g,
    message: 'Manual collectgarbage() calls can cause scheduler jitter; let the firmware manage GC.',
  },
  {
    code: 'blocking-millis-loop',
    severity: 'warning',
    re: /\bwhile\b[^\n]*\bmillis\s*\(\s*\)/g,
    message: 'Busy-wait loop using millis() can starve the Lua scheduler and trigger a watchdog abort.',
  },
  {
    code: 'filesystem-io-risk',
    severity: 'info',
    re: /\bio\s*\.\s*open\s*\(/g,
    message: 'Direct file I/O (io.open) requires SD card presence; guard against nil handles and keep writes brief.',
  },
];

function extractLoopBody(sanitized: string, doEndIndex: number): { body: string; endIndex: number } {
  const tokenRe = /\b(function|if|for|while|repeat|do|end|until)\b/g;
  tokenRe.lastIndex = doEndIndex;
  let depth = 1;
  let match: RegExpExecArray | null;
  while ((match = tokenRe.exec(sanitized)) !== null) {
    const kw = match[1]!;
    if (kw === 'end' || kw === 'until') {
      depth--;
      if (depth === 0) {
        return { body: sanitized.slice(doEndIndex, match.index), endIndex: match.index + kw.length };
      }
    } else if (kw === 'do') {
      // A `do` immediately belonging to `for`/`while` already opened a block;
      // check whether the preceding non-space token was closed by a condition.
      // Conservative heuristic: treat standalone `do` blocks only if preceded
      // by newline, `;`, `then`, `else`, or start of file.
      const before = sanitized.slice(Math.max(0, match.index - 24), match.index);
      if (/(?:^|[\n;]|\bthen|\belse|\bdo)\s*$/.test(before)) depth++;
    } else {
      depth++;
    }
  }
  return { body: sanitized.slice(doEndIndex), endIndex: sanitized.length };
}

function estimateLuaHeap(byteSize: number, scrHeapSizeBytes?: number | null): LuaHeapEstimate {
  const scrHeap =
    typeof scrHeapSizeBytes === 'number' && Number.isFinite(scrHeapSizeBytes) && scrHeapSizeBytes > 0
      ? Math.trunc(scrHeapSizeBytes)
      : null;
  // Heuristic estimate: parser + bytecode + baseline VM state overhead (clearly marked as estimate).
  const estimatedRuntimeBytes = byteSize > 0 ? Math.max(4096, Math.round(byteSize * 4)) : 0;
  if (scrHeap === null) {
    return {
      scrHeapSizeBytes: null,
      scriptBytes: byteSize,
      estimatedRuntimeBytes,
      headroomBytes: null,
      utilizationPct: null,
      status: 'unknown',
      note: 'SCR_HEAP_SIZE not reported; heap headroom cannot be verified. Heuristic runtime estimate only.',
    };
  }
  const headroomBytes = scrHeap - estimatedRuntimeBytes;
  const utilizationPct = Math.round((estimatedRuntimeBytes / scrHeap) * 1000) / 10;
  const status = headroomBytes < 0 ? 'exceeds' : utilizationPct >= 75 ? 'tight' : 'ok';
  const note =
    status === 'exceeds'
      ? `Estimated runtime footprint (~${estimatedRuntimeBytes} B) exceeds SCR_HEAP_SIZE (${scrHeap} B).`
      : status === 'tight'
        ? `Estimated runtime footprint (~${estimatedRuntimeBytes} B) uses ~${utilizationPct}% of SCR_HEAP_SIZE (${scrHeap} B); limited headroom.`
        : `Estimated runtime footprint (~${estimatedRuntimeBytes} B) leaves ~${headroomBytes} B headroom in SCR_HEAP_SIZE (${scrHeap} B).`;
  return {
    scrHeapSizeBytes: scrHeap,
    scriptBytes: byteSize,
    estimatedRuntimeBytes,
    headroomBytes,
    utilizationPct,
    status,
    note: `${note} (Heuristic estimate, not measured VM allocation.)`,
  };
}

/**
 * Pure static diagnostics for onboard Lua scripts (task 042).
 * Never executes script code; runs before upload and when inspecting
 * downloaded scripts.
 */
export function analyzeLuaScript(
  source: string,
  opts: AnalyzeLuaScriptOptions = {},
): LuaScriptAnalysis {
  const byteSize = new TextEncoder().encode(source).length;
  const lines = source.length === 0 ? [] : source.split(/\r?\n/);
  const lineCount = lines.length;
  const sanitized = stripCommentsAndStrings(source);
  const codeLines = sanitized.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const codeLineCount = codeLines.length;
  const diagnostics: LuaDiagnostic[] = [];

  if (codeLineCount === 0) {
    diagnostics.push({
      code: 'empty-script',
      severity: 'warning',
      line: null,
      message: `${opts.fileName ? `${opts.fileName}: ` : ''}Script contains no executable Lua statements.`,
    });
  }

  // Infinite loops without yield / return.
  let hasInfiniteLoopWithoutYield = false;
  const whileTrueRe = /\bwhile\s+(?:true|1)\s+do\b/g;
  let m: RegExpExecArray | null;
  while ((m = whileTrueRe.exec(sanitized)) !== null) {
    const { body } = extractLoopBody(sanitized, m.index + m[0].length);
    const hasYieldOrExit = /\breturn\b|\bbreak\b|\bcoroutine\s*\.\s*yield\b/.test(body);
    if (!hasYieldOrExit) {
      hasInfiniteLoopWithoutYield = true;
      diagnostics.push({
        code: 'infinite-loop-no-yield',
        severity: 'error',
        line: lineOfIndex(sanitized, m.index),
        message: 'Infinite loop (`while true do`) has no `return`, `break`, or `coroutine.yield`; ArduPilot requires scheduled `return fn, ms` yielding.',
      });
    }
  }

  const repeatRe = /\brepeat\b/g;
  while ((m = repeatRe.exec(sanitized)) !== null) {
    const untilMatch = /\buntil\s+false\b/g;
    untilMatch.lastIndex = m.index + m[0].length;
    const um = untilMatch.exec(sanitized);
    if (um) {
      const body = sanitized.slice(m.index + m[0].length, um.index);
      if (!/\breturn\b|\bbreak\b|\bcoroutine\s*\.\s*yield\b/.test(body)) {
        hasInfiniteLoopWithoutYield = true;
        diagnostics.push({
          code: 'infinite-loop-no-yield',
          severity: 'error',
          line: lineOfIndex(sanitized, m.index),
          message: 'Infinite loop (`repeat ... until false`) has no `return`, `break`, or `coroutine.yield`.',
        });
      }
    }
  }

  // Top-level scheduler return check (depth === 0).
  const blockTokenRe = /\b(function|if|for|while|repeat|end|until|return)\b/g;
  let depth = 0;
  let hasReturnStatement = false;
  let hasSchedulerReturn = false;
  while ((m = blockTokenRe.exec(sanitized)) !== null) {
    const kw = m[1]!;
    if (kw === 'return') {
      if (depth === 0) {
        hasReturnStatement = true;
        const restOfLine = sanitized.slice(m.index, sanitized.indexOf('\n', m.index) === -1 ? sanitized.length : sanitized.indexOf('\n', m.index));
        if (/\breturn\s+[^,\n]+,\s*(?:\d+|[A-Za-z_][\w.]*)/.test(restOfLine)) {
          hasSchedulerReturn = true;
        }
      }
    } else if (kw === 'end' || kw === 'until') {
      depth = Math.max(0, depth - 1);
    } else {
      depth++;
    }
  }

  if (codeLineCount > 0 && !hasReturnStatement) {
    diagnostics.push({
      code: 'missing-scheduler-return',
      severity: 'warning',
      line: null,
      message: 'No top-level `return` statement found. Scheduled ArduPilot Lua scripts normally return a callback and interval (e.g. `return update, 1000`).',
    });
  } else if (hasReturnStatement && !hasSchedulerReturn) {
    diagnostics.push({
      code: 'return-without-interval',
      severity: 'info',
      line: null,
      message: 'Top-level `return` does not specify a reschedule interval (`return fn, ms`); confirm this is intended (e.g. one-shot or library script).',
    });
  }

  // Block balance check.
  if (depth > 0) {
    diagnostics.push({
      code: 'unbalanced-blocks',
      severity: 'warning',
      line: null,
      message: `Unbalanced Lua blocks detected (${depth} unclosed block keyword(s)); verify matching \`end\` / \`until\`.`,
    });
  }

  // Deprecated / risky patterns.
  for (const rule of RISKY_PATTERNS) {
    rule.re.lastIndex = 0;
    let rm: RegExpExecArray | null;
    while ((rm = rule.re.exec(sanitized)) !== null) {
      diagnostics.push({
        code: rule.code,
        severity: rule.severity,
        line: lineOfIndex(sanitized, rm.index),
        message: rule.message,
      });
    }
  }

  // Heap headroom estimate.
  const heapEstimate = estimateLuaHeap(byteSize, opts.scrHeapSizeBytes);
  if (heapEstimate.status === 'exceeds') {
    diagnostics.push({
      code: 'heap-exceeded',
      severity: 'error',
      line: null,
      message: heapEstimate.note,
    });
  } else if (heapEstimate.status === 'tight') {
    diagnostics.push({
      code: 'heap-headroom-low',
      severity: 'warning',
      line: null,
      message: heapEstimate.note,
    });
  }

  const errorCount = diagnostics.filter((d) => d.severity === 'error').length;
  const warningCount = diagnostics.filter((d) => d.severity === 'warning').length;
  const ok = errorCount === 0;
  const summary = `${byteSize} B · ${lineCount} line(s) · ${errorCount} error(s), ${warningCount} warning(s) · heap: ${heapEstimate.status}`;

  return {
    byteSize,
    lineCount,
    codeLineCount,
    hasReturnStatement,
    hasSchedulerReturn,
    hasInfiniteLoopWithoutYield,
    diagnostics,
    heapEstimate,
    summary,
    ok,
  };
}
