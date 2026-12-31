import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { preview } from 'vite';
import { isolatedBackend } from '../../scripts/test-server.mjs';
import { CrossFlightFixture } from '../../GCS-Engine/tests/fixtures/crossflight.ts';

test('production UI connects and opens planner, setup and parameter deep links', { timeout: 45000 }, async (t) => {
  const ui = await preview({ configFile: false, preview: { host: '127.0.0.1', port: 0 } });
  t.after(() => ui.close());
  const address = ui.httpServer.address();
  assert.ok(address && typeof address !== 'string');
  const origin = 'http://127.0.0.1:' + address.port;
  const { server, token } = await isolatedBackend(t, origin);
  const { host, port } = await server.start();
  const api = `http://${host}:${port}`;
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(7000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/*', (route) =>
    [origin, api].includes(new URL(route.request().url()).origin) ? route.continue() : route.abort(),
  );
  await page.addInitScript(
    ({ api, token }) => {
      localStorage.setItem('gcs_base_url', api);
      localStorage.setItem('gcs_api_token', token);
    },
    { api, token },
  );
  await page.goto(origin);
  await page.getByText('No flight controller', { exact: true }).waitFor();
  for (const [width, height] of [
    [1536, 800],
    [1280, 720],
    [1024, 660],
  ] as const) {
    await page.setViewportSize({ width, height });
    const map = await page.locator('.map-viewport').boundingBox();
    const dial = await page.locator('.map-instrument').boundingBox();
    assert.ok(map && dial);
    const compass = page.getByRole('button', { name: 'Heading unavailable · Recenter map' });
    const rose = await compass.boundingBox();
    const chart = await page.locator('.hud-chart-card').boundingBox();
    const controls = await page.locator('.map-controls-stack').boundingBox();
    assert.ok(rose && chart && controls);
    assert.ok(Math.abs(rose.x + rose.width - chart.x - chart.width) < 1);
    assert.ok(rose.y + rose.height < chart.y);
    assert.ok(controls.y + controls.height < rose.y);
    assert.equal(await compass.textContent(), 'NESW—');
    assert.ok(Math.abs(dial.y - map.y - 15) <= 1);
    assert.ok(Math.abs(map.x + map.width - dial.x - dial.width - 15) <= 1);
    for (const selector of ['.map-controls-stack', '.hud-chart-card']) {
      const box = await page.locator(selector).boundingBox();
      assert.ok(box && (box.y >= dial.y + dial.height || box.x + box.width <= dial.x));
    }
  }
  await page.setViewportSize({ width: 1280, height: 720 });
  const nav = page.getByRole('navigation', { name: 'Primary Navigation' });
  const select = (name: string) => nav.getByRole('button', { name }).click();
  await select('Flight Routes & Waypoints');
  await page.getByLabel('Mission Plan Toolbar').waitFor();
  assert.equal(await page.getByText('Station settings', {exact:true}).count(), 0);
  await select('Calibration & Setup');
  await page.locator('.setup-body').waitFor();
  const setupNav = page.getByRole('navigation', { name: 'Vehicle setup' });
  await setupNav.getByRole('button', { name: 'Firmware', exact: true }).click();
  const fw = page.locator('.firmware-flow');
  await fw.getByText('Connect your flight controller directly by USB.').waitFor();
  await fw.getByRole('checkbox', { name: 'Advanced' }).check();
  await fw.getByRole('button', { name: 'USB recovery' }).click();
  await fw.getByText('Recover a board that will not start').waitFor();
  await fw.getByRole('checkbox', { name: 'Advanced' }).uncheck();
  await fw.getByText('Recover a board that will not start').waitFor({ state: 'hidden' });
  await fw.getByRole('button', { name: 'USB recovery' }).click();
  await fw.getByRole('button', { name: 'Recover in USB DFU mode' }).click();
  assert.ok(await fw.getByRole('button', { name: 'Identify and save backup' }).isDisabled());
  await fw.getByRole('button', { name: 'Back to firmware' }).click();
  await page.route('**/recovery/devices', (route) =>
    route.fulfill({
      json: {
        devices: ['A', 'B'].map((serialNumber) => ({
          path: 'USB-' + serialNumber,
          serialNumber,
          vendorId: serialNumber === 'A' ? '8836' : '26ac',
          productId: serialNumber === 'A' ? '1717' : '0011',
          radioAdapter: false,
        })),
      },
    }),
  );
  const picker = fw.getByRole('combobox', { name: 'Direct USB device' });
  await picker.waitFor();
  assert.equal(await picker.inputValue(), '');
  await picker.selectOption({ index: 1 });
  await fw.getByText('RadioLink detected. Only matching manufacturer firmware will be offered.', { exact: true }).waitFor();
  await fw.getByRole('heading', { name: 'RadioLink CrossFlight', exact: true }).waitFor();
  assert.ok(await fw.getByRole('button', { name: 'Identify controller' }).isDisabled());
  assert.equal(await fw.getByText('Erase and install').count(), 0);
  await picker.selectOption({ index: 2 });
  await fw.getByText(/USB device detected/).waitFor();
  assert.match(await picker.inputValue(), /USB-B/);
  assert.equal(await fw.getByText('Erase and install').count(), 0);
  const requests: string[] = [];
  const image = {
    boardId: 56,
    stack: 'ardupilot',
    model: 'Pixhawk6C',
    family: 'Copter',
    channel: 'Stable',
    version: '4.7.3',
    sha256: 'a'.repeat(64),
    base64: 'YQ==',
    imageSize: 1410000,
    integrity: 'Build checked',
  };
  const replies: Record<string, unknown> = {
    'recovery/begin': { session: 'test-session' },
    'recovery/probe': { boardId: 56, port: 'USB-B', serial: 'B', flashSize: 2000000, boardRev: 1, blRev: 5 },
    'firmware/catalog': {
      releases: [
        { ...image, id: 'one' },
        { ...image, id: 'two', model: 'Pixhawk6C-bdshot' },
      ],
    },
    'firmware/package': image,
    'recovery/inspect': {
      ticket: 'test-ticket',
      crcVerified: false,
      expires: Date.now() + 60000,
      imageSize: image.imageSize,
      sha256: image.sha256,
    },
    'recovery/execute': { crcVerified: true, boardId: 56 },
  };
  for (const [routeName, json] of Object.entries(replies)) {
    await page.route('**/api/' + routeName, (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      requests.push(routeName);
      return route.fulfill({ json });
    });
  }
  const identify = fw.getByRole('button', { name: 'Identify controller' });
  assert.ok(await identify.isDisabled());
  await fw.getByRole('checkbox', { name: /Direct USB,/ }).check();
  await identify.click();
  const variants = fw.getByRole('combobox', { name: 'Hardware variant' });
  await variants.waitFor();
  const next = fw.getByRole('button', { name: 'Continue' });
  assert.ok(await next.isDisabled());
  await variants.selectOption('Pixhawk6C');
  await next.click();
  const erase = fw.getByRole('button', { name: 'Erase and install' });
  await erase.waitFor();
  assert.deepEqual(requests, [
    'recovery/begin',
    'recovery/probe',
    'firmware/catalog',
    'firmware/package',
    'recovery/inspect',
  ]);
  assert.ok(await erase.isDisabled());
  await fw.getByRole('checkbox', { name: /I verified the target/ }).check();
  await erase.click();
  await fw.getByText('Keep USB connected', { exact: true }).waitFor();
  await fw.getByText('Write checksum matched. Waiting for the same controller to report its firmware version…', { exact: true }).waitFor();
  assert.equal(requests.filter((item) => item === 'recovery/execute').length, 1);
  assert.equal(await fw.getByRole('button', { name: /Done|Close/ }).count(), 0);
  await setupNav.getByRole('button', { name: 'Sensors', exact: true }).click();
  await page.getByRole('navigation', { name: 'Sensors options' }).waitFor();

  for (const name of [
    'Fleet Overview',
    'Recordings & Logs',
    'Diagnostics & Guide',
    'Replay flight data',
    'Application Settings',
  ]) {
    await select(name);
    await nav.getByRole('button', { name, pressed: true }).waitFor();
  }
  await page.getByText(/Frontend .* · Engine [0-9]/).waitFor();
  for (const [name, label] of [
    ['Telemetry & logging', 'Automatic recording'], ['GNSS receiver', 'Serial receiver'],
    ['RTK & NTRIP', 'u-blox base · TMODE3'], ['ADS-B', 'External traffic · SBS port'],
  ] as const) {
    await page.locator('.cal-sidebar').getByRole('button', { name, exact: true }).click();
    await page.getByText(label, {exact: true}).waitFor();
  }
  // The Stop control belongs to the original test even after leaving Setup.
  const pulse = { id: '732a530d-055b-4c52-9f49-b54eef9dcef3', vehicleKey:'test:1:1', motor:2,
    phase:'pending', remainingMs:9100 };
  let stopped = false;
  await page.route('**/api/controls/status', route =>
    route.fulfill({json:{flightCommands:false, motorTests:stopped ? [] : [pulse]}}));
  await page.route('**/setup/motor-stop', route => {
    assert.ok(decodeURIComponent(route.request().url()).endsWith('/test:1:1/setup/motor-stop'));
    assert.equal(route.request().postDataJSON().id, pulse.id);
    stopped = true;
    return route.fulfill({json:{accepted:true}});
  });
  const stop = page.getByRole('button', {name:'Stop motor', exact:true});
  await stop.waitFor();
  await select('Mission Control');
  await stop.click();
  await stop.waitFor({state:'hidden'});
  assert.ok(stopped);
  await page.goto(origin + '/#parameters');
  await page.reload();
  await page.getByText('Connect a flight controller to read its parameters.').waitFor();
  assert.deepEqual(errors, []);
});

for (const model of ['CrossFlight', 'CrossFlight-CE']) {
  test(model + ' guided update uses the production API with an isolated serial device', { timeout: 90000 }, async t => {
    const ui = await preview({ configFile: false, preview: { host: '127.0.0.1', port: 0 } });
    t.after(() => ui.close());
    const address = ui.httpServer.address();
    assert.ok(address && typeof address !== 'string');
    const origin = 'http://127.0.0.1:' + address.port;
    const fixture = new CrossFlightFixture();
    const ce = model === 'CrossFlight-CE';
    if (ce) Object.assign(fixture.device, { path: '/dev/ttyACM0', friendlyName: 'CrossFlight-CE BL' });
    const { server, token } = await isolatedBackend(t, origin, fixture);
    const { host, port } = await server.start();
    const api = 'http://' + host + ':' + port;
    const browser = await chromium.launch();
    t.after(() => browser.close());
    const page = await browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/*', route =>
      [api, origin].includes(new URL(route.request().url()).origin) ? route.continue() : route.abort());
    await page.addInitScript(({ api, token }) => {
      localStorage.setItem('gcs_base_url', api);
      localStorage.setItem('gcs_api_token', token);
    }, {api, token});
    await page.goto(origin);
    await page.getByText('No flight controller', { exact: true }).waitFor();
    await page.getByRole('navigation', { name: 'Primary Navigation' }).getByRole('button', { name: 'Calibration & Setup' }).click();
    await page.getByRole('navigation', { name: 'Vehicle setup' }).getByRole('button', { name: 'Firmware', exact: true }).click();
    const fw = page.locator('.firmware-flow');
    await fw.getByText('RadioLink detected. Only matching manufacturer firmware will be offered.', { exact: true }).waitFor();
    await fw.getByRole('heading', { name: 'RadioLink ' + model, exact: true }).waitFor();
    await fw.getByRole('checkbox', { name: /Direct USB,/ }).check();
    await fw.getByRole('button', { name: 'Identify controller' }).click();
    await fw.getByText('RadioLink firmware', {exact:true}).waitFor();
    const picker = fw.getByRole('combobox', { name: 'Printed model' });
    if (!ce) {
      assert.equal(await picker.inputValue(), '');
      await picker.selectOption(model);
    } else assert.equal(await picker.count(), 0);
    const release = fw.getByRole('combobox', { name: 'Vehicle firmware' });
    await release.selectOption('Copter');
    assert.equal(await release.locator('option').count(), 7);
    assert.equal(await fw.getByText(/mini-pix|flight stack|local package/i).count(), 0);
    const review = fw.getByRole('button', {name:'Download and review'});
    assert.ok(await review.isDisabled());
    await fw.getByRole('checkbox', {name:/I checked the/}).check();
    assert.ok(await review.isEnabled());
    assert.equal(fixture.erases, 0);
    if (process.env.GCS_TEST_RADIOLINK_DOWNLOADS === '1') {
      await review.click();
      const erase = fw.getByRole('button', {name:'Erase and install'});
      await erase.waitFor({timeout:55000});
      assert.ok(await erase.isDisabled());
      assert.ok((await fw.innerText()).includes(model + ' · Copter · 4.7.3'));
      assert.equal(fixture.erases, 0);
      await fw.getByRole('checkbox', {name:/I verified the target/}).check();
      await erase.click();
      await fw.getByText('Write checksum matched. Waiting for the same controller to report its firmware version…', { exact: true }).waitFor();
      assert.equal(fixture.erases, 1);
      assert.equal(fixture.boots, 1);
    } else await fw.getByRole('button', { name: 'Cancel' }).click();
    assert.deepEqual(errors, []);
  });
}
