import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

test('FirmwareLibraryPanel and install-session banner render in SSR', async (t) => {
  const server = await createServer({
    configFile: false,
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  t.after(() => server.close());
  const mod = await server.ssrLoadModule('/src/components/FirmwareLibraryPanel.tsx');

  const panel = renderToStaticMarkup(React.createElement(mod.FirmwareLibraryPanel));
  assert.match(panel, /Offline firmware library/);
  assert.match(panel, /Storage used/);
  assert.match(panel, /Import local firmware file/);
  assert.match(panel, /SHA-256 verified before every installation use/);

  // No incomplete sessions in a fresh render: banner renders nothing.
  const banner = renderToStaticMarkup(React.createElement(mod.IncompleteInstallSessions));
  assert.equal(banner, '');
});
