// Strict RTCM3 message-type allow-list parser (Tasks 080/081).
// Prevents empty input from coercing to 0 (Number("") === 0), supports
// comma- and whitespace-separated lists, enforces positive 12-bit RTCM
// message numbers (1..4095), and reports invalid tokens explicitly.

export interface ParsedRtcmFilter {
  types: number[];
  invalid: string[];
}

export const RTCM_MIN_MESSAGE_TYPE = 1;
export const RTCM_MAX_MESSAGE_TYPE = 4095;

export function parseRtcmMessageTypes(text: string): ParsedRtcmFilter {
  const seen = new Set<number>();
  const types: number[] = [];
  const invalid: string[] = [];

  for (const raw of text.split(/[\s,]+/)) {
    const token = raw.trim();
    if (!token) continue;
    if (!/^\d+$/.test(token)) {
      invalid.push(token);
      continue;
    }
    const n = Number(token);
    if (!Number.isSafeInteger(n) || n < RTCM_MIN_MESSAGE_TYPE || n > RTCM_MAX_MESSAGE_TYPE) {
      invalid.push(token);
      continue;
    }
    if (!seen.has(n)) {
      seen.add(n);
      types.push(n);
    }
  }

  return { types, invalid };
}
