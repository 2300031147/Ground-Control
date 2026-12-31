import type { Fields, Snapshot, Vehicle } from '../../contracts.ts';
import { gcsApi } from '../../api/gcsClient.ts';
import React, { useState } from 'react';
import { auth, vehicle, Fields as FieldEditor } from '../Tools.tsx';
import { flightModeOptions } from '../../planning/flightModeOptions.ts';
import { distance } from '../../planning/mission.ts';
import {
  describeOrbitPreview,
  validateOrbitPlan,
  circleRateForDirection,
  type OrbitCenterSource,
  type OrbitDirection,
} from '../../planning/orbitPlan.ts';

const ORBIT_LIMITS = { minRadiusM: 1, maxRadiusM: 5000, minAltitudeM: 0, maxAltitudeM: 10000 };

export interface OrbitControlPanelProps {
  id: string | undefined;
  sessionKey: string | null;
  controller: Vehicle | null | undefined;
  snap: Snapshot | null;
  liveModeName: string | null;
  aircraftPos: { latDeg: number; lonDeg: number } | null | undefined;
  freshGotoPick: { latDeg: number; lonDeg: number; atMs: number } | null;
  armed: boolean | undefined;
  fix: any;
  ready: boolean;
  busy: boolean;
  flightCommands?: boolean;
  run: (fn: () => unknown) => Promise<void>;
  verifyFreshController: () => Promise<void>;
  requestModeChange: (requestedMode: string) => Promise<string>;
}

export default function OrbitControlPanel({
  id,
  sessionKey,
  controller,
  snap,
  liveModeName,
  aircraftPos,
  freshGotoPick,
  armed,
  fix,
  ready,
  busy,
  flightCommands,
  run,
  verifyFreshController,
  requestModeChange,
}: OrbitControlPanelProps) {
  const [orbit, setOrbit] = useState<{ radiusM: number; altitudeM: number; direction: OrbitDirection }>({
    radiusM: 30,
    altitudeM: 25,
    direction: 'cw',
  });
  const [orbitCenterSource, setOrbitCenterSource] = useState<OrbitCenterSource>('aircraft');
  const [orbitCenterManual, setOrbitCenterManual] = useState({ latDeg: NaN, lonDeg: NaN });

  const prevSessionKeyRef = React.useRef<string | null>(sessionKey);
  React.useEffect(() => {
    if (prevSessionKeyRef.current !== sessionKey) {
      prevSessionKeyRef.current = sessionKey;
      setOrbit({ radiusM: 30, altitudeM: 25, direction: 'cw' });
      setOrbitCenterSource('aircraft');
      setOrbitCenterManual({ latDeg: NaN, lonDeg: NaN });
    }
  }, [sessionKey]);

  const center =
    orbitCenterSource === 'aircraft'
      ? aircraftPos
        ? { latDeg: aircraftPos.latDeg, lonDeg: aircraftPos.lonDeg }
        : { latDeg: NaN, lonDeg: NaN }
      : orbitCenterSource === 'map'
        ? freshGotoPick
          ? { latDeg: freshGotoPick.latDeg, lonDeg: freshGotoPick.lonDeg }
          : { latDeg: NaN, lonDeg: NaN }
        : { latDeg: orbitCenterManual.latDeg, lonDeg: orbitCenterManual.lonDeg };
  const plan = { center, radiusM: orbit.radiusM, altitudeM: orbit.altitudeM, direction: orbit.direction };
  const validation = validateOrbitPlan(plan, ORBIT_LIMITS);
  const preview = describeOrbitPreview(plan, ORBIT_LIMITS);
  const orbitModes = flightModeOptions({
    firmwareFamily: controller?.identity.firmwareFamily,
    mavType: controller?.identity.mavType,
    currentMode: liveModeName,
  }).map((o) => o.name);
  const canOrbit =
    validation.valid &&
    controller?.identity.firmwareFamily === 'ardupilot' &&
    orbitModes.includes('CIRCLE') &&
    orbitModes.includes('GUIDED') &&
    armed === true &&
    !!fix &&
    Number.isFinite(center.latDeg) &&
    Number.isFinite(center.lonDeg);
  const syncedOrbit = (snap?.parameters ?? {}) as Fields;
  const configuredRadius = typeof syncedOrbit.CIRCLE_RADIUS === 'number' ? syncedOrbit.CIRCLE_RADIUS : null;
  const configuredRate = typeof syncedOrbit.CIRCLE_RATE === 'number' ? syncedOrbit.CIRCLE_RATE : null;
  const aircraftDistFromCenter =
    aircraftPos && Number.isFinite(center.latDeg) && Number.isFinite(center.lonDeg)
      ? distance(aircraftPos, center)
      : null;

  return (
    <>
      <label>
        Orbit centre source
        <select
          aria-label="Orbit centre source"
          value={orbitCenterSource}
          onChange={(e) => {
            const src = e.target.value as OrbitCenterSource;
            setOrbitCenterSource(src);
            if (src === 'manual' && !Number.isFinite(orbitCenterManual.latDeg)) {
              if (freshGotoPick) {
                setOrbitCenterManual({ latDeg: freshGotoPick.latDeg, lonDeg: freshGotoPick.lonDeg });
              } else if (aircraftPos) {
                setOrbitCenterManual({ latDeg: aircraftPos.latDeg, lonDeg: aircraftPos.lonDeg });
              }
            }
          }}
        >
          <option value="aircraft">Aircraft position</option>
          <option value="map">Map pick</option>
          <option value="manual">Manual coordinates</option>
        </select>
      </label>
      {orbitCenterSource === 'manual' && (
        <FieldEditor values={orbitCenterManual} change={setOrbitCenterManual} />
      )}
      {orbitCenterSource === 'map' && (
        <p>
          {freshGotoPick
            ? `Map-picked orbit centre: ${freshGotoPick.latDeg.toFixed(6)}, ${freshGotoPick.lonDeg.toFixed(6)}`
            : 'No map pick selected for this aircraft yet. Click the map or switch to Aircraft / Manual.'}
        </p>
      )}
      <FieldEditor
        values={orbit}
        change={setOrbit}
        options={{ direction: ['cw', 'ccw'] }}
      />
      <p>
        Orbit preview ({orbitCenterSource} centre):{' '}
        {preview.valid
          ? `${center.latDeg.toFixed(6)}, ${center.lonDeg.toFixed(6)} · radius ${preview.radiusM} m · alt ${preview.altitudeM} m · ${preview.direction.toUpperCase()} · circumference ${preview.circumferenceM?.toFixed(0)} m · ${preview.pointCount} waypoints.`
          : `Invalid: ${preview.errors.join(' ')}`}
        {aircraftDistFromCenter !== null && Number.isFinite(aircraftDistFromCenter)
          ? ` Aircraft is ${aircraftDistFromCenter.toFixed(0)} m from centre.`
          : ''}
      </p>
      {preview.valid && (
        <svg
          width={120}
          height={120}
          viewBox="0 0 120 120"
          role="img"
          aria-label={`Orbit preview ${preview.direction.toUpperCase()} radius ${preview.radiusM} metres`}
        >
          <circle cx={60} cy={60} r={42} fill="none" stroke="currentColor" strokeWidth={1.5} strokeDasharray="4 3" />
          <line x1={55} y1={60} x2={65} y2={60} stroke="currentColor" strokeWidth={1.2} />
          <line x1={60} y1={55} x2={60} y2={65} stroke="currentColor" strokeWidth={1.2} />
          {preview.direction === 'cw' ? (
            <polygon points="60,12 68,18 60,24" fill="currentColor" />
          ) : (
            <polygon points="60,12 52,18 60,24" fill="currentColor" />
          )}
          <text x={60} y={114} textAnchor="middle" fontSize={10} fill="currentColor">
            {preview.direction.toUpperCase()} · r={preview.radiusM}m · {preview.altitudeM}m
          </text>
        </svg>
      )}
      {preview.warnings.length > 0 && <p className="warning">{preview.warnings.join(' ')}</p>}
      <p>
        Execution (ArduPilot): configure CIRCLE_RADIUS and CIRCLE_RATE while disarmed (parameter writes are
        blocked when armed). In flight, Start sends Go To to the selected centre in GUIDED and then requests
        CIRCLE using the controller’s current orbit parameters. PX4 AUTO.LOITER follows a mission loiter item
        and is not sent from here.
      </p>
      {controller?.identity.firmwareFamily === 'ardupilot' && (
        <p>
          Synced orbit params: CIRCLE_RADIUS {configuredRadius ?? '—'} · CIRCLE_RATE {configuredRate ?? '—'}
          {armed === true && ' (disarm to change parameters)'}
        </p>
      )}
      {controller?.identity.firmwareFamily === 'ardupilot' && (
        <button
          disabled={!ready || busy || armed !== false || !validation.valid || (configuredRadius === null && configuredRate === null)}
          onClick={() =>
            run(async () => {
              const rate = circleRateForDirection(configuredRate, orbit.direction);
              const changed: string[] = [];
              if (configuredRadius !== null) {
                await gcsApi.setParameter(id!, 'CIRCLE_RADIUS', orbit.radiusM);
                changed.push(`CIRCLE_RADIUS=${orbit.radiusM}`);
              }
              if (rate !== null) {
                await gcsApi.setParameter(id!, 'CIRCLE_RATE', rate);
                changed.push(`CIRCLE_RATE=${rate}`);
              }
              return changed.length
                ? `Orbit parameters saved while disarmed: ${changed.join(', ')}`
                : 'No synced orbit parameters available to update.';
            })
          }
        >
          Apply orbit parameters (disarmed)
        </button>
      )}
      <button
        disabled={!ready || busy || flightCommands !== true || !canOrbit}
        onClick={() =>
          run(async () => {
            if (
              !confirm(
                `Start orbit · ${id}\nCentre (${orbitCenterSource}): ${plan.center.latDeg.toFixed(6)}, ${plan.center.lonDeg.toFixed(6)}\nTarget altitude ${orbit.altitudeM} m (using controller CIRCLE_RADIUS=${configuredRadius ?? 'unknown'}, CIRCLE_RATE=${configuredRate ?? 'unknown'})\nSend Go To + CIRCLE mode to this vehicle?`,
              )
            )
              return;
            await verifyFreshController();
            await vehicle(id, 'flight/goto', {
              latDeg: plan.center.latDeg,
              lonDeg: plan.center.lonDeg,
              altM: orbit.altitudeM,
              auth,
            });
            try {
              return await requestModeChange('CIRCLE');
            } catch {
              throw Error(
                'Aircraft sent to orbit centre, but CIRCLE mode could not be set. Set CIRCLE mode manually once positioned.',
              );
            }
          })
        }
      >
        Start orbit (ArduPilot)
      </button>
      <button
        disabled={!ready || busy || flightCommands !== true || liveModeName !== 'CIRCLE'}
        onClick={() =>
          run(async () => {
            if (!confirm(`Stop orbit · ${id}\nLeave CIRCLE mode (request GUIDED)?`)) return;
            await verifyFreshController();
            return requestModeChange('GUIDED');
          })
        }
      >
        Stop orbit
      </button>
    </>
  );
}
