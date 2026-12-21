import { createGcsEngine, type LinkConfig } from '../src/index.js';
import { createArduPilotSimulator } from './ardupilot/index.js';
import { createPx4Simulator } from './px4/index.js';

interface SitlCheckResult {
  target: string;
  status: 'PASSED' | 'SKIPPED_NOT_LISTENING' | 'FAILED';
  vehicleKey?: string;
  firmwareFamily?: string;
  firmwareVersion?: string | null;
  parameterCount?: number;
  telemetryFresh?: boolean;
  diagnosticsCount?: number;
  error?: string;
}

async function runCheckAgainstLink(label: string, linkConfig: LinkConfig, timeoutMs = 2000): Promise<SitlCheckResult> {
  const gcs = createGcsEngine({ dbPath: ':memory:', logLevel: 'silent' });
  await gcs.engine.start();

  try {
    await gcs.connections.addLink(linkConfig);
    try {
      await gcs.connections.connect(linkConfig.id);
    } catch (err) {
      return {
        target: label,
        status: 'SKIPPED_NOT_LISTENING',
        error: err instanceof Error ? err.message : String(err),
      };
    }

    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline && gcs.vehicles.listVehicles().length === 0) {
      await new Promise((r) => setTimeout(r, 25));
    }
    const v = gcs.vehicles.listVehicles()[0];
    if (!v) {
      return {
        target: label,
        status: 'SKIPPED_NOT_LISTENING',
        error: `No MAVLink heartbeat received within ${timeoutMs}ms`,
      };
    }

    const vKey = v.identity.vehicleKey;
    await gcs.vehicles.requestAutopilotVersion(vKey).catch(() => {});
    await new Promise((r) => setTimeout(r, 60));
    const external = label.startsWith('external-');
    if (external) await gcs.telemetry.requestRate(vKey, 30, 5, 'essential');
    const params = await gcs.parameters.syncParameters(vKey, { timeoutMs: external ? 25000 : 4000 });
    if (!params.complete || !params.receivedCount) throw Error('Incomplete parameter sync: '+params.receivedCount+'/'+params.totalExpected);
    let snap = gcs.telemetry.getSnapshot(vKey);
    const until = Date.now() + 5000;
    while (snap.flight.attitude.freshness !== 'current' && snap.flight.globalPosition.freshness !== 'current') {
      if (Date.now() >= until) throw Error('No fresh attitude or global position');
      await new Promise(r => setTimeout(r, 100));
      snap = gcs.telemetry.getSnapshot(vKey);
    }
    const diags = gcs.diagnostics.evaluateNow(vKey);
    const updatedV = gcs.vehicles.getVehicle(vKey);

    return {
      target: label,
      status: 'PASSED',
      vehicleKey: vKey,
      firmwareFamily: updatedV.identity.firmwareFamily,
      firmwareVersion: updatedV.identity.firmwareVersion?.formatted ?? null,
      parameterCount: params.receivedCount,
      telemetryFresh: snap.flight.attitude.freshness === 'current' || snap.flight.globalPosition.freshness === 'current',
      diagnosticsCount: diags.length,
    };
  } catch (err) {
    return {
      target: label,
      status: 'FAILED',
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    await gcs.engine.stop();
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const useBuiltin = args.includes('--builtin-sim') || args.length === 0;
  const results: SitlCheckResult[] = [];

  if (useBuiltin) {
    const simAp = createArduPilotSimulator({ sysId: 1 });
    const apPort = await simAp.startTcpServer(0);
    simAp.startTelemetryLoop(40);
    results.push(
      await runCheckAgainstLink('builtin-ardupilot-sitl-tcp', {
        id: 'sitl-ap',
        type: 'tcp',
        mode: 'client',
        host: '127.0.0.1',
        port: apPort,
      }),
    );
    await simAp.stop();

    const simPx = createPx4Simulator({ sysId: 1 });
    const pxPort = await simPx.startTcpServer(0);
    simPx.startTelemetryLoop(40);
    results.push(
      await runCheckAgainstLink('builtin-px4-sitl-tcp', {
        id: 'sitl-px4',
        type: 'tcp',
        mode: 'client',
        host: '127.0.0.1',
        port: pxPort,
      }),
    );
    await simPx.stop();
  }

  if (args.includes('--external')) {
    results.push(
      await runCheckAgainstLink(
        'external-ardupilot-sitl-tcp-5760',
        { id: 'ext-ap', type: 'tcp', mode: 'client', host: '127.0.0.1', port: 5760, timeoutMs: 800 },
        5000,
      ),
    );
    results.push(
      await runCheckAgainstLink(
        'external-px4-sitl-udp-14540',
        { id: 'ext-px4', type: 'udp', mode: 'server', localHost: '127.0.0.1', localPort: 14540, timeoutMs: 800 },
        5000,
      ),
    );
  }

  console.log(JSON.stringify({ timestamp: new Date().toISOString(), results }, null, 2));
  if (results.some((r) => r.status !== 'PASSED')) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
