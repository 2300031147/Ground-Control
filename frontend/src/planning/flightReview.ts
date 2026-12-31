// PX4 Flight Review upload plan. Uploading requires explicit consent and a
// selected file; nothing here auto-uploads.

export type UploadState = 'idle' | 'blocked' | 'ready' | 'uploading' | 'processing' | 'done' | 'failed';

export interface PrivacyChecklistItem {
  id: string;
  label: string;
  required: boolean;
  done: boolean;
}

export interface UploadPlanInput {
  fileName: string | null;
  sizeBytes: number;
  consent: boolean;
  privacyAcknowledged: boolean;
}

export interface UploadPlan {
  allowed: boolean;
  blockedReasons: string[];
  state: UploadState;
  target: 'px4-flight-review';
  fileName: string | null;
  sizeBytes: number;
  consent: boolean;
  checklist: PrivacyChecklistItem[];
  warnings: string[];
}

export const FLIGHT_REVIEW_HOST = 'flightreview.px4.io';
export const FLIGHT_REVIEW_HOSTS = ['review.px4.io', 'logs.px4.io', 'flightreview.px4.io'] as const;
export const FLIGHT_REVIEW_UPLOAD_URL = 'https://review.px4.io/upload';
export const FLIGHT_REVIEW_FILE_FIELD = 'filearg';

export interface FlightReviewMetadata {
  description?: string;
  email?: string;
  type?: 'flightreport' | 'personal';
  allowForAnalysis?: boolean;
  obfuscation?: boolean;
  source?: string;
  publicLog?: boolean;
}

/**
 * Build multipart text fields matching the official PX4 flight_review upload
 * contract (file binary is appended separately under `filearg`).
 * Privacy-sensitive flags (`public`, `allowForAnalysis`) default to 'false'
 * unless explicitly opted in.
 */
export function buildFlightReviewFormFields(meta: FlightReviewMetadata = {}): Record<string, string> {
  return {
    description: meta.description?.trim() ?? '',
    email: meta.email?.trim() ?? '',
    type: meta.type ?? 'flightreport',
    allowForAnalysis: meta.allowForAnalysis === true ? 'true' : 'false',
    obfuscation: meta.obfuscation === true ? 'true' : 'false',
    source: meta.source?.trim() || 'Aerovhyn',
    public: meta.publicLog === true ? 'true' : 'false',
  };
}

export function extractFlightReviewUrl(responseText: string): string | null {
  const candidates = [...responseText.matchAll(/https?:\/\/[^\s"'<>\\)]+/g)].map((m) =>
    m[0]!.replace(/[.,;]+$/, ''),
  );
  return candidates.find((u) => isFlightReviewUrl(u)) ?? null;
}

function checklistFor(input: PrivacyChecklistItem[]): PrivacyChecklistItem[] {
  return input;
}

export function buildUploadPlan(input: UploadPlanInput): UploadPlan {
  const blockedReasons: string[] = [];
  if (!input.consent) blockedReasons.push('explicit-consent-required');
  if (!input.fileName?.trim()) blockedReasons.push('no-file-selected');
  if (!Number.isFinite(input.sizeBytes) || input.sizeBytes <= 0) blockedReasons.push('empty-or-invalid-file');
  if (!input.privacyAcknowledged) blockedReasons.push('privacy-not-acknowledged');

  const checklist: PrivacyChecklistItem[] = checklistFor([
    { id: 'consent', label: 'I explicitly consent to uploading this log to PX4 Flight Review.', required: true, done: input.consent },
    { id: 'file-selected', label: 'A log file has been selected.', required: true, done: Boolean(input.fileName?.trim()) },
    { id: 'privacy', label: 'I understand the log may contain location, timing and vehicle-identifying data.', required: true, done: input.privacyAcknowledged },
    { id: 'review-content', label: 'I have considered removing sensitive data before uploading (optional).', required: false, done: false },
  ]);

  const warnings: string[] = [];
  if (!input.privacyAcknowledged)
    warnings.push('The log may contain GPS positions, timestamps and vehicle identifiers that become publicly associated with the uploaded review.');

  return {
    allowed: blockedReasons.length === 0,
    blockedReasons,
    state: blockedReasons.length ? 'blocked' : 'ready',
    target: 'px4-flight-review',
    fileName: input.fileName?.trim() || null,
    sizeBytes: input.sizeBytes,
    consent: input.consent,
    checklist,
    warnings,
  };
}

export type UploadEvent =
  | { type: 'start' }
  | { type: 'progress'; percent: number }
  | { type: 'uploaded' }
  | { type: 'failed'; message: string }
  | { type: 'result'; url: string };

export interface UploadOutcome {
  plan: UploadPlan;
  state: UploadState;
  resultUrl: string | null;
  accepted: boolean;
  reason: string;
}

export function isFlightReviewUrl(url: string): boolean {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:') return false;
    return FLIGHT_REVIEW_HOSTS.some((host) => u.hostname === host || u.hostname.endsWith(`.${host}`));
  } catch {
    return false;
  }
}

/**
 * Advances upload state. 'start' is honoured only from 'ready' (i.e. consent
 * was given when the plan was built); a blocked plan can never start.
 */
export function advanceUpload(plan: UploadPlan, event: UploadEvent, resultUrl: string | null = null): UploadOutcome {
  const stay = (reason: string, url: string | null = resultUrl): UploadOutcome => ({ plan, state: plan.state, resultUrl: url, accepted: false, reason });
  switch (event.type) {
    case 'start':
      if (!plan.allowed || plan.state !== 'ready') return stay('Upload blocked: explicit consent and file selection are required before any upload can start.');
      return { plan: { ...plan, state: 'uploading' }, state: 'uploading', resultUrl: null, accepted: true, reason: 'Upload started by explicit user action.' };
    case 'progress':
      if (plan.state !== 'uploading') return stay(`Progress ignored in state ${plan.state}.`);
      if (!Number.isFinite(event.percent) || event.percent < 0 || event.percent > 100) return stay('Progress percent must be within 0-100.');
      return { plan, state: 'uploading', resultUrl: null, accepted: true, reason: `Upload at ${event.percent}%.` };
    case 'uploaded':
      if (plan.state !== 'uploading') return stay(`Cannot mark uploaded from state ${plan.state}.`);
      return { plan: { ...plan, state: 'processing' }, state: 'processing', resultUrl: null, accepted: true, reason: 'Upload complete; awaiting Flight Review processing.' };
    case 'failed':
      return { plan: { ...plan, state: 'failed' }, state: 'failed', resultUrl: null, accepted: true, reason: event.message || 'Upload failed.' };
    case 'result':
      if (plan.state !== 'processing' && plan.state !== 'uploading') return stay(`Result link ignored in state ${plan.state}.`);
      if (!isFlightReviewUrl(event.url)) return stay(`Result link '${event.url}' is not a Flight Review URL and was rejected.`);
      return { plan: { ...plan, state: 'done' }, state: 'done', resultUrl: event.url, accepted: true, reason: 'Flight Review link accepted.' };
  }
}
