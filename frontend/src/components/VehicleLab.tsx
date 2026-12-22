import type { Fields } from '../contracts.ts';
import type { Vehicle, Snapshot } from '../contracts.ts';
import { Px4Console } from './Px4Console.tsx';
import React, { useState, useEffect } from 'react';
import { Fields as FieldEditor, Section, vehicle, useTask, download, fmt } from './Tools.tsx';
import { current } from '../api/useFlightData.ts';
import { gcsApi } from '../api/gcsClient.ts';

interface MaintenanceProps {
  controller: Vehicle;
  snap: Snapshot;
  ready: boolean;
  setup: Fields;
}

export function Maintenance({ controller, snap, ready, setup }: MaintenanceProps) {
  const { run, busy, feedback } = useTask();
  const [protocol, select] = useState(1);
  const id = controller.identity.vehicleKey,
    px4 = controller.identity.firmwareFamily === 'px4';
  const [samples, set] = useState<Fields[]>([]);
  useEffect(() => {
    const att = current(snap.flight.attitude);
    if (att) set((old) => [...old.slice(-119), att]);
  }, [snap]);
  const command = (name: string, cmd: any, params: number[]) =>
    run(async () => {
      if (
        prompt(
          name +
            ' on ' +
            id +
            '? Remove propellers, secure the vehicle and type ' +
            id +
            ' to confirm.' +
            (cmd === 245
              ? ' Calibration and safety settings may be lost.'
              : 'Reported acceptance does not verify completion.'),
        ) !== id
      )
        return;
      const s = await vehicle(id, 'setup');
      if (
        !s.vehicle.identity.trusted ||
        s.vehicle.armed !== false ||
        s.vehicle.connectionStatus !== 'connected' ||
        s.vehicle.heartbeatAgeMs > 3000 ||
        s.sessions.some((x: Fields) => x.endedAtMs === null)
      )
        throw Error('Need an idle, disarmed, trusted controller');
      if (cmd === 245) {
        if (!s.indexed) throw Error('Sync parameters before reset');
        await vehicle(id, 'parameters/backup', { label: 'Before factory reset' });
      }
      return gcsApi.sendCommand(id, cmd, params);
    });
  return (
    <div className="tools">
      <Section title="Attitude tuning monitor">
        <svg viewBox="0 0 600 150" style={{ maxHeight: 200, background: '#101d2c' }}>
          <path stroke="#435063" d="M0 75H600" />
          {['rollDeg', 'pitchDeg'].map((field, j) => (
            <polyline
              key={field}
              points={samples.map((a, i) => [i * 5, 75 - a[field] * 0.4].join(',')).join(' ')}
              stroke={j ? '#ffb45b' : '#55c5ff'}
              strokeWidth={2}
              fill="none"
            />
          ))}
        </svg>
        <p>
          Blue roll {fmt(samples.at(-1)?.rollDeg)}° · Orange pitch {fmt(samples.at(-1)?.pitchDeg)}° · last 120
          readings
        </p>
      </Section>
      <Section title="Receiver binding and maintenance">
        <p>
          Confirm receiver and firmware support before pairing. Follow the receiver’s instructions to enter bind
          mode and verify channel movement in Radio afterward.
        </p>
        <select value={protocol} onChange={(e) => select(+e.target.value)}>
          {['DSM2', 'DSMX', 'DSMX8'].map((n, i) => (
            <option key={i} value={i}>
              {n}
            </option>
          ))}
        </select>
        <fieldset disabled={busy || !ready}>
          <button onClick={() => command('Pair receiver', 500, [0, protocol])}>Pair Spektrum receiver</button>
          <button onClick={() => command('Reboot autopilot', 246, [1])}>Reboot autopilot</button>
          <button disabled={!setup?.indexed} onClick={() => command('Factory reset parameters', 245, [2])}>
            Back up and request factory defaults
          </button>
        </fieldset>
        <p>After reset or reboot, reconnect and sync. Recheck sensor calibration, modes, failsafes and outputs.</p>
        {px4 && <Px4Console key={id} id={id} ready={ready && !busy} />}
        <button
          onClick={() =>
            download(
              'support-summary.json',
              JSON.stringify(
                {
                  family: controller.identity.firmwareFamily,
                  version: controller.identity.firmwareVersion?.formatted,
                  type: controller.identity.mavType,
                  loss: controller.packetLossPct,
                  parameters: setup?.total,
                  checks: setup?.diagnostics?.map((d: any) => d.code),
                },
                null,
                2,
              ),
            )
          }
        >
          Export support summary without location
        </button>
        {feedback}
      </Section>
    </div>
  );
}
export function Geometry({ data, review }: { data: any; review: any }) {
  const parameters = data.parameters;
  const value = (n: any) => parameters[n]?.value;
  const [count, resize] = useState(Math.min(12, Math.max(1, value('CA_ROTOR_COUNT') || 4)));
  const [selected, pick] = useState(0);
  const [rotors, set] = useState(() =>
    Array.from({ length: 12 }, (_, i) => {
      const r: Fields = {};
      for (const name of ['PX', 'PY', 'PZ', 'AX', 'AY', 'AZ', 'KM', 'CT'])
        r[name] = value('CA_ROTOR' + i + '_' + name) ?? NaN;
      r.reversible = !!(value('CA_R_REV') & (1 << i));
      return r;
    }),
  );
  const outputs = Object.keys(parameters).filter((n) => /^PWM_(MAIN|AUX)_FUNC\d+$/.test(n));
  const [mapping, assign] = useState(() => Object.fromEntries(outputs.map((n) => [n, value(n)])));
  const scale =
    110 /
    Math.max(
      0.1,
      ...rotors
        .slice(0, count)
        .flatMap((r) => [r.PX, r.PY])
        .filter(Number.isFinite)
        .map(Math.abs),
    );
  return (
    <details className="tools" style={{ flexShrink: 0 }}>
      <summary>PX4 rotor geometry and motor assignment</summary>
      <Section title="Top view · forward up · right positive Y">
        <label>
          Rotors
          <select
            value={count}
            onChange={(e) => {
              resize(+e.target.value);
              pick(0);
            }}
          >
            {rotors.map((_, i) => (
              <option key={i}>{i + 1}</option>
            ))}
          </select>
        </label>
        <svg viewBox="0 0 320 280" style={{ height: 240, background: '#111d2d' }}>
          {rotors.slice(0, count).map((r, i) => {
            if (!Number.isFinite(r.PX + r.PY)) return null;
            const x = 160 + r.PY * scale,
              y = 140 - r.PX * scale;
            return (
              <g key={i} onClick={() => pick(i)} style={{ cursor: 'pointer' }}>
                <path stroke="#a7b2cc" strokeWidth="4" d={'M160 140L' + x + ' ' + y} />
                <circle cx={x} cy={y} r={17} fill={selected === i ? '#3886ff' : '#54647c'} />
                <text x={x} y={y + 4} textAnchor="middle" fill="white">
                  {i + 1}
                </text>
              </g>
            );
          })}
        </svg>
        <div className="tool-row">
          {rotors.slice(0, count).map((_, i) => (
            <button aria-pressed={i === selected} key={i} onClick={() => pick(i)}>
              Rotor {i + 1}
            </button>
          ))}
        </div>
        <FieldEditor
          values={rotors[selected]!}
          change={(v: any) => set(rotors.map((r, i) => (i === selected ? v : r)))}
        />
        <button
          onClick={() =>
            review(() => {
              const list = rotors.slice(0, count);
              if (list.some((r) => Object.values(r).some((v) => typeof v === 'number' && !Number.isFinite(v))))
                throw Error('Complete all rotor fields');
              return {
                kind: 'geometry',
                rotors: list.map((r) => ({
                  position: [r.PX, r.PY, r.PZ],
                  axis: [r.AX, r.AY, r.AZ],
                  ct: r.CT,
                  km: r.KM,
                  reversible: r.reversible,
                })),
              };
            }, true)
          }
        >
          Review geometry
        </button>
        {outputs.length > 0 && (
          <>
            <h3>Output functions</h3>
            <FieldEditor values={mapping} change={assign} />
            <button
              onClick={() =>
                review(() => {
                  const motors = Object.values(mapping).filter((n) => n >= 101 && n <= 112);
                  if (motors.length !== new Set(motors).size || motors.some((n) => n > 100 + count))
                    throw Error('Duplicate motor or unavailable rotor');
                  return Object.fromEntries(Object.entries(mapping).filter(([n, v]) => v !== value(n)));
                })
              }
            >
              Review motor assignment
            </button>
          </>
        )}
      </Section>
    </details>
  );
}
