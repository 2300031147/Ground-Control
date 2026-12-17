#!/usr/bin/env node
import { createGcsEngine } from '../api/index.js';
import type { LinkConfig } from '../models/index.js';

function printHelp(): void {
  console.log(`GCS-Engine Developer CLI (backend test tool; read-only by default)

Usage:
  gcs-cli list-serial
  gcs-cli connect --type <udp|tcp|serial> [options] [--duration-ms 1200]
  gcs-cli param-set --type <udp|tcp> ... --param <NAME> --value <NUM> --authorize --actor <NAME>
  gcs-cli recordings --db <path>
  gcs-cli playback --db <path> --id <recordingId> [--export-csv <file> | --export-json <file>]

Options:
  --host <host>           Host for TCP/UDP (default 127.0.0.1)
  --port <port>           Port for TCP/UDP
  --local-port <port>     Local UDP port (default 14550)
  --path <dev>            Serial device path
  --baud <rate>           Serial baud rate (default 115200)
  --db <path>             SQLite DB path (default :memory:)
  --duration-ms <ms>      Observation duration (default 1200)
  --authorize             Explicit authorization flag for state-changing actions
  --actor <name>          Operator/actor identifier for audit log
`);
}

function getArg(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx === -1 || idx + 1 >= args.length) return undefined;
  return args[idx + 1];
}

export async function runCli(argv: string[]): Promise<number> {
  const cmd = argv[0];
  if (!cmd || cmd === '--help' || cmd === '-h') {
    printHelp();
    return 0;
  }

  const dbPath = getArg(argv, '--db') ?? ':memory:';
  const gcs = createGcsEngine({ dbPath, logLevel: 'silent' });
  await gcs.engine.start();

  try {
    if (cmd === 'list-serial') {
      const devices = await gcs.connections.listSerialDevices();
      console.log(JSON.stringify({ devices }, null, 2));
      return 0;
    }

    if (cmd === 'recordings') {
      console.log(JSON.stringify({ recordings: gcs.recording.listRecordings() }, null, 2));
      return 0;
    }

    if (cmd === 'playback') {
      const id = getArg(argv, '--id');
      if (!id) {
        console.error('Error: --id <recordingId> is required');
        return 2;
      }
      const status = gcs.playback.openRecording(id);
      const csvOut = getArg(argv, '--export-csv');
      const jsonOut = getArg(argv, '--export-json');
      if (csvOut) gcs.playback.exportCsv(id, csvOut);
      if (jsonOut) gcs.playback.exportJson(id, jsonOut);
      const finalSnap = gcs.playback.stepAll();
      console.log(JSON.stringify({ status, finalSnap }, null, 2));
      return 0;
    }

    if (cmd === 'connect' || cmd === 'param-set') {
      const type = getArg(argv, '--type') ?? 'udp';
      const durationMs = Number(getArg(argv, '--duration-ms') ?? 1200);
      let linkCfg: LinkConfig;
      if (type === 'serial') {
        linkCfg = {
          id: 'cli-link',
          type: 'serial',
          path: getArg(argv, '--path') ?? '/dev/ttyUSB0',
          baudRate: Number(getArg(argv, '--baud') ?? 115200),
        };
      } else if (type === 'tcp') {
        linkCfg = {
          id: 'cli-link',
          type: 'tcp',
          mode: 'client',
          host: getArg(argv, '--host') ?? '127.0.0.1',
          port: Number(getArg(argv, '--port') ?? 5760),
        };
      } else {
        linkCfg = {
          id: 'cli-link',
          type: 'udp',
          mode: 'server',
          localHost: getArg(argv, '--host') ?? '127.0.0.1',
          localPort: Number(getArg(argv, '--local-port') ?? 14550),
        };
      }

      await gcs.connections.addLink(linkCfg);
      await gcs.connections.connect('cli-link');
      await new Promise((r) => setTimeout(r, durationMs));

      const vehicles = gcs.vehicles.listVehicles();
      if (cmd === 'param-set') {
        const authorized = argv.includes('--authorize');
        const actor = getArg(argv, '--actor') ?? '';
        const paramName = getArg(argv, '--param') ?? '';
        const value = Number(getArg(argv, '--value'));
        if (!authorized || !actor) {
          console.error('Error: param-set requires --authorize and --actor <name>');
          return 2;
        }
        const v = vehicles[0];
        if (!v) {
          console.error('Error: no vehicle discovered');
          return 1;
        }
        const res = await gcs.parameters.setParameter(v.identity.vehicleKey, paramName, value, {
          authorized: true,
          actor,
        });
        console.log(JSON.stringify({ updated: res }, null, 2));
        return 0;
      }

      const first = vehicles[0];
      console.log(
        JSON.stringify(
          {
            links: gcs.connections.listLinks(),
            vehicles,
            telemetry: first ? gcs.telemetry.getSnapshot(first.identity.vehicleKey) : null,
            diagnostics: first ? gcs.diagnostics.evaluateNow(first.identity.vehicleKey) : [],
          },
          null,
          2,
        ),
      );
      return 0;
    }

    console.error(`Unknown CLI command: ${cmd}`);
    printHelp();
    return 2;
  } finally {
    await gcs.engine.stop();
  }
}

const isMain = process.argv[1] && (process.argv[1].endsWith('cli/index.ts') || process.argv[1].endsWith('cli/index.js'));
if (isMain) {
  runCli(process.argv.slice(2))
    .then((code) => {
      process.exitCode = code;
    })
    .catch((err) => {
      console.error(err);
      process.exitCode = 1;
    });
}
