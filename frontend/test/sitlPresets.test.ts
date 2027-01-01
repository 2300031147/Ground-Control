import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SITL_PRESETS, findSitlPreset, sitlLinkConfig } from '../src/planning/sitlPresets.ts';

test('presets cover both firmwares with unique ids and ports', () => {
  const ids = SITL_PRESETS.map((p) => p.id);
  assert.equal(new Set(ids).size, ids.length, 'preset ids must be unique');
  const ports = SITL_PRESETS.map((p) => p.link.port);
  assert.equal(new Set(ports).size, ports.length, 'preset ports must be unique');
  for (const p of SITL_PRESETS) {
    assert.ok(p.label && p.command && p.description, `${p.id} needs label, command, description`);
    assert.ok(['ardupilot', 'px4'].includes(p.firmware));
    assert.ok(p.link.port > 1024 && p.link.port < 65536);
  }
  assert.ok(SITL_PRESETS.some((p) => p.firmware === 'ardupilot'));
  assert.ok(SITL_PRESETS.some((p) => p.firmware === 'px4'));
});

test('ArduPilot presets use UDP server on 14550+, PX4 uses TCP client 4560', () => {
  for (const p of SITL_PRESETS.filter((p) => p.firmware === 'ardupilot')) {
    assert.equal(p.link.type, 'udp');
    assert.equal(p.link.mode, 'server');
    assert.ok(p.link.port >= 14550 && p.link.port <= 14557, `${p.id} port ${p.link.port}`);
  }
  for (const p of SITL_PRESETS.filter((p) => p.firmware === 'px4')) {
    assert.equal(p.link.type, 'tcp');
    assert.equal(p.link.mode, 'client');
    assert.equal(p.link.port, 4560);
  }
});

test('findSitlPreset resolves known ids and rejects junk', () => {
  assert.equal(findSitlPreset('sitl-ardupilot-copter')?.label, 'ArduPilot Copter SITL');
  assert.equal(findSitlPreset('sitl-px4')?.firmware, 'px4');
  assert.equal(findSitlPreset('nope'), undefined);
  assert.equal(findSitlPreset(''), undefined);
});

test('sitlLinkConfig emits the exact link shapes the drawer sends', () => {
  const udp = sitlLinkConfig(findSitlPreset('sitl-ardupilot-copter')!);
  assert.deepEqual(udp, {
    id: 'sitl-ardu',
    type: 'udp',
    mode: 'server',
    localPort: 14550,
    autoConnect: true,
  });
  const tcp = sitlLinkConfig(findSitlPreset('sitl-px4')!);
  assert.deepEqual(tcp, {
    id: 'sitl-px4',
    type: 'tcp',
    mode: 'client',
    host: '127.0.0.1',
    port: 4560,
    autoConnect: true,
  });
});
