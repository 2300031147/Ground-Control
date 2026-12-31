// MAVLink 2 signing key validation and encoding helpers (Task 087).
// Never echoes key material in error messages.

export type SigningKeyEncoding = 'utf8' | 'hex' | 'base64';

export const MAVLINK2_SIGNING_KEY_BYTES = 32;

export function validateSigningLinkId(linkId: string): string {
  const trimmed = linkId.trim();
  if (!trimmed) throw new Error('Link ID is required.');
  if (trimmed.length > 128) throw new Error('Link ID must be at most 128 characters.');
  return trimmed;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

function decodeHex(text: string): Uint8Array {
  const clean = text.replace(/[\s:_-]+/g, '');
  if (!clean || clean.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(clean)) {
    throw new Error('Hex signing key must contain valid hexadecimal byte pairs (64 hex characters for 32 bytes).');
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function decodeBase64(text: string): Uint8Array {
  const clean = text.replace(/\s+/g, '');
  if (!clean || !/^[A-Za-z0-9+/]*={0,2}$/.test(clean) || clean.length % 4 !== 0) {
    throw new Error('Base64 signing key is not valid base64.');
  }
  let binary: string;
  try {
    binary = atob(clean);
  } catch {
    throw new Error('Base64 signing key could not be decoded.');
  }
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

export interface ValidatedSigningKey {
  bytes: Uint8Array;
  base64: string;
}

export function validateSigningKey(input: string, encoding: SigningKeyEncoding = 'utf8'): ValidatedSigningKey {
  if (!input) throw new Error('Signing key is required.');
  let bytes: Uint8Array;
  if (encoding === 'utf8') {
    bytes = new TextEncoder().encode(input);
  } else if (encoding === 'hex') {
    bytes = decodeHex(input);
  } else {
    bytes = decodeBase64(input);
  }

  if (bytes.length !== MAVLINK2_SIGNING_KEY_BYTES) {
    throw new Error(`Signing key must be exactly ${MAVLINK2_SIGNING_KEY_BYTES} bytes (got ${bytes.length}).`);
  }
  if (bytes.every((b) => b === 0)) {
    throw new Error('Signing key must not be all zeros.');
  }

  return { bytes, base64: bytesToBase64(bytes) };
}
