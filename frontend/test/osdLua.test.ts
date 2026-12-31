import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseOsdLayout, clampOsdPosition, validateOsdLayout, serializeOsdLayout } from '../src/planning/osdEditor.ts';
import {
  OSD_DEFAULT_GRID,
  annotateScreenModel,
  buildOsdScreenModels,
  computeOsdParamChanges,
  detectOsdCollisions,
  detectOsdOutOfBounds,
  moveOsdItem,
  nudgeOsdItem,
  setOsdItemVisible,
} from '../src/planning/osdLayout.ts';
import {
  analyzeLuaScript,
  validateScriptPath,
  planScriptOperation,
  evaluateScriptStorage,
  evaluateScriptEntry,
} from '../src/planning/luaScripts.ts';

test('OSD parse groups screens/elements and preserves unknown params', () => {
  const params = { OSD1_ALTITUDE_EN: 1, OSD1_BAT_VOLT_EN: 0, OSD2_ALTITUDE_EN: 1, OSD1_WEIRD_NEW_EN: 1, OTHER_PARAM: 7, OSD1_FUTURE_XYZ: 42 };
  const { screens, preservedParams } = parseOsdLayout(params);
  assert.equal(screens.length, 2);
  assert.equal(screens[0]?.elements.find((e) => e.element === 'ALTITUDE')?.visible, true);
  assert.equal(screens[0]?.elements.find((e) => e.element === 'BAT_VOLT')?.visible, false);
  assert.equal(preservedParams['OTHER_PARAM'], 7);
  assert.equal(preservedParams['OSD1_FUTURE_XYZ'], 42);
});

test('OSD clamp and out-of-grid validation; serialize only changes modelled fields', () => {
  assert.deepEqual(clampOsdPosition(99, -3, { width: 30, height: 18 }), { x: 29, y: 0, clamped: true });
  const { screens } = parseOsdLayout({ OSD1_ALTITUDE_EN: 1, OSD1_ALTITUDE_POS: 35002 }, { positionParams: { 'OSD1_ALTITUDE_POS': 'x_plus_y1000' } });
  const el = screens[0]!.elements[0]!;
  assert.equal(el.x, 35002); assert.equal(el.y, 35); // caller packing: trunc(v/1000)=y
  const issues = validateOsdLayout(screens, { width: 30, height: 18 });
  assert.ok(issues.length > 0);
  const ser = serializeOsdLayout([{ index: 1, elements: [{ ...el, x: 2, y: 3, visible: false }] }], { OSD1_ALTITUDE_EN: 1, OSD1_ALTITUDE_POS: 35002, KEEP_ME: 9 });
  assert.equal(ser.changes['OSD1_ALTITUDE_EN'], 0);
  assert.equal(ser.preservedParams['KEEP_ME'], 9);
  assert.equal(ser.changes['KEEP_ME'], undefined);
});

test('lua paths: allowed roots, traversal and backslash rejected', () => {
  assert.equal(validateScriptPath('APM/scripts/main.lua').valid, true);
  assert.equal(validateScriptPath('APM/scripts/../secrets.lua').valid, false);
  assert.equal(validateScriptPath('APM\\scripts\\main.lua').valid, false);
  assert.equal(validateScriptPath('/etc/passwd').valid, false);
  assert.equal(validateScriptPath('').valid, false);
  assert.equal(validateScriptPath('other/main.lua').valid, false);
  assert.equal(validateScriptPath('custom/main.lua', { allowedRoots: ['custom'] }).valid, true);
});

test('lua operations: destructive ops require confirmation; entry/storage evaluation', () => {
  const del = planScriptOperation({ operation: 'delete', path: 'APM/scripts/a.lua', existingPaths: ['APM/scripts/a.lua'] });
  assert.equal(del.requiresConfirmation, true);
  assert.equal(del.allowed, false);
  const delOk = planScriptOperation({ operation: 'delete', path: 'APM/scripts/a.lua', existingPaths: ['APM/scripts/a.lua'], confirmed: true });
  assert.equal(delOk.allowed, true);
  const up = planScriptOperation({ operation: 'upload-new', path: 'APM/scripts/b.lua', existingPaths: [] });
  assert.equal(up.allowed, true);
  assert.equal(up.requiresConfirmation, false);
  assert.equal(evaluateScriptEntry({ path: 'APM/scripts/a.lua', sizeBytes: 10 }).valid, true);
  assert.equal(evaluateScriptStorage({ entries: [{ path: 'APM/scripts/a.lua', sizeBytes: 10 }] }).status, 'unknown');
  assert.equal(evaluateScriptStorage({ entries: [{ path: 'APM/scripts/a.lua', sizeBytes: 10 }], capacityBytes: 5 }).status, 'over-capacity');
  assert.equal(evaluateScriptStorage({ entries: [{ path: 'APM/scripts/a.lua', sizeBytes: 10 }], capacityBytes: 100 }).status, 'ok');
});

test('osdLayout: never invents packing; keeps unpositioned elements explicit', () => {
  const res = buildOsdScreenModels({
    OSD1_ALTITUDE_EN: 1,
    OSD1_ALTITUDE_POS: 35002,
    OSD1_BAT_VOLT_EN: 0,
    OTHER_PARAM: 7,
  });
  assert.equal(res.screens.length, 1);
  const screen = res.screens[0]!;
  assert.equal(screen.positioned.length, 0);
  assert.equal(screen.unpositioned.length, 2);
  const alt = screen.unpositioned.find((i) => i.element === 'ALTITUDE')!;
  assert.equal(alt.x, null);
  assert.equal(alt.y, null);
  assert.match(alt.unpositionedReason ?? '', /no verified firmware coordinate decoding/i);
  const bat = screen.unpositioned.find((i) => i.element === 'BAT_VOLT')!;
  assert.match(bat.unpositionedReason ?? '', /No position parameter reported/i);
  assert.equal(res.preservedParams['OTHER_PARAM'], 7);
});

test('osdLayout: caller codec enables grid positioning, collisions, bounds, move/nudge, and honest serialization', () => {
  const codec = {
    decode: (raw: number) => ({ x: raw % 1000, y: Math.trunc(raw / 1000) }),
    encode: (x: number, y: number) => y * 1000 + x,
  };
  const params = {
    OSD1_ALTITUDE_EN: 1,
    OSD1_ALTITUDE_POS: 2005, // (5, 2)
    OSD1_BAT_VOLT_EN: 1,
    OSD1_BAT_VOLT_POS: 2005, // collides at (5, 2)
    OSD1_SPEED_EN: 1,
    OSD1_SPEED_POS: 20040, // (40, 20) out of 30x18 bounds
    KEEP_ME: 123,
  };
  const built = buildOsdScreenModels(params, {
    grid: OSD_DEFAULT_GRID,
    codecs: {
      OSD1_ALTITUDE_POS: codec,
      OSD1_BAT_VOLT_POS: codec,
      OSD1_SPEED_POS: codec,
    },
  });
  const screen = built.screens[0]!;
  assert.equal(screen.positioned.length, 3);
  assert.equal(screen.collisions.length, 1);
  assert.deepEqual(screen.collisions[0], {
    screen: 1,
    x: 5,
    y: 2,
    elements: ['ALTITUDE', 'BAT_VOLT'],
    visibleCount: 2,
  });
  assert.equal(screen.outOfBounds.length, 1);
  assert.equal(screen.outOfBounds[0]?.element, 'SPEED');

  // Nudge ALTITUDE right by 1 -> resolves collision.
  const nudged = nudgeOsdItem(screen.items, 'ALTITUDE', 1, 0, OSD_DEFAULT_GRID);
  assert.equal(nudged.moved, true);
  assert.equal(nudged.clamped, false);
  assert.deepEqual(detectOsdCollisions(nudged.items, 1), []);
  // Original array untouched (immutable).
  assert.equal(screen.items.find((i) => i.element === 'ALTITUDE')?.x, 5);

  // Move SPEED with clamp -> back inside grid.
  const moved = moveOsdItem(nudged.items, 'SPEED', 40, 20, { grid: OSD_DEFAULT_GRID, clamp: true });
  assert.equal(moved.clamped, true);
  assert.deepEqual(detectOsdOutOfBounds(moved.items, OSD_DEFAULT_GRID), []);

  // Toggle visibility & serialize with codec.
  const toggled = setOsdItemVisible(moved.items, 'BAT_VOLT', false);
  const nextScreen = annotateScreenModel(1, toggled, OSD_DEFAULT_GRID);
  const ser = computeOsdParamChanges([nextScreen], params, {
    codecs: { OSD1_ALTITUDE_POS: codec, OSD1_BAT_VOLT_POS: codec, OSD1_SPEED_POS: codec },
    rawOverrides: { OSD1_BAT_VOLT_POS: 3001 },
  });
  assert.equal(ser.changes['OSD1_ALTITUDE_POS'], 2006);
  assert.equal(ser.changes['OSD1_SPEED_POS'], 17029);
  assert.equal(ser.changes['OSD1_BAT_VOLT_EN'], 0);
  assert.equal(ser.changes['OSD1_BAT_VOLT_POS'], 3001);
  assert.equal(ser.preservedParams['KEEP_ME'], 123);
  assert.deepEqual(ser.skippedPositionWrites, []);

  // Without an encode codec, position write is explicitly skipped instead of inventing packing.
  const serNoCodec = computeOsdParamChanges([nextScreen], params, {
    initialPositions: { '1:ALTITUDE': { x: 5, y: 2 }, '1:BAT_VOLT': { x: 5, y: 2 }, '1:SPEED': { x: 40, y: 20 } },
  });
  assert.ok(serNoCodec.skippedPositionWrites.includes('OSD1_ALTITUDE_POS'));
  assert.ok(serNoCodec.skippedPositionWrites.includes('OSD1_SPEED_POS'));
  assert.equal(serNoCodec.changes['OSD1_ALTITUDE_POS'], undefined);
  assert.equal(serNoCodec.changes['OSD1_BAT_VOLT_EN'], 0);
});

test('analyzeLuaScript: clean scheduled script passes with heap estimate', () => {
  const src = [
    '-- battery watcher',
    'local function update()',
    '  -- while true do end (comment must not trigger)',
    '  local msg = "os.execute(\'nope\')"',
    '  gcs:send_text(6, msg)',
    '  return update, 1000',
    'end',
    'return update, 1000',
  ].join('\n');
  const res = analyzeLuaScript(src, { scrHeapSizeBytes: 65536, fileName: 'batt.lua' });
  assert.equal(res.ok, true);
  assert.equal(res.lineCount, 8);
  assert.equal(res.byteSize, new TextEncoder().encode(src).length);
  assert.equal(res.hasSchedulerReturn, true);
  assert.equal(res.hasInfiniteLoopWithoutYield, false);
  assert.equal(res.heapEstimate.status, 'ok');
  assert.equal(res.diagnostics.length, 0);
});

test('analyzeLuaScript: detects infinite loops, missing return, risky APIs, and heap pressure', () => {
  const infinite = [
    'local x = 0',
    'while true do',
    '  x = x + 1',
    'end',
  ].join('\n');
  const infRes = analyzeLuaScript(infinite, { scrHeapSizeBytes: 1024 });
  assert.equal(infRes.ok, false);
  assert.equal(infRes.hasInfiniteLoopWithoutYield, true);
  assert.ok(infRes.diagnostics.some((d) => d.code === 'infinite-loop-no-yield' && d.severity === 'error' && d.line === 2));
  assert.ok(infRes.diagnostics.some((d) => d.code === 'missing-scheduler-return' && d.severity === 'warning'));
  assert.equal(infRes.heapEstimate.status, 'exceeds');
  assert.ok(infRes.diagnostics.some((d) => d.code === 'heap-exceeded' && d.severity === 'error'));

  const risky = [
    'local a = math.atan2(1, 2)',
    'local fn = loadstring("return 1")',
    'os.execute("ls")',
    'collectgarbage("collect")',
    'return fn',
  ].join('\n');
  const riskyRes = analyzeLuaScript(risky);
  assert.equal(riskyRes.ok, false);
  assert.ok(riskyRes.diagnostics.some((d) => d.code === 'deprecated-lua51-api' && d.line === 1));
  assert.ok(riskyRes.diagnostics.some((d) => d.code === 'deprecated-loadstring' && d.line === 2));
  assert.ok(riskyRes.diagnostics.some((d) => d.code === 'unsafe-os-execute' && d.line === 3));
  assert.ok(riskyRes.diagnostics.some((d) => d.code === 'manual-gc-spike' && d.line === 4));
  assert.ok(riskyRes.diagnostics.some((d) => d.code === 'return-without-interval'));
  assert.equal(riskyRes.heapEstimate.status, 'unknown');

  // Loop with yield/return inside is permitted.
  const yieldedLoop = 'while true do\n  return update, 500\nend\nreturn update, 500';
  const yRes = analyzeLuaScript(yieldedLoop, { scrHeapSizeBytes: 5000 });
  assert.equal(yRes.hasInfiniteLoopWithoutYield, false);
  assert.equal(yRes.heapEstimate.status, 'tight');
  assert.ok(yRes.diagnostics.some((d) => d.code === 'heap-headroom-low'));
});
