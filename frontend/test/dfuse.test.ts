import test from 'node:test';
import assert from 'node:assert/strict';
import { applicationPlan, DfuTransport, digest } from '../src/planning/dfuse.ts';
import type { DfuSeReport, DfuSeTarget } from '../src/planning/firmwareContracts.ts';
const address = 0x08020000,
  descriptor = '@Internal Flash /0x08000000/04*016Kg,01*064Kg,02*002Kg';
const report: DfuSeReport = {
  format: 'DfuSe',
  sha256: '0'.repeat(64),
  dfuVersion: '011a',
  vendorId: '0483',
  productId: 'df11',
  crcChecked: true,
  digestChecked: true,
  targets: [{ address, alternate: 0, size: 4096 }],
};
function fixture() {
  const memory = new Uint8Array(4096).fill(99),
    erased: number[] = [], starts: number[] = [];
  let offset = 0,
    state = 2;
  const device = {
    async controlTransferOut({ request, value }: { request: number; value: number }, data: Uint8Array) {
      if (request === 6) state = 2;
      else if (!data.length) {
        assert.equal(request, 1);
        assert.equal(value, 0);
        assert.equal(state, 5);
        state = 6;
      }
      else {
        assert.equal(request, 1);
        if (value === 0) {
          assert.equal(data.length, 5);
          offset = new DataView(data.buffer).getUint32(1, true) - address;
          if (data[0] === 0x41) {
            erased.push(offset);
            memory.fill(255, offset, offset + 2048);
          } else assert.equal(data[0], 0x21);
        } else {
          assert.equal(value, 2);
          assert.ok(memory.slice(offset, offset + 1024).every((x) => x === 255));
          memory.set(data, offset);
        }
        state = 5;
      }
      return { status: 'ok', bytesWritten: data.length };
    },
    async controlTransferIn({ request, value }: { request: number; value: number }, size: number) {
      let bytes;
      if (request === 3) {
        if (state === 6) {
          starts.push(address + offset);
          state = 7;
        }
        bytes = Uint8Array.of(0, 0, 0, 0, state, 0);
        if (state === 7) state = 2;
      }
      else {
        assert.equal(request, 2);
        assert.equal(value, 2);
        bytes = memory.slice(offset, offset + size);
        state = 9;
      }
      return { data: new DataView(bytes.buffer), status: 'ok' };
    },
  };
  return { transport: new DfuTransport(device, 0), memory, erased, starts };
}
test('rejects bootloader, partial sector, wrong device, unsupported flash or missing checksum', () => {
  const target = report.targets[0];
  for (const change of [{ address: 0x8000000 }, { size: 1024 }, { alternate: 1 }, { size: 8192 }] as Partial<DfuSeTarget>[])
    assert.throws(() => applicationPlan(descriptor, Object.assign({}, report, { targets: [Object.assign({}, target, change)] })));
  for (const change of [{ vendorId: 'ffff' }, { digestChecked: false }, { targets: [] }, { format: 'DFU' }] as Partial<DfuSeReport>[])
    assert.throws(() => applicationPlan(descriptor, Object.assign({}, report, change)));
  assert.throws(() => applicationPlan('@Option Bytes /0x08000000/01*256Kg', report));
});
test('requires unchanged backup and final approval, rewrites only complete sectors and verifies the readback', async () => {
  const { transport, memory, erased, starts } = fixture(),
    plan = applicationPlan(descriptor, report);
  const file = new Uint8Array(4096 + 309).fill(23);
  const header = new DataView(file.buffer);
  header.setUint8(17, 0);
  header.setUint32(281, 1, true);
  header.setUint32(285, address, true);
  header.setUint32(289, 4096, true);
  header.setUint32(293, 0x20001000, true);
  header.setUint32(297, address + 513, true);
  const r = { ...report, sha256: await digest(file) };
  const backup = await transport.backup(plan);
  const other = file.slice();
  other[285]!++;
  await assert.rejects(
    transport.program(descriptor, { ...report, sha256: await digest(other) }, other, backup, () => true),
    /target/,
  );
  await assert.rejects(
    transport.program(descriptor, r, file, backup, () => false),
    /Cancelled/,
  );
  await assert.rejects(
    transport.program(descriptor, r, file, new Uint8Array(4096), () => true),
    /backup/,
  );
  assert.deepEqual(erased, []);
  assert.deepEqual(starts, []);
  const restart = await transport.program(descriptor, r, file, backup, () => true);
  assert.deepEqual(erased, [0, 2048]);
  assert.deepEqual(memory, file.slice(293, -16));
  assert.equal(restart.bootAcknowledged, true);
  assert.equal(restart.outcome, 'acknowledged');
  assert.deepEqual(starts, [address]);
  await assert.rejects(
    transport.program(
      descriptor,
      r,
      file,
      memory.slice(),
      () => true,
      (p) => {
        if (p === 100) memory[3]!++;
      },
    ),
    /mismatch/,
  );
  assert.deepEqual(starts, [address]);
});
