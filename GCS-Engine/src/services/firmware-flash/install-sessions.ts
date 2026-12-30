import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { GcsError } from '../../models/index.js';
import type { FirmwareInstallSessionRecord } from '../../storage/repositories/index.js';

export type { FirmwareInstallSessionRecord };

export type FirmwareInstallPhase =
  | 'prepared'
  | 'erasing'
  | 'programming'
  | 'verifying'
  | 'restart-requested'
  | 'completed-verified'
  | 'failed-before-erase'
  | 'failed-after-erase'
  | 'interrupted';

/** Phases that no longer count as an incomplete install (mirrors the repository filter). */
export const FIRMWARE_INSTALL_EXCLUDED_PHASES: readonly FirmwareInstallPhase[] = [
  'completed-verified',
  'failed-before-erase',
  'cleared' as FirmwareInstallPhase,
];

export const firmwareInstallPhaseSchema = z.enum([
  'prepared',
  'erasing',
  'programming',
  'verifying',
  'restart-requested',
  'completed-verified',
  'failed-before-erase',
  'failed-after-erase',
  'interrupted',
]);

const optionalTrimmed = z
  .string()
  .trim()
  .max(256)
  .optional()
  .transform((v) => (v ? v : undefined));

export const beginFirmwareInstallSessionSchema = z.strictObject({
  kind: z.string().trim().min(1).max(64),
  stack: z.string().trim().min(1).max(64),
  target: optionalTrimmed,
  boardId: z.union([z.string().trim().min(1).max(64), z.number().int().positive()]).optional().transform(
    (v) => (v === undefined ? undefined : String(v)),
  ),
  controllerSerial: optionalTrimmed,
  firmwareSha256: z
    .string()
    .trim()
    .regex(/^[0-9a-f]{64}$/i, 'firmwareSha256 must be 64 hex characters'),
  firmwareVersion: optionalTrimmed,
});

export const updateFirmwareInstallSessionSchema = z.strictObject({
  phase: firmwareInstallPhaseSchema.optional(),
  verificationStatus: z.string().trim().min(1).max(256).optional(),
  lastError: z.string().max(2048).optional(),
});

export const completeFirmwareInstallSessionSchema = z.strictObject({
  verificationStatus: z.string().trim().min(1).max(256),
});

export type BeginFirmwareInstallSessionInput = z.infer<typeof beginFirmwareInstallSessionSchema>;
export type UpdateFirmwareInstallSessionInput = z.infer<typeof updateFirmwareInstallSessionSchema>;
export type CompleteFirmwareInstallSessionInput = z.infer<typeof completeFirmwareInstallSessionSchema>;

/** Narrow repository surface this service needs; `StorageRepositories` satisfies it structurally. */
export interface FirmwareInstallSessionRepository {
  saveFirmwareInstallSession(rec: FirmwareInstallSessionRecord): void;
  updateFirmwareInstallSession(
    sessionId: string,
    patch: {
      phase?: string;
      verificationStatus?: string | null;
      lastError?: string | null;
      updatedAtMs?: number;
    },
  ): void;
  getFirmwareInstallSession(sessionId: string): FirmwareInstallSessionRecord | null;
  listFirmwareInstallSessions(opts?: { incompleteOnly?: boolean }): FirmwareInstallSessionRecord[];
  deleteFirmwareInstallSession(sessionId: string): void;
}

export interface FirmwareInstallSessionServiceOptions {
  now?: () => number;
  newSessionId?: () => string;
}

export interface PresentedControllerIdentity {
  controllerSerial?: string | null;
  boardId?: string | number | null;
}

export interface FirmwareInstallSessionWithGuidance extends FirmwareInstallSessionRecord {
  recoveryGuidance: string;
}

export interface FirmwareInstallResumeGuidance {
  action: 'reinstall-required' | 'inspect-first';
  guidance: string;
}

const ACTIVE_PHASES: readonly FirmwareInstallPhase[] = [
  'prepared',
  'erasing',
  'programming',
  'verifying',
  'restart-requested',
];

export const DEFAULT_INTERRUPTED_STALE_MS = 30 * 60 * 1000;

function parseOrValidationError<T>(schema: z.ZodType<T>, value: unknown, label: string): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new GcsError('VALIDATION_ERROR', `${label}: ${result.error.issues.map((i) => i.message).join('; ')}`);
  }
  return result.data;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Recovery guidance for a persisted install session.
 *
 * NEVER auto-resume an erase: nothing in this module continues a flash.
 * Resume always requires fresh operator confirmation through the install
 * wizard; this guidance only tells the operator what to inspect or redo.
 */
export function firmwareInstallRecoveryGuidance(rec: FirmwareInstallSessionRecord): string {
  const target = [rec.kind, rec.stack, rec.target].filter(Boolean).join(' ');
  const fw = rec.firmwareVersion ? ` (firmware ${rec.firmwareVersion}, sha256 ${rec.firmwareSha256.slice(0, 12)}…)` : '';
  switch (rec.phase as FirmwareInstallPhase) {
    case 'prepared':
    case 'failed-before-erase':
      return `Install of ${target}${fw} stopped before erase in phase "${rec.phase}". No flash was erased for this session. Inspect the controller connection and retry from the firmware install wizard; operator confirmation is required before any erase.`;
    case 'restart-requested':
      return `Install of ${target}${fw} was written and verified and a restart was requested, but completion was never confirmed. Do not reflash blindly: reconnect, inspect the running firmware/version via telemetry, and only reinstall from the wizard if it does not match.`;
    case 'completed-verified':
      return `Install of ${target}${fw} completed and verified, but the session record was not cleared. Confirm the running version via telemetry; no reinstall is required if it matches.`;
    case 'erasing':
    case 'programming':
    case 'verifying':
    case 'failed-after-erase':
    case 'interrupted':
      return `PARTIAL / INTERRUPTED INSTALLATION of ${target}${fw} in phase "${rec.phase}" — DO NOT fly on this controller. Keep it in bootloader/DFU mode, read back / compare flash against sha256 ${rec.firmwareSha256} where the transport allows, then reinstall the complete verified image from the firmware install wizard with fresh operator confirmation. Never auto-resume an erase.${rec.lastError ? ` Last error: ${rec.lastError}` : ''}`;
    default:
      return `Install of ${target}${fw} is incomplete in phase "${rec.phase}". Inspect the controller and reinstall from the firmware install wizard with fresh operator confirmation; never auto-resume an erase.`;
  }
}

/**
 * Persistent firmware-installation recovery sessions.
 *
 * `begin()` MUST be called before any erase so an interrupted install is
 * discoverable after an app restart. This service never continues, resumes,
 * or replays a flash: {@link resumeGuidance} only classifies what a human
 * operator must do next, and any reinstall needs fresh confirmation.
 */
export class FirmwareInstallSessionService {
  private readonly repo: FirmwareInstallSessionRepository;
  private readonly now: () => number;
  private readonly newSessionId: () => string;

  constructor(
    repo: FirmwareInstallSessionRepository,
    nowOrOptions?: (() => number) | FirmwareInstallSessionServiceOptions,
  ) {
    this.repo = repo;
    if (typeof nowOrOptions === 'function') {
      this.now = nowOrOptions;
      this.newSessionId = () => randomUUID();
    } else {
      this.now = nowOrOptions?.now ?? (() => Date.now());
      this.newSessionId = nowOrOptions?.newSessionId ?? (() => randomUUID());
    }
  }

  /** Persist a new session in phase `prepared`. MUST be called before erase. */
  begin(input: BeginFirmwareInstallSessionInput): FirmwareInstallSessionRecord {
    const data = parseOrValidationError(beginFirmwareInstallSessionSchema, input, 'Invalid firmware install session');
    const nowMs = this.now();
    const rec: FirmwareInstallSessionRecord = {
      sessionId: this.newSessionId(),
      kind: data.kind,
      stack: data.stack,
      target: data.target ?? null,
      boardId: data.boardId ?? null,
      controllerSerial: data.controllerSerial ?? null,
      firmwareSha256: data.firmwareSha256.toLowerCase(),
      firmwareVersion: data.firmwareVersion ?? null,
      phase: 'prepared',
      verificationStatus: null,
      lastError: null,
      createdAtMs: nowMs,
      updatedAtMs: nowMs,
    };
    this.repo.saveFirmwareInstallSession(rec);
    return rec;
  }

  setPhase(
    sessionId: string,
    phase: FirmwareInstallPhase,
    details?: { verificationStatus?: string; lastError?: string | Error },
  ): FirmwareInstallSessionRecord {
    const parsedPhase = parseOrValidationError(firmwareInstallPhaseSchema, phase, 'Invalid firmware install phase');
    this.requireSession(sessionId);
    this.repo.updateFirmwareInstallSession(sessionId, {
      phase: parsedPhase,
      ...(details?.verificationStatus !== undefined ? { verificationStatus: details.verificationStatus } : {}),
      ...(details?.lastError !== undefined ? { lastError: errorMessage(details.lastError) } : {}),
      updatedAtMs: this.now(),
    });
    return this.requireSession(sessionId);
  }

  /** Record a failure, distinguishing failures before erase from partial installs after erase. */
  fail(sessionId: string, error: unknown, beforeErase: boolean): FirmwareInstallSessionRecord {
    this.requireSession(sessionId);
    this.repo.updateFirmwareInstallSession(sessionId, {
      phase: beforeErase ? 'failed-before-erase' : 'failed-after-erase',
      lastError: errorMessage(error),
      updatedAtMs: this.now(),
    });
    return this.requireSession(sessionId);
  }

  /**
   * Mark the session `completed-verified`, then clear (delete) the record.
   * The phase write makes the intent durable before deletion in case the
   * process dies between the two steps.
   */
  complete(sessionId: string, verificationStatus: string): { cleared: true; sessionId: string } {
    const parsed = parseOrValidationError(
      completeFirmwareInstallSessionSchema,
      { verificationStatus },
      'Invalid firmware install completion',
    );
    this.requireSession(sessionId);
    this.repo.updateFirmwareInstallSession(sessionId, {
      phase: 'completed-verified',
      verificationStatus: parsed.verificationStatus,
      updatedAtMs: this.now(),
    });
    this.repo.deleteFirmwareInstallSession(sessionId);
    return { cleared: true, sessionId };
  }

  listIncomplete(): FirmwareInstallSessionWithGuidance[] {
    return this.repo
      .listFirmwareInstallSessions({ incompleteOnly: true })
      .map((rec) => ({ ...rec, recoveryGuidance: firmwareInstallRecoveryGuidance(rec) }));
  }

  /**
   * Guard against restoring/installing onto a different controller: when the
   * record carries a controller serial / board id and the presented identity
   * carries the same field with a different value, throw CONFLICT. Identity
   * fields absent from `presented` are not compared (the caller cannot
   * attest to them), but a present-and-different value always blocks.
   */
  assertResumable(sessionId: string, presented: PresentedControllerIdentity = {}): FirmwareInstallSessionRecord {
    const rec = this.requireSession(sessionId);
    if (
      rec.controllerSerial &&
      presented.controllerSerial &&
      rec.controllerSerial.toLowerCase() !== presented.controllerSerial.trim().toLowerCase()
    ) {
      throw new GcsError(
        'CONFLICT',
        `Firmware install session ${sessionId} belongs to controller ${rec.controllerSerial}, not presented controller ${presented.controllerSerial}. Refusing to restore to a different controller.`,
      );
    }
    if (
      rec.boardId &&
      presented.boardId !== undefined &&
      presented.boardId !== null &&
      String(presented.boardId) !== rec.boardId
    ) {
      throw new GcsError(
        'CONFLICT',
        `Firmware install session ${sessionId} belongs to board ${rec.boardId}, not presented board ${String(presented.boardId)}. Refusing to restore to a different controller.`,
      );
    }
    return rec;
  }

  /**
   * Classify the next human step for an incomplete session. Never resumes a
   * flash automatically: `reinstall-required` still needs fresh operator
   * confirmation in the install wizard, and `inspect-first` needs a
   * read-only inspection (telemetry / read-back compare) first.
   */
  resumeGuidance(sessionId: string, presented: PresentedControllerIdentity = {}): FirmwareInstallResumeGuidance {
    const rec = this.assertResumable(sessionId, presented);
    switch (rec.phase as FirmwareInstallPhase) {
      case 'prepared':
      case 'failed-before-erase':
        return { action: 'inspect-first', guidance: firmwareInstallRecoveryGuidance(rec) };
      case 'restart-requested':
      case 'completed-verified':
        return { action: 'inspect-first', guidance: firmwareInstallRecoveryGuidance(rec) };
      case 'erasing':
      case 'programming':
      case 'verifying':
      case 'failed-after-erase':
      case 'interrupted':
        return { action: 'reinstall-required', guidance: firmwareInstallRecoveryGuidance(rec) };
      default:
        return { action: 'inspect-first', guidance: firmwareInstallRecoveryGuidance(rec) };
    }
  }

  /**
   * On (re)launch, mark still-active sessions untouched for longer than
   * `staleMs` as `interrupted` (persisted) so the UI can surface them.
   * Terminal-ish phases (`failed-after-erase`, `failed-before-erase`) are
   * left untouched. Returns the sessions marked, with recovery guidance.
   */
  detectInterrupted(
    nowMs: number = this.now(),
    staleMs: number = DEFAULT_INTERRUPTED_STALE_MS,
  ): FirmwareInstallSessionWithGuidance[] {
    const marked: FirmwareInstallSessionWithGuidance[] = [];
    for (const rec of this.repo.listFirmwareInstallSessions({ incompleteOnly: true })) {
      if (!(ACTIVE_PHASES as readonly string[]).includes(rec.phase)) continue;
      if (nowMs - rec.updatedAtMs < staleMs) continue;
      this.repo.updateFirmwareInstallSession(rec.sessionId, { phase: 'interrupted', updatedAtMs: nowMs });
      const updated = this.repo.getFirmwareInstallSession(rec.sessionId) ?? { ...rec, phase: 'interrupted', updatedAtMs: nowMs };
      marked.push({ ...updated, recoveryGuidance: firmwareInstallRecoveryGuidance(updated) });
    }
    return marked;
  }

  private requireSession(sessionId: string): FirmwareInstallSessionRecord {
    const rec = this.repo.getFirmwareInstallSession(sessionId);
    if (!rec) {
      throw new GcsError('VALIDATION_ERROR', `Firmware install session not found: ${sessionId}`);
    }
    return rec;
  }
}
