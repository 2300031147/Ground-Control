#!/usr/bin/env node
/**
 * Controlled Hardware Bench Verification Harness (Read-Only).
 * Never auto-connects to unknown devices, never arms, and never activates motors.
 *
 * Usage:
 *   npm run bench:check -- --confirm-bench --link serial:/dev/ttyACM0:115200
 *   npm run bench:check -- --confirm-bench --link udp:0.0.0.0:14550
 */
import { createGcsEngine, type LinkConfig } from '../src/index.js';

function getArg(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx === -1 || idx + 1 >= args.length) return undefined;
  return args[idx + 1];
}

function parseLinkSpec(spec: string): LinkConfig {
  const parts = spec.split(':');
  if (parts[0] === 'serial' && parts.length >= 3) {
    return {
      id: 'bench-serial',
      type: 'serial',
      path: parts[1]!,
      baudRate: Number(parts[2]),
    };
  }
  if (parts[0] === 'tcp' && parts.length >= 3) {
    return {
      id: 'bench-tcp',
      type: 'tcp',
      mode: 'client',
      host: parts[1]!,
      port: Number(parts[2]),
    };
  }
  if (parts[0] === 'udp' && parts.length >= 3) {
    return {
      id: 'bench-udp',
      type: 'udp',
      mode: 'server',
      localHost: parts[1]!,
      localPort: Number(parts[2]),
    };
  }
  throw new Error(`Invalid --link spec '${spec}'. Expected serial:<path>:<baud> | tcp:<host>:<port> | udp:<host>:<port>`);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (!args.includes('--confirm-bench')) {
    console.error('Refusing to open physical hardware without explicit --confirm-bench flag (Section 32).');
    process.exitCode = 2;
    return;
  }

  const linkSpec = getArg(args, '--link');
  if (!linkSpec) {
    console.error('Missing --link <serial:path:baud|tcp:host:port|udp:host:port>');
    process.exitCode = 2;
    return;
  }

  const linkCfg = parseLinkSpec(linkSpec);
  const gcs = createGcsEngine({
    dbPath: ':memory:',
    logLevel: 'silent',
    security: {
      allowFlightControlCommands: false,
      requireExplicitTrustForStateChanges: true,
    },
  });
  await gcs.engine.start();

  try {
    await gcs.connections.addLink(linkCfg);
    await gcs.connections.connect(linkCfg.id);

    const deadline = Date.now() + 4000;
    while (Date.now() < deadline && gcs.vehicles.listVehicles().length === 0) {
      await new Promise((r) => setTimeout(r, 50));
    }

    const vehicles = gcs.vehicles.listVehicles();
    if (vehicles.length === 0) {
      console.log(JSON.stringify({ status: 'NO_HEARTBEAT', link: gcs.connections.getLinkStats(linkCfg.id) }, null, 2));
      process.exitCode = 1;
      return;
    }

    const vKey = vehicles[0]!.identity.vehicleKey;
    await gcs.vehicles.requestAutopilotVersion(vKey).catch(() => {});
    await new Promise((r) => setTimeout(r, 200));
    const params = await gcs.parameters.syncParameters(vKey, { timeoutMs: 120000 });
    if (!params.complete) process.exitCode = 1;
    const snapshot = gcs.telemetry.getSnapshot(vKey);
    const diagnostics = gcs.diagnostics.evaluateNow(vKey);

    console.log(
      JSON.stringify(
        {
          status: params.complete ? 'BENCH_PARAMETER_SYNC_COMPLETE' : 'INCOMPLETE_PARAMETER_SYNC',
          link: gcs.connections.getLinkStats(linkCfg.id),
          vehicle: gcs.vehicles.getVehicle(vKey),
          parameterSync: {
            receivedCount: params.receivedCount,
            totalExpected: params.totalExpected,
            complete: params.complete,
          },
          telemetrySnapshot: snapshot,
          diagnostics,
        },
        null,
        2,
      ),
    );
  } finally {
    await gcs.engine.stop();
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
