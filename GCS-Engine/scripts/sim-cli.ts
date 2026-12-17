import { createGcsEngine } from '../src/index.js';
import { createArduPilotSimulator } from '../simulations/ardupilot/index.js';
import { createPx4Simulator } from '../simulations/px4/index.js';

async function main(): Promise<void> {
  const fw = process.argv.includes('--px4') ? 'px4' : 'ardupilot';
  const sim = fw === 'px4' ? createPx4Simulator({ sysId: 1 }) : createArduPilotSimulator({ sysId: 1 });
  const tcpPort = await sim.startTcpServer(0);

  const gcs = createGcsEngine({ dbPath: ':memory:', logLevel: 'silent' });
  await gcs.engine.start();

  try {
    await gcs.connections.addLink({
      id: 'sim-tcp',
      type: 'tcp',
      mode: 'client',
      host: '127.0.0.1',
      port: tcpPort,
    });
    await gcs.connections.connect('sim-tcp');
    sim.startTelemetryLoop(30);
    await new Promise((r) => setTimeout(r, 250));

    const vehicles = gcs.vehicles.listVehicles();
    const first = vehicles[0];
    if (!first) throw new Error('No simulated vehicle discovered');

    const params = await gcs.parameters.syncParameters(first.identity.vehicleKey);
    const diagnostics = gcs.diagnostics.evaluateNow(first.identity.vehicleKey);
    const snapshot = gcs.telemetry.getSnapshot(first.identity.vehicleKey);

    console.log(
      JSON.stringify(
        {
          firmware: fw,
          vehicle: first,
          parameterSync: { receivedCount: params.receivedCount, complete: params.complete },
          diagnostics,
          attitude: snapshot.flight.attitude,
          estimator: snapshot.estimator,
        },
        null,
        2,
      ),
    );
  } finally {
    await sim.stop();
    await gcs.engine.stop();
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
