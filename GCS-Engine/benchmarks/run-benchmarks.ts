import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createGcsEngine, DialectRegistry, MavlinkEncoder, MavlinkStreamParser } from '../src/index.js';
import { createArduPilotSimulator } from '../simulations/ardupilot/index.js';

async function benchmarkParserThroughput(): Promise<{ packets: number; elapsedMs: number; packetsPerSec: number }> {
  const dialects = new DialectRegistry();
  const encoder = new MavlinkEncoder(dialects);
  const parser = new MavlinkStreamParser(dialects);

  // Pre-build 256 valid frames across sequence numbers 0..255
  const frames: Uint8Array[] = [];
  for (let s = 0; s < 256; s++) {
    frames.push(
      encoder.encode(
        'ATTITUDE',
        { time_boot_ms: s * 10, roll: 0.1, pitch: -0.05, yaw: 1.5, rollspeed: 0.01, pitchspeed: 0, yawspeed: 0 },
        { sysId: 1, compId: 1, seq: s },
      ),
    );
  }

  const total = 100_000;
  const t0 = performance.now();
  let parsed = 0;
  for (let i = 0; i < total; i++) {
    const res = parser.feed('bench', frames[i & 255]!);
    parsed += res.packets.length;
  }
  const elapsedMs = performance.now() - t0;
  return {
    packets: parsed,
    elapsedMs: Number(elapsedMs.toFixed(2)),
    packetsPerSec: Math.round((parsed * 1000) / elapsedMs),
  };
}

async function benchmarkEndToEndVehicles(vehicleCount: number, durationMs: number) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gcs-bench-'));
  const gcs = createGcsEngine({
    dbPath: path.join(tmpDir, 'bench.sqlite'),
    recordingsDir: path.join(tmpDir, 'rec'),
    logLevel: 'silent',
  });
  await gcs.engine.start();

  const sims = [];
  let rxEvents = 0;
  const unsub = gcs.engine.on('TelemetryUpdated', () => {
    rxEvents++;
  });

  const startHeap = process.memoryUsage().heapUsed;
  const cpuStart = process.cpuUsage();
  const t0 = performance.now();

  try {
    for (let i = 1; i <= vehicleCount; i++) {
      const sim = createArduPilotSimulator({ sysId: i });
      const port = await sim.startTcpServer(0);
      await gcs.connections.addLink({
        id: `sim-${i}`,
        type: 'tcp',
        mode: 'client',
        host: '127.0.0.1',
        port,
      });
      await gcs.connections.connect(`sim-${i}`);
      sim.startTelemetryLoop(10); // 100 Hz tick -> ~400+ msgs/sec per vehicle
      sims.push(sim);
    }

    const rec = gcs.recording.startRecording({ fileName: 'bench.tlog' });
    await new Promise((r) => setTimeout(r, durationMs));
    const stoppedRec = gcs.recording.stopRecording(rec.recordingId);
    const elapsedMs = performance.now() - t0;
    const cpuDelta = process.cpuUsage(cpuStart);
    const endHeap = process.memoryUsage().heapUsed;

    const links = gcs.connections.listLinks();
    const totalRxPackets = links.reduce((s, l) => s + l.packetsReceived, 0);
    const totalRxBytes = links.reduce((s, l) => s + l.bytesReceived, 0);

    return {
      vehicleCount,
      durationMs: Number(elapsedMs.toFixed(2)),
      discoveredVehicles: gcs.vehicles.listVehicles().length,
      recordedPackets: stoppedRec.packetCount,
      recordedBytes: stoppedRec.byteCount,
      telemetryEvents: rxEvents,
      totalTransportChunks: totalRxPackets,
      totalRxBytes,
      cpuUserMs: Number((cpuDelta.user / 1000).toFixed(2)),
      cpuSystemMs: Number((cpuDelta.system / 1000).toFixed(2)),
      heapDeltaMB: Number(((endHeap - startHeap) / (1024 * 1024)).toFixed(2)),
      rssMB: Number((process.memoryUsage().rss / (1024 * 1024)).toFixed(2)),
    };
  } finally {
    unsub();
    for (const s of sims) await s.stop();
    await gcs.engine.stop();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function main(): Promise<void> {
  const parserBench = await benchmarkParserThroughput();
  const singleVehicle = await benchmarkEndToEndVehicles(1, 1000);
  const multiVehicle = await benchmarkEndToEndVehicles(4, 1000);

  const report = {
    timestamp: new Date().toISOString(),
    environment: {
      nodeVersion: process.version,
      platform: process.platform,
      arch: process.arch,
      cpus: os.cpus().length,
      cpuModel: os.cpus()[0]?.model ?? 'unknown',
    },
    parserThroughput: parserBench,
    singleVehicleTcp100Hz: singleVehicle,
    multiVehicle4Tcp100Hz: multiVehicle,
  };

  console.log(JSON.stringify(report, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
