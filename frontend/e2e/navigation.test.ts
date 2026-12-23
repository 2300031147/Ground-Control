import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { preview } from 'vite';
import { isolatedBackend } from '../../scripts/test-server.mjs';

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
  await page.getByTitle(/GCS-Engine Connected/).waitFor();
  for (const [width, height] of [[1536, 800], [1280, 720], [1024, 660]] as const) {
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
  await select('Calibration & Setup');
  await page.locator('.setup-body').waitFor();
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
  await select('Mission Control');
  await page.goto(origin + '/#parameters');
  await page.reload();
  await page.getByText('Connect a flight controller to read its parameters.').waitFor();
  assert.deepEqual(errors, []);
});
