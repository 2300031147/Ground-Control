import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

test('map instrument separates pressure and relative altitude and drops stale readings', async (t) => {
  const server = await createServer({
    configFile: false,
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  t.after(() => server.close());
  const { default: Instrument } = await server.ssrLoadModule('/src/components/MapInstrument.tsx');
  const render = (freshness: string, imperial = false) => {
    const sample = (value: unknown) => ({ validity: 'valid', freshness, value });
    return renderToStaticMarkup(
      React.createElement(Instrument, {
        imperial,
        snapshot: {
          flight: {
            attitude: sample({ rollDeg: 14, pitchDeg: -5 }),
            globalPosition: sample({ relativeAltM: 10 }),
          },
          pressure: [sample({ absPressureHpa: 1001.2 })],
        },
      }),
    );
  };
  const live = render('current');
  assert.match(live, /rotate\(-14\) translate\(0 -9\)/);
  assert.match(live, /1001.2 hPa/);
  assert.match(live, /REL 10.0 m/);
  assert.match(render('current', true), /REL 32.8 ft/);
  assert.match(render('stale'), /Attitude unavailable/);
  assert.doesNotMatch(render('stale'), /1001.2|10.0 m|NaN/);
});
