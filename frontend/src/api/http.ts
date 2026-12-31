export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly details?: Record<string, unknown>;

  constructor(status: number, body: unknown) {
    const data: Record<string, unknown> =
      body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
    const code = typeof data.error === 'string' ? data.error : undefined;
    const message = typeof data.message === 'string' ? data.message : '';
    const count = Array.isArray(data.applied) ? data.applied.length : 0;
    super(
      data.failed
        ? `Stopped at ${data.failed} after ${count} changes. ${code || message || 'HTTP ' + status}`
        : message || code || `HTTP ${status}`,
    );
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details =
      data.details && typeof data.details === 'object' ? (data.details as Record<string, unknown>) : undefined;
  }
}

// Never replay requests automatically. A lost write acknowledgement is ambiguous.
export async function request(
  { baseUrl, token }: { baseUrl: string; token: string },
  path: string,
  options: RequestInit = {},
): Promise<unknown> {
  const headers = new Headers(options.headers);
  if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  if (!headers.has('Authorization')) headers.set('Authorization', 'Bearer ' + token);
  const timeout = path.includes('/logs') || path.includes('/files') ? 180000 : 4000;
  const res = await fetch(baseUrl + path, {
    ...options,
    headers,
    signal: options.signal ?? (!options.method ? AbortSignal.timeout(timeout) : undefined),
  });
  const text = await res.text();
  let data: unknown;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { message: text };
  }
  if (!res.ok) throw new ApiError(res.status, data);
  return data;
}
