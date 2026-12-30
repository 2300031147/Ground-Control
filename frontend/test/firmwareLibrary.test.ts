import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { compatibleLibraryQuery, libraryPackageMetaLabel } from '../src/planning/firmwareLibrary.ts';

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

test('libraryPackageMetaLabel summarizes recorded hardware metadata only', () => {
  assert.equal(libraryPackageMetaLabel({}), '');
  assert.equal(
    libraryPackageMetaLabel({ boardId: 50, hardwareRevision: 'rev3', vehicleType: 'Copter', mcu: 'STM32H743' }),
    'board 50 · rev3 · Copter · STM32H743',
  );
  assert.equal(libraryPackageMetaLabel({ vehicleType: 'Plane' }), 'Plane');
});

test('compatibleLibraryQuery includes only present identity fields', () => {
  assert.equal(
    compatibleLibraryQuery({ stack: 'ardupilot', target: 'CubeOrange' }),
    'stack=ardupilot&target=CubeOrange',
  );
  const q = new URLSearchParams(compatibleLibraryQuery({
    stack: 'betaflight', target: 'MATEKF405TE', manufacturer: 'MTKS', mcu: 'STM32F405', boardId: 0,
  }));
  assert.equal(q.get('manufacturer'), 'MTKS');
  assert.equal(q.get('mcu'), 'STM32F405');
  assert.equal(q.get('boardId'), null);
  const ap = new URLSearchParams(compatibleLibraryQuery({
    stack: 'ardupilot', target: 'CubeOrange', boardId: 50.9, vehicleType: 'Copter',
  }));
  assert.equal(ap.get('boardId'), '50');
  assert.equal(ap.get('vehicleType'), 'Copter');
});
