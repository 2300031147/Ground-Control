import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';
import { preview } from 'vite';
import { isolatedBackend } from '../../scripts/test-server.mjs';
import { DialectRegistry, MavlinkEncoder } from '../../GCS-Engine/dist/protocol/index.js';

async function environment(t) {
  if (process.env.GCS_TEST_COMPOSE === '1') {
    assert.ok(process.env.GCS_API_TOKEN);
    return { origin: 'http://127.0.0.1:5173', api: 'http://127.0.0.1:48080', token: process.env.GCS_API_TOKEN };
  }
  process.env.GCS_CONTAINER = 'docker';
  const { server, token } = await isolatedBackend(t);
  const { host, port } = await server.start();
  const api = 'http://' + host + ':' + port;
  const ui = await preview({ configFile: false, preview: { host: '127.0.0.1', port: 0,
    proxy: { '/api': api, '/ws': { target: api, ws: true } } } });
  t.after(() => ui.close());
  const origin = 'http://127.0.0.1:' + ui.httpServer.address().port;
  return { origin, api, token };
}

test('Docker page forwards a selected browser port through the real API and MAVLink parser', { timeout: 45000 }, async t => {
  const { origin, api, token } = await environment(t);
  const headers = { Authorization: 'Bearer ' + token, Origin: origin };
  const links = async () => (await (await fetch(api + '/api/links', { headers })).json()).links;
  const grant = (auth) => fetch(api + '/api/usb/browser', { method: 'POST', headers: auth, body: '{}' });
  assert.equal((await grant({ Origin: origin })).status, 401);
  assert.equal((await grant({ ...headers, Origin: 'https://unrelated.example' })).ok, false);
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(6500);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  await page.addInitScript(({ token }) => {
    if (token) {
      localStorage.setItem('gcs_base_url', '');
      localStorage.setItem('gcs_api_token', token);
    }
    window.writes = [];
    window.closes = 0;
    window.opens = 0;
    Object.defineProperty(navigator, 'serial', { value: {
      requestPort: async () => {
        if (!navigator.userActivation.isActive) throw Error('Missing gesture');
        if (!window.choosers++) throw new DOMException('Cancelled', 'NotFoundError');
        return {
          open: async options => { window.opens++; window.speed = options.baudRate; },
          close: async () => { window.closes++; },
          readable: new ReadableStream({ start(control) { window.serialInput = control; } }),
          writable: new WritableStream({ write(bytes) { window.writes.push([...bytes]); } }),
        };
      },
    } });
    window.choosers = 0;
  }, { token: process.env.GCS_TEST_COMPOSE === '1' ? undefined : token });
  await page.goto(origin);
  const panel = page.getByRole('complementary', { name: 'Flight controllers' });
  const scan = panel.getByRole('button', { name: 'Scan for FC' });
  await panel.getByText(/Choose the FC/).waitFor();
  await scan.click();
  await scan.waitFor();
  assert.equal(await page.evaluate(() => window.opens), 0);
  assert.equal((await links()).length, 0);
  await scan.click();
  await panel.getByText(/Waiting for a MAVLink heartbeat/).waitFor();
  assert.equal(await page.evaluate(() => window.speed), 115200);
  assert.equal((await grant(headers)).ok, false);
  const before = (await links())[0].linkId;
  assert.match(before, /^usb-browser-/);
  const encoder = new MavlinkEncoder(new DialectRegistry());
  async function feed(type) {
    const packet = encoder.encode('HEARTBEAT',
      { type, autopilot: 3, base_mode: 81, custom_mode: 0, system_status: 3, mavlink_version: 3 },
      { version: 2, sysId: 1, compId: 1, seq: type });
    await page.evaluate(bytes => window.serialInput.enqueue(Uint8Array.from(bytes)), [...packet]);
  }
  await feed(6);
  await page.waitForTimeout(1100);
  assert.equal(await page.evaluate(() => window.writes.length), 0);
  await feed(2);
  await panel.getByText(/Controller connected · Browser USB/).waitFor();
  await page.waitForFunction(() => window.writes.some(bytes => [253,254].includes(bytes[0])));
  await panel.getByText(/USB · Sys 1:1/).waitFor();
  const blocked = await fetch(api + '/api/recovery/begin', { method: 'POST', headers, body: '{}' });
  assert.match(await blocked.text(), /Disconnect browser USB/);
  await page.evaluate(() => window.serialInput.close());
  await panel.getByText('USB disconnected.').waitFor();
  await waitForEmpty();
  await scan.click();
  await panel.getByText(/Waiting for a MAVLink heartbeat/).waitFor();
  assert.notEqual((await links())[0].linkId, before);
  await panel.getByRole('button', { name: 'Disconnect browser USB' }).click();
  await scan.waitFor();
  await waitForEmpty();
  assert.equal(await page.evaluate(() => window.closes), 2);
  assert.deepEqual(errors, []);
  async function waitForEmpty() {
    for (let i = 0; i < 25 && (await links()).length; i++) await new Promise(r => setTimeout(r, 50));
    assert.deepEqual(await links(), []);
  }
});
