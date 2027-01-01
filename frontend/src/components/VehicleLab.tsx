import type { Fields } from '../contracts.ts';
import type { Vehicle, Snapshot } from '../contracts.ts';
import { MavlinkConsole } from './MavlinkConsole.tsx';
import React, { useState, useEffect } from 'react';
import { Fields as FieldEditor, Section, auth, vehicle, useTask, download, fmt } from './Tools.tsx';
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
  const [gripperInstance, setGripperInstance] = useState(0);
  const id = controller.identity.vehicleKey,
    px4 = controller.identity.firmwareFamily === 'px4';
  const gripperReady = Boolean(
    controller.identity.trusted && controller.connectionStatus === 'connected',
  );
  const gripper = (action: 'grab' | 'release' | 'hold') =>
    run(async () => {
      const target = gripperInstance === 0 ? 'all grippers' : 'gripper ' + gripperInstance;
      if (!confirm(`Send gripper ${action} to ${target} on ${id}?`)) return;
      const r = await vehicle(id, 'payload/gripper', { auth, instance: gripperInstance, action });
      return typeof r.note === 'string' ? r.note : r;
    });
  const [relayInstance, setRelayInstance] = useState(0);
  const [servoChannel, setServoChannel] = useState(1);
  const [servoPwm, setServoPwm] = useState(1500);
  const outputsReady = gripperReady;
  const relay = (state: 'off' | 'on' | 'toggle') =>
    run(async () => {
      if (!confirm(`Set relay ${relayInstance} ${state} on ${id}?`)) return;
      const r = await vehicle(id, 'actuators/relay', { auth, instance: relayInstance, state });
      return typeof r.note === 'string' ? r.note : r;
    });
  const servo = () =>
    run(async () => {
      if (!confirm(`Set servo ${servoChannel} to ${servoPwm} us on ${id}?`)) return;
      const r = await vehicle(id, 'actuators/servo', { auth, instance: servoChannel, pwm: servoPwm });
      return typeof r.note === 'string' ? r.note : r;
    });
  const [winchAction, setWinchAction] = useState<'relax' | 'length' | 'rate'>('relax');
  const [winchLength, setWinchLength] = useState(0);
  const [winchRate, setWinchRate] = useState(0.5);
  const winchValid =
    Number.isFinite(winchLength) &&
    Math.abs(winchLength) <= 100 &&
    Number.isFinite(winchRate) &&
    Math.abs(winchRate) <= 10;
  const winch = () =>
    run(async () => {
      if (!confirm(`Send winch ${winchAction} on ${id}?`)) return;
      const r = await vehicle(id, 'actuators/winch', {
        auth,
        action: winchAction,
        lengthM: winchLength,
        rateMs: winchRate,
      });
      return typeof r.note === 'string' ? r.note : r;
    });
  const [parachuteAction, setParachuteAction] = useState<'enable' | 'disable' | 'release'>('enable');
  const parachute = () =>
    run(async () => {
      if (parachuteAction === 'release') {
        if (!confirm(`Release the parachute on ${id}?`)) return;
        if (prompt('Type RELEASE to confirm parachute release') !== 'RELEASE') return;
      } else if (!confirm(`Send parachute ${parachuteAction} on ${id}?`)) return;
      const r = await vehicle(id, 'safety/parachute', {
        auth,
        action: parachuteAction,
        ...(parachuteAction === 'release' ? { confirm: 'RELEASE' } : {}),
      });
      return typeof r.note === 'string' ? r.note : r;
    });
  const [engineAllowDisarmed, setEngineAllowDisarmed] = useState(false);
  const [engineColdStart, setEngineColdStart] = useState(false);
  const engine = (start: boolean) =>
    run(async () => {
      if (!confirm(`${start ? 'Start' : 'Stop'} the engine on ${id}?`)) return;
      const r = await vehicle(id, 'actuators/engine', {
        auth,
        start,
        coldStart: engineColdStart,
        allowWhileDisarmed: engineAllowDisarmed,
      });
      return typeof r.note === 'string' ? r.note : r;
    });
  const [mountMode, setMountMode] = useState(2);
  const [mountRoll, setMountRoll] = useState(true);
  const [mountPitch, setMountPitch] = useState(true);
  const [mountYaw, setMountYaw] = useState(true);
  const mount = () =>
    run(async () => {
      if (!confirm(`Apply mount mode ${mountMode} on ${id}?`)) return;
      const r = await vehicle(id, 'actuators/mount', {
        auth,
        mode: mountMode,
        stabilizeRoll: mountRoll,
        stabilizePitch: mountPitch,
        stabilizeYaw: mountYaw,
      });
      return typeof r.note === 'string' ? r.note : r;
    });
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
        {(px4 || controller.identity.firmwareFamily === 'ardupilot') && (
          <MavlinkConsole key={id} id={id} ready={ready && !busy} family={px4 ? 'px4' : 'ardupilot'} />
        )}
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
      <Section title="Payload gripper">
        <p>
          Sends MAV_CMD_DO_GRIPPER to ArduPilot or PX4. Acceptance confirms the controller received the command, not
          that the gripper moved.
        </p>
        <div className="tool-row">
          <label>
            Instance{' '}
            <select value={gripperInstance} onChange={(e) => setGripperInstance(Number(e.target.value))}>
              {[0, 1, 2, 3, 4, 5, 6].map((n) => (
                <option key={n} value={n}>{n === 0 ? 'All grippers' : 'Gripper ' + n}</option>
              ))}
            </select>
          </label>
        </div>
        <div className="tool-row">
          <button disabled={busy || !gripperReady} onClick={() => gripper('grab')}>Grab</button>
          <button disabled={busy || !gripperReady} onClick={() => gripper('release')}>Release</button>
          <button disabled={busy || !gripperReady} onClick={() => gripper('hold')}>Hold</button>
        </div>
      </Section>
      <Section title="Relay & servo outputs">
        <p>
          ArduPilot bench outputs via MAV_CMD_DO_SET_RELAY and MAV_CMD_DO_SET_SERVO. Only allowed while disarmed and
          idle; acceptance does not confirm the physical output changed.
        </p>
        <div className="tool-row">
          <label>
            Relay{' '}
            <select value={relayInstance} onChange={(e) => setRelayInstance(Number(e.target.value))}>
              {[0, 1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>Relay {n}</option>
              ))}
            </select>
          </label>
          <button disabled={busy || !outputsReady} onClick={() => relay('on')}>On</button>
          <button disabled={busy || !outputsReady} onClick={() => relay('off')}>Off</button>
          <button disabled={busy || !outputsReady} onClick={() => relay('toggle')}>Toggle</button>
        </div>
        <div className="tool-row">
          <label>
            Servo channel{' '}
            <select value={servoChannel} onChange={(e) => setServoChannel(Number(e.target.value))}>
              {Array.from({ length: 16 }, (_, i) => i + 1).map((n) => (
                <option key={n} value={n}>Channel {n}</option>
              ))}
            </select>
          </label>
          <label>
            PWM (us){' '}
            <input
              type="number"
              min={800}
              max={2200}
              value={servoPwm}
              onChange={(e) => setServoPwm(Number(e.target.value))}
            />
          </label>
          <button disabled={busy || !outputsReady} onClick={() => servo()}>Set PWM</button>
        </div>
      </Section>
      <Section title="Payload winch">
        <p>
          ArduPilot winch via MAV_CMD_DO_WINCH: relax the drum, wind or unwind a relative length (positive releases), or
          run at a rate (positive releases, 0 stops). Requires WINCH_TYPE configured on the controller.
        </p>
        <div className="tool-row">
          <label>
            Winch action{' '}
            <select value={winchAction} onChange={(e) => setWinchAction(e.target.value as 'relax' | 'length' | 'rate')}>
              <option value="relax">Relax</option>
              <option value="length">Relative length</option>
              <option value="rate">Rate</option>
            </select>
          </label>
          <label>
            Length (m){' '}
            <input
              type="number"
              min={-100}
              max={100}
              step={0.5}
              value={winchLength}
              onChange={(e) => setWinchLength(Number(e.target.value))}
            />
          </label>
          <label>
            Rate (m/s){' '}
            <input
              type="number"
              min={-10}
              max={10}
              step={0.1}
              value={winchRate}
              onChange={(e) => setWinchRate(Number(e.target.value))}
            />
          </label>
          <button disabled={busy || !outputsReady || !winchValid} onClick={() => winch()}>Send winch</button>
        </div>
      </Section>
      <Section title="Engine (ArduPilot)">
        <p>
          ArduPilot combustion engine via MAV_CMD_DO_ENGINE_CONTROL (223): start or stop, optionally a cold start (choke).
          Starting while disarmed needs the explicit allow switch and is a single-shot exception; normally arm first,
          then start.
        </p>
        <div className="tool-row">
          <label>
            <input type="checkbox" checked={engineColdStart} onChange={(e) => setEngineColdStart(e.target.checked)} /> Cold start (choke)
          </label>
          <label>
            <input type="checkbox" checked={engineAllowDisarmed} onChange={(e) => setEngineAllowDisarmed(e.target.checked)} /> Allow start while disarmed
          </label>
          <button disabled={busy || !outputsReady} onClick={() => engine(true)}>Start engine</button>
          <button disabled={busy || !outputsReady} onClick={() => engine(false)}>Stop engine</button>
        </div>
      </Section>
      <Section title="Gimbal configuration">
        <p>
          MAV_CMD_DO_MOUNT_CONFIGURE: pick the mount mode and which axes the gimbal controller should stabilize. Point the
          camera with "Point gimbal" in Flight panel after configuring.
        </p>
        <div className="tool-row">
          <label>
            Mount mode{' '}
            <select value={mountMode} onChange={(e) => setMountMode(Number(e.target.value))}>
              <option value={0}>Retract</option>
              <option value={1}>Neutral</option>
              <option value={2}>MAVLink targeting</option>
              <option value={3}>RC targeting</option>
              <option value={4}>GPS point</option>
              <option value={5}>Sysid target</option>
              <option value={6}>Home location</option>
            </select>
          </label>
          <label>
            <input type="checkbox" checked={mountRoll} onChange={(e) => setMountRoll(e.target.checked)} /> Stabilize roll
          </label>
          <label>
            <input type="checkbox" checked={mountPitch} onChange={(e) => setMountPitch(e.target.checked)} /> Stabilize pitch
          </label>
          <label>
            <input type="checkbox" checked={mountYaw} onChange={(e) => setMountYaw(e.target.checked)} /> Stabilize yaw
          </label>
          <button disabled={busy || !outputsReady} onClick={() => mount()}>Apply mount configuration</button>
        </div>
      </Section>
      <Section title="Parachute (ArduPilot)">
        <p>
          ArduPilot parachute via MAV_CMD_DO_PARACHUTE: enable or disable the release mechanism, or release now. Release
          needs PARACHUTE_ENABLE configured on the controller and a typed RELEASE confirmation.
        </p>
        <div className="tool-row">
          <label>
            Parachute action{' '}
            <select value={parachuteAction} onChange={(e) => setParachuteAction(e.target.value as 'enable' | 'disable' | 'release')}>
              <option value="enable">Enable</option>
              <option value="disable">Disable</option>
              <option value="release">Release</option>
            </select>
          </label>
          <button disabled={busy || !outputsReady} onClick={() => parachute()}>
            {parachuteAction === 'release' ? 'Release parachute' : 'Send parachute'}
          </button>
        </div>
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
