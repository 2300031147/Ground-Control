// Mandatory install-session recording (Prompt 14).
//
// DFU programming happens in the browser (WebUSB); the backend install
// session is the only durable record that the flash was erased,
// programmed and readback-verified. Swallowing a failed phase update
// would leave the session in `programming` forever: startup
// verification then refuses as `programming-incomplete` even though
// the controller holds a verified image, and retrying from scratch
// would re-erase a good flash. Mandatory transitions therefore retry
// the SAME idempotent request (backend `setPhase` preserves the first
// restart-requested timestamp) and then fail loudly with the cause —
// callers surface a retry-recording path instead of reprogramming.

export interface MandatoryPostOptions {
  /** Human-readable transition name for error messages. */
  label: string;
  attempts?: number;
  delaysMs?: readonly number[];
  sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function postMandatory<T>(
  send: () => Promise<T>,
  { label, attempts = 3, delaysMs = [250, 750], sleep = defaultSleep }: MandatoryPostOptions,
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await send();
    } catch (e) {
      lastError = e;
      if (attempt < attempts) {
        const delay = delaysMs[attempt - 1] ?? delaysMs[delaysMs.length - 1] ?? 0;
        if (delay > 0) await sleep(delay);
      }
    }
  }
  const cause = lastError instanceof Error ? lastError.message : String(lastError);
  throw new Error(
    `Install-session recording failed (${label}) after ${attempts} attempts: ${cause}. ` +
    'The flash operation itself already happened — do not reflash; retry recording instead.',
  );
}
