import { apiFetch, vehicleRequest } from './gcsClient.ts';
export const auth = { authorized: true, actor: 'operator' };
export const station = (path: string, body?: unknown) =>
  apiFetch('/api/' + path, body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) });
export { vehicleRequest as vehicle };
export const endpoint = (id: string | null | undefined, p: string) =>
  id ? 'vehicles/' + encodeURIComponent(id) + '/' + p : null;
