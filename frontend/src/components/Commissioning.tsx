import type { Fields, Snapshot } from '../contracts.ts';
import { MotorIdentification } from './MotorIdentification.tsx';
import React, { useState, useEffect } from 'react';
import { download, fmt, useTask, vehicle } from './Tools.tsx';
import { sensorReport } from '../planning/sensors.ts';
import { rotations } from '../planning/rotations.ts';
const poses = [
  'Center roll, pitch and yaw. Lower throttle fully.',
  'Roll fully right',
  'Roll fully left',
  'Pull pitch fully back',
  'Push pitch fully forward',
  'Yaw fully right',
  'Yaw fully left',
  'Raise throttle fully',
  'Lower throttle fully',
];
export function RadioMapping({ id, enabled, apply }: { id: string; enabled: boolean; apply: any }) {
  const [step, set] = useState(0),
    [result, show] = useState<Fields | null>(null),
    [secured, secure] = useState(false);
  const { run, busy, feedback } = useTask();
  function reset() {
    set(0);
    show(null);
    secure(false);
  }
  useEffect(() => {
    if (!enabled) reset();
  }, [enabled]);
  return (
    <details className="tools strip-card" style={{ padding: 14, display: 'block' }}>
      <summary>Guided RC mapping and trim</summary>
      <p>
        Use an unmixed receiver. Keep throttle low except when prompted. Return other sticks to center. Hold each
        pose during capture. Existing throttle trim is preserved.
      </p>
      <label>
        <input type="checkbox" checked={secured} disabled={busy} onChange={(e) => secure(e.target.checked)} />{' '}
        Propulsion disconnected, propellers removed and transmitter ready
      </label>
      {!result && (
        <>
          <h4>{step < 9 ? step + 1 + '/9 · ' + poses[step] : 'All poses captured'}</h4>
          <button
            disabled={!enabled || busy || !secured}
            onClick={() =>
              run(async () => {
                const answer = await vehicle(id, 'calibration/radio/step', { step });
                if (answer.plan) show(answer);
                else set(answer.step);
              })
            }
          >
            {step === 9 ? 'Calculate mapping' : 'Capture stable position'}
          </button>
        </>
      )}
      {result && (
        <>
          <table>
            <thead>
              <tr>
                {['Axis', 'Channel', 'Min', 'Trim', 'Max', 'Direction'].map((t) => (
                  <th key={t}>{t}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {result.mapping.map((m: any) => (
                <tr key={m.axis}>
                  <td>{m.axis}</td>
                  <td>{m.ch}</td>
                  <td>{m.min}</td>
                  <td>{m.trim ?? 'Keep'}</td>
                  <td>{m.max}</td>
                  <td>{m.reversed ? 'Reverse' : 'Normal'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p>Check channel conflicts and direction against the aircraft. Verify every control after applying.</p>
          <button
            disabled={!enabled || !secured || busy}
            onClick={() =>
              run(async () => {
                await apply(result.plan);
                reset();
              })
            }
          >
            Review changes
          </button>
        </>
      )}
      <button onClick={reset} disabled={busy}>
        Restart
      </button>
      {feedback}
    </details>
  );
}
interface MotorMapperProps {
  id: string;
  data: any;
  enabled: boolean;
  review: any;
}

export function MotorMapper({ id, data, enabled, review }: MotorMapperProps) {
  const px = data.vehicle.identity.firmwareFamily === 'px4';
  const functions = px
    ? Array.from({ length: 12 }, (_, i) => 101 + i)
    : [33, 34, 35, 36, 37, 38, 39, 40, 82, 83, 84, 85];
  const outputs = data.outputs
    .filter(
      (o: any) =>
        (px ? /^PWM_(MAIN|AUX)_FUNC\d+$/ : /^SERVO\d+_FUNCTION$/).test(o.name) && functions.includes(o.functionId),
    )
    .sort((a: any, b: any) => a.functionId - b.functionId);
  const [choices, set] = useState<Fields>({});
  const { busy, run, feedback } = useTask();
  const signature = JSON.stringify(outputs);
  useEffect(() => set({}), [signature, id]);
  if (outputs.length < 2) return null;
  return (
    <details className="tools" style={{ flexShrink: 0, maxHeight: '46vh', overflow: 'auto', padding: 12 }}>
      <summary>Identify motor wiring · {outputs.length} assigned outputs</summary>
      <MotorIdentification
        key={id + data.vehicle.firstSeenAtMs + signature + String(enabled)}
        id={id}
        enabled={enabled}
        review={review}
      />
      <p>
        With propulsion disconnected, trace each output to the physical motor number on the firmware frame diagram.
        Use rotor numbers, not spin test order. The mapper computes the output assignments without spinning motors.
      </p>
      {outputs.map((o: any) => (
        <label key={o.name}>
          {o.name} · currently motor {functions.indexOf(o.functionId) + 1}
          <select
            value={choices[o.name] ?? ''}
            disabled={busy}
            onChange={(e) => set({ ...choices, [o.name]: Number(e.target.value) })}
          >
            <option value="">Physical rotor</option>
            {outputs.map((_: any, j: number) => (
              <option key={j} value={j + 1}>
                Motor {j + 1}
              </option>
            ))}
          </select>
        </label>
      ))}
      <button
        disabled={busy || !enabled || outputs.some((o: any) => !choices[o.name])}
        onClick={() =>
          run(async () => {
            const plan = await vehicle(id, 'setup/motor-map', {
              observations: outputs.map((o: any) => choices[o.name]),
              outputs: Object.fromEntries(outputs.map((o: any) => [o.name, o.functionId])),
            });
            await review(plan);
          })
        }
      >
        Review reassignment
      </button>
      {feedback}
    </details>
  );
}
interface SensorChecksProps {
  snap: Snapshot;
  id: string;
  setup: Fields;
  enabled: boolean;
  apply: any;
}

export function SensorChecks({ snap, id, setup, enabled, apply }: SensorChecksProps) {
  const [frames, store] = useState<Fields[]>([]);
  const { run, busy, feedback } = useTask();
  useEffect(() => {
    if (snap?.vehicleKey === id)
      store((old) =>
        [...old.filter((f) => f.vehicleKey === id && snap.capturedAtMs - f.capturedAtMs < 8000), snap].slice(-26),
      );
  }, [snap, id]);
  const report = sensorReport(frames);
  const [selection, select] = useState<Fields>({});
  return (
    <details className="tools" open style={{ padding: 14, flexShrink: 0 }}>
      <summary>Stationary sensor checks</summary>
      <button
        disabled={!enabled || busy}
        onClick={() =>
          run(async () => {
            for (const msgId of [26, 116, 129]) await vehicle(id, 'telemetry/rate', { msgId, hz: 3 });
            return 'Requested three scaled IMU streams at 3 Hz. Only reported instances are shown.';
          })
        }
      >
        Request redundant IMUs
      </button>
      <p>
        Keep the controller still. This screens the last eight seconds for acceleration within 0.8 m/s² of gravity
        and gyro speed below 0.1 rad/s. These are bench estimates. Check pre-arm messages separately.
      </p>
      <table>
        <tbody>
          {report.checks.map((c) => (
            <tr key={c.name}>
              <td>{c.name}</td>
              <td>{c.state}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!report.imus.length && <p>No IMU samples</p>}
      {report.imus.map((r: Fields) => (
        <p key={r.name}>
          {r.name} · {r.state} · {r.samples ?? 0} samples · peak gyro {fmt(r.peak, 3)} rad/s · peak gravity error{' '}
          {fmt(r.deviation)} m/s² · field {fmt(r.field, 3)} G
        </p>
      ))}
      <h4>Redundant sensors · peak vector differences</h4>
      <p>
        Five pairs within 250 ms each. Review above 0.8 m/s², 0.05 rad/s or 0.15 G. Confirm sensors share the same
        orientation.
      </p>
      {!report.pairs.length && <p>No redundant sensor pair reported.</p>}
      {report.pairs.map((r) => (
        <p key={r.name}>
          {r.name} · {r.state} · {fmt(r.acceleration, 3)} m/s² · {fmt(r.rate, 3)} rad/s · {fmt(r.field, 3)} G
        </p>
      ))}
      {report.pressures.map((r) => (
        <p key={r.name}>
          {r.name} · {r.state} · {fmt(r.absolute)} hPa · differential {fmt(r.differential)} hPa
        </p>
      ))}
      <button
        onClick={() =>
          download(
            'sensor-check.json',
            JSON.stringify({ id, time: snap.capturedAtMs, report, warnings: setup?.warnings }, null, 2),
          )
        }
      >
        Export checks
      </button>
      {Object.values<Fields>(setup?.parameters ?? {})
        .filter((p) => /^(COMPASS_ORIENT[23]?|CAL_MAG\d_ROT|AHRS_ORIENTATION|SENS_BOARD_ROT)$/.test(p.name))
        .map((p) => {
          const options = p.metadata?.enumValues ?? rotations;
          if (p.value < 0 && !options[p.value]) return <p key={p.name}>{p.name} · firmware managed</p>;
          return (
            <label key={p.name}>
              {p.name}
              <select
                value={selection[p.name] ?? p.value}
                onChange={(e) => select({ ...selection, [p.name]: Number(e.target.value) })}
              >
                {options[p.value] === undefined && <option value={p.value}>Current {p.value}</option>}
                {Object.entries<string>(options).map(([value, title]) => (
                  <option key={value} value={value}>
                    {value} · {title}
                  </option>
                ))}
              </select>
            </label>
          );
        })}
      <button
        disabled={busy || !enabled || !Object.keys(selection).length}
        onClick={() =>
          run(async () => {
            await apply(await vehicle(id, 'settings/preview', { values: selection }));
            select({});
          })
        }
      >
        Review sensor rotations
      </button>
      {feedback}
    </details>
  );
}
