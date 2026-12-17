export type GcsErrorCode =
  | 'TRANSPORT_ERROR'
  | 'PROTOCOL_ERROR'
  | 'TIMEOUT'
  | 'CANCELLED'
  | 'UNAUTHORIZED'
  | 'PRECONDITION_FAILED'
  | 'UNSUPPORTED'
  | 'VALIDATION_ERROR'
  | 'VEHICLE_NOT_FOUND'
  | 'LINK_NOT_FOUND'
  | 'COMMAND_REJECTED'
  | 'STORAGE_ERROR'
  | 'CONFLICT'
  | 'INTERNAL_ERROR';

export class GcsError extends Error {
  public readonly code: GcsErrorCode;
  public readonly details?: Record<string, unknown>;
  public readonly cause?: unknown;

  constructor(
    code: GcsErrorCode,
    message: string,
    options?: { details?: Record<string, unknown>; cause?: unknown },
  ) {
    super(message);
    this.name = 'GcsError';
    this.code = code;
    this.details = options?.details;
    this.cause = options?.cause;
  }
}

export function toGcsError(err: unknown, fallbackCode: GcsErrorCode = 'INTERNAL_ERROR'): GcsError {
  if (err instanceof GcsError) return err;
  if (err instanceof Error) {
    return new GcsError(fallbackCode, err.message, { cause: err });
  }
  return new GcsError(fallbackCode, String(err));
}
