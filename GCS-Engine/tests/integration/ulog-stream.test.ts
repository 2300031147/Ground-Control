import { describe, expect, it } from 'vitest';
import { createGcsEngine } from '../../src/index.js';
import { reassembleUlogChunks } from '../../src/microservices/logs/ulog-stream.js';
import { createPx4Simulator } from '../../simulations/px4/index.js';
import { createArduPilotSimulator } from '../../simulations/ardupilot/index.js';

const key = 'bench:1:1';
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function run(
  sim: ReturnType<typeof createPx4Simulator>,
  test: (gcs: ReturnType<typeof createGcsEngine>) => Promise<void>,
) {
  const port = await sim.startTcpServer(0);
  const gcs = createGcsEngine({ logLevel: 'silent' });
  try {
    await gcs.engine.start();
    await gcs.connections.addLink({ id: 'bench', mode: 'client', type: 'tcp', host: '127.0.0.1', port });
    await gcs.connections.connect('bench');
    sim.emitHeartbeat();
    await pause(60);
    expect((await gcs.parameters.syncParameters(key)).complete).toBe(true);
    await test(gcs);
  } finally {
    await gcs.engine.stop();
    await sim.stop();
  }
}

const chunk = (seq: number, bytes: number[], acked = false) => ({
  msgName: acked ? 'LOGGING_DATA_ACKED' : 'LOGGING_DATA',
  fields: {
    sequence: seq,
    target_system: 1,
    target_component: 1,
    length: bytes.length,
    first_message_offset: 0,
    data: [...bytes, ...new Array(249 - bytes.length).fill(0)],
  },
});

describe('live ULog streaming (task 098)', () => {
  it('reassembles sequenced chunks, ACKs LOGGING_DATA_ACKED, and reports gaps as partial', async () => {
    const sim = createPx4Simulator({ sysId: 1 });
    await run(sim, async (gcs) => {
      const started = gcs.vehicles.startUlogStream(key);
      expect(started.active).toBe(true);
      expect(started.supported).toBe(true);

      const send = (seq: number, bytes: number[], acked = false) => {
        const c = chunk(seq, bytes, acked);
        sim.sendMessage(c.msgName, c.fields);
      };
      send(0, [0x55, 0x4c, 0x6f, 0x67]); // 'ULog'
      send(1, [1, 2, 3], true);
      send(1, [1, 2, 3], true); // duplicate
      send(3, [9, 9]); // seq 2 lost
      await pause(120);

      const status = gcs.vehicles.getUlogStream(key);
      expect(status.receivedChunks).toBe(3);
      expect(status.duplicateChunks).toBeGreaterThanOrEqual(1);
      expect(status.missingSeqs).toEqual([2]);
      expect(status.missingCount).toBe(1);
      expect(status.bufferedBytes).toBe(9);
      expect(status.partial).toBe(true);
      expect(status.ackedSeq).toBe(1);

      const acks = sim.receivedInputs.filter((m) => m.name === 'LOGGING_ACK');
      expect(acks.length).toBeGreaterThanOrEqual(1);
      expect(acks.some((m) => Number(m.fields.sequence) === 1)).toBe(true);

      const stopped = gcs.vehicles.stopUlogStream(key);
      expect(stopped.active).toBe(false);
      expect(stopped.terminationReason).toBe('operator-stop');

      const download = gcs.vehicles.downloadUlogStream(key);
      expect(download.partial).toBe(true);
      expect(download.missingSeqs).toEqual([2]);
      const bytes = Buffer.from(download.base64, 'base64');
      expect(bytes.subarray(0, 4).toString('ascii')).toBe('ULog');
      expect([...bytes]).toEqual([0x55, 0x4c, 0x6f, 0x67, 1, 2, 3, 9, 9]);
    });
  });

  it('rejects stream sessions for non-PX4 vehicles', async () => {
    const sim = createArduPilotSimulator({ sysId: 1 });
    await run(sim, async (gcs) => {
      expect(() => gcs.vehicles.startUlogStream(key)).toThrow(/PX4/);
    });
  });

  it('preserves all bytes on contiguous packets regardless of first_message_offset, and skips only on loss recovery', async () => {
    const sim = createPx4Simulator({ sysId: 1 });
    await run(sim, async (gcs) => {
      gcs.vehicles.startUlogStream(key);
      const send = (seq: number, bytes: number[], firstMessageOffset: number) => {
        sim.sendMessage('LOGGING_DATA', {
          sequence: seq,
          target_system: 1,
          target_component: 1,
          length: bytes.length,
          first_message_offset: firstMessageOffset,
          data: [...bytes, ...new Array(249 - bytes.length).fill(0)],
        });
      };
      // Contiguous packets with non-zero offset and UINT8_MAX (255 = no start in packet):
      // all bytes must be preserved without discarding anything.
      send(0, [0x55, 0x4c, 0x6f, 0x67], 0);
      send(1, [10, 11, 12, 13], 2);
      send(2, [20, 21, 22], 255);
      // Now simulate packet loss: seq 3 is lost, seq 4 has 2 orphaned tail bytes before offset=2.
      send(4, [0xaa, 0xbb, 30, 31], 2);
      await pause(120);

      const download = gcs.vehicles.downloadUlogStream(key);
      expect(download.partial).toBe(true);
      expect(download.missingSeqs).toEqual([3]);
      const bytes = Buffer.from(download.base64, 'base64');
      expect([...bytes]).toEqual([0x55, 0x4c, 0x6f, 0x67, 10, 11, 12, 13, 20, 21, 22, 30, 31]);
      expect(download.bytes).toBe(bytes.length);
    });
  });

  it('reassembleUlogChunks skips orphaned UINT8_MAX packets across a gap until a valid start offset', () => {
    const chunks = new Map([
      [0, { data: Buffer.from([1, 2, 3]), firstMessageOffset: 0 }],
      // seq 1 lost
      [2, { data: Buffer.from([0xee, 0xff]), firstMessageOffset: 255 }], // no message start
      [3, { data: Buffer.from([0xaa, 7, 8]), firstMessageOffset: 1 }], // message starts at index 1
      [4, { data: Buffer.from([9, 10]), firstMessageOffset: 255 }], // contiguous again: keep all bytes
    ]);
    expect([...reassembleUlogChunks(chunks)]).toEqual([1, 2, 3, 7, 8, 9, 10]);

    // When a gap is filled out-of-order, nothing is discarded.
    const filled = new Map([
      [0, { data: Buffer.from([1, 2]), firstMessageOffset: 0 }],
      [2, { data: Buffer.from([5, 6]), firstMessageOffset: 255 }],
      [1, { data: Buffer.from([3, 4]), firstMessageOffset: 1 }],
    ]);
    expect([...reassembleUlogChunks(filled)]).toEqual([1, 2, 3, 4, 5, 6]);
  });
});
