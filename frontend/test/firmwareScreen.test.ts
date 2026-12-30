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
  assert.match(html, /CubeOrangePlus/);
  assert.match(html, /Choose/);
  assert.match(html, /Review/);
  assert.doesNotMatch(html, /Download CubeOrangePlus Copter stable/);
  assert.match(html, /Download parameter backup/);
  const cross = render({ ...identity, hardware: { apjBoardId: 3, vendorId: 0x8836, productId: 0x1717 } });
  assert.match(cross, /CrossFlight requires RadioLink/);
  assert.doesNotMatch(cross, /mini-pix|Identify controller|Erase and install/);
  assert.doesNotMatch(html, /Erase and install|STM32|DFU/);
  const ambiguous = render({ ...identity, hardware: { apjBoardId: 9 } });
  assert.match(ambiguous, /Confirm model/);
  assert.doesNotMatch(ambiguous, /Download CubeOrangePlus/);
  const offline = render(null);
  assert.match(offline, /No active controller/);
  assert.match(offline, /Advanced/);
  assert.match(offline, /Connect your flight controller directly/);
  assert.match(offline, /USB recovery/);
  assert.match(offline, /Betaflight &amp; INAV/);
  assert.doesNotMatch(offline, /Choose hardware manually|Erase and recover/);
  assert.doesNotMatch(offline, /Check USB bootloader|Firmware package/);
  assert.doesNotMatch(offline, /Download parameter backup|Erase and install/);
});

test('guided RC starts with a neutral pose and motor outputs stay locked until secured', async (t) => {
  const server = await createServer({
    configFile: false,
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  t.after(() => server.close());
  const { RadioMapping } = await server.ssrLoadModule('/src/components/Commissioning.tsx');
  const { MotorSetupPanel } = await server.ssrLoadModule('/src/components/MotorSetupPanel.tsx');
  const radio = renderToStaticMarkup(
    React.createElement(RadioMapping, { id: 'bench', enabled: true, signal: false }),
  );
  assert.match(radio, /Waiting for at least four/);
  assert.match(radio, /1\/9 · Center/);
  assert.match(radio, /Mode 2 target/);
  const motor = (secured: boolean, active: boolean) =>
    renderToStaticMarkup(
      React.createElement(MotorSetupPanel, {
        p: () => 1,
        activeMotors: [],
        quad: true,
        ready: true,
        motorPropsRemoved: secured,
        active,
        motorThrottlePct: 5,
      }),
    );
  assert.equal(motor(false, false).match(/<button[^>]*disabled/g)?.length, 4);
  assert.equal(motor(true, true).match(/<button[^>]*disabled/g)?.length, 4);
  assert.doesNotMatch(motor(true, false), /<button[^>]*disabled/);
});

test('Safety combines reported settings and keeps changes behind review', async (t) => {
  const server = await createServer({
    configFile: false,
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  t.after(() => server.close());
  const { default: SetupFields } = await server.ssrLoadModule('/src/components/SetupFields.tsx');
  const render = (names: string[], enabled: boolean) =>
    renderToStaticMarkup(
      React.createElement(SetupFields, {
        section: 'safety',
        enabled,
        parameters: Object.fromEntries(names.map((name) => [name, { name, value: 1, wireType: 6 }])),
        choices: Object.fromEntries(
          names.map((name) => [
            name,
            {
              options: name === 'FS_GCS_ENABLE' ? [['1', 'Return to launch']] : [],
              bits: name === 'ARMING_CHECK' ? [['0', 'All checks']] : [],
              readOnly: false,
            },
          ]),
        ),
      }),
    );
  const ap = render(
    [
      'FS_GCS_ENABLE',
      'FS_GCS_TIMEOUT',
      'FS_THR_VALUE',
      'BATT_LOW_VOLT',
      'FENCE_ENABLE',
      'RTL_ALT',
      'ARMING_CHECK',
    ],
    false,
  );
  for (const title of [
    'Ground station',
    'Radio',
    'Battery',
    'Geofence',
    'Return and land',
    'Arming checks',
    'Return to launch',
    'All checks',
  ])
    assert.ok(ap.includes(title), title);
  assert.equal(ap.match(/disabled=""/g)?.length, 7);
  const px = render(['NAV_DLL_ACT', 'COM_DL_LOSS_T', 'NAV_RCL_ACT', 'COM_RC_LOSS_T'], true);
  assert.match(px, /NAV_DLL_ACT/);
  assert.match(px, /COM_DL_LOSS_T/);
  assert.match(px, /COM_RC_LOSS_T/);
  assert.doesNotMatch(px, /Battery|Geofence|FS_GCS_ENABLE|Review changes|disabled=/);
});
