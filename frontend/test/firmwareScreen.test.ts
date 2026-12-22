import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

// Server rendering skips the polling effects. These tests must never open a device.
test('firmware screen renders the selected target without granting erase access', async (t) => {
  const server = await createServer({
    configFile: false,
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  t.after(() => server.close());
  const { default: Firmware } = await server.ssrLoadModule('/src/components/Firmware.tsx');
  const render = (identity: unknown) =>
    renderToStaticMarkup(
      React.createElement(Firmware, { controller: identity && { identity, armed: false, firstSeenAtMs: 1 } }),
    );
  const identity = { vehicleKey: 'test', firmwareFamily: 'ardupilot', mavType: 2, systemId: 1 };
  const html = render({ ...identity, hardware: { apjBoardId: 1063 } });
  assert.match(html, /Download CubeOrangePlus Copter stable/);
  assert.match(html, /Download parameter backup/);
  assert.doesNotMatch(html, /Erase and install|STM32|DFU/);
  const ambiguous = render({ ...identity, hardware: { apjBoardId: 9 } });
  assert.match(ambiguous, /Confirm model/);
  assert.doesNotMatch(ambiguous, /Download CubeOrangePlus/);
  const offline = render(null);
  assert.match(offline, /No active controller/);
  assert.doesNotMatch(offline, /Download parameter backup|Erase and install/);
});
