import { expect, it, vi } from 'vitest';
import { dispatchVehicleAction } from '../../src/api/vehicle-actions.js';
import { encodeWsTextFrame } from '../../src/api/websocket-frame.js';
import type { GcsBackendApi } from '../../src/api/index.js';
import type { VehicleKey } from '../../src/models/index.js';

function request(subPath: string, body: Record<string, unknown>) {
  const land = vi.fn(async () => ({ accepted: true }));
  const input = {
    gcs: { flightControl: { land } } as unknown as GcsBackendApi,
    method: 'POST',
    subPath,
    vKey: 'test:1:1' as VehicleKey,
    url: new URL('http://localhost/'),
    readBody: vi.fn(async () => body),
  };
  return { land, input };
}
it('leaves unmatched routes unread', async () => {
  const { input } = request('unknown', {});
  expect(await dispatchVehicleAction(input)).toBeUndefined();
  expect(input.readBody).not.toHaveBeenCalled();
});
it('rejects invalid authorization before dispatch', async () => {
  const { land, input } = request('flight/land', { auth: { authorized: false, actor: 'operator' } });
  await expect(dispatchVehicleAction(input)).rejects.toMatchObject({ name: 'ZodError' });
  expect(land).not.toHaveBeenCalled();
});
it('preserves vehicle identity, authorization and response', async () => {
  const auth = { authorized: true, actor: 'operator' };
  const { land, input } = request('flight/land', { auth });
  expect(await dispatchVehicleAction(input)).toEqual({ status: 200, body: { accepted: true } });
  expect(land).toHaveBeenCalledWith(input.vKey, auth);
});
it.each([0, 125, 126, 65535, 65536])('frames %i UTF-8 bytes', (size) => {
  const text = size ? 'é' + 'a'.repeat(size - 2) : '';
  const frame = encodeWsTextFrame(text);
  const offset = size < 126 ? 2 : size < 65536 ? 4 : 10;
  expect(frame[0]).toBe(129);
  expect(frame[1]).toBe(offset === 2 ? size : offset === 4 ? 126 : 127);
  if (offset === 4) expect(frame.readUInt16BE(2)).toBe(size);
  if (offset === 10) expect(frame.readBigUInt64BE(2)).toBe(BigInt(size));
  expect(frame.subarray(offset).toString()).toBe(text);
});
