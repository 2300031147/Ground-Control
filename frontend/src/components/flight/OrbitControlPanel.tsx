import type { Fields, Snapshot, Vehicle } from '../../contracts.ts';
import { gcsApi } from '../../api/gcsClient.ts';
import { current } from '../../api/useFlightData.ts';
import React, { useState } from 'react';
import { auth, vehicle, Fields as FieldEditor } from '../Tools.tsx';
import { flightModeOptions } from '../../planning/flightModeOptions.ts';
import { distance } from '../../planning/mission.ts';
import {
  describeOrbitPreview,
  validateOrbitPlan,
  circleRateForDirection,
  circleRadiusRawFromMeters,
  orbitLimitsFor,
  circleStartsAtCenter,
  evaluateOrbitArrival,
  orbitExecutionEligible,
  readOrbitParamConditions,
  orbitParamBlockers,
  CIRCLE_OPTIONS_INIT_AT_CENTER,
  type OrbitArrivalCheck,
  type OrbitCenterSource,
  type OrbitDirection,
} from '../../planning/orbitPlan.ts';

/** How long the Start-orbit flow waits for the aircraft to reach the centre. */
const ARRIVAL_TIMEOUT_MS = 90_000;
const ARRIVAL_POLL_MS = 1_000;
const ABORT_MODES = new Set(['RTL', 'SMART_RTL', 'LAND', 'QLAND', 'QRTL', 'AUTO_RTL', 'AUTO_LAND']);

type OrbitArrivalOutcome =
  | { status: 'arrived'; check: OrbitArrivalCheck; modeName: string | null }
  | { status: 'timeout'; check: OrbitArrivalCheck | null }
  | { status: 'mode-abort'; modeName: string }
  | { status: 'cancelled' };

async function waitForOrbitArrival(opts: {
  id: string;
  center: { latDeg: number; lonDeg: number };
  altitudeM: number;
  radiusM: number;
  onMode: (modeName: string) => void;
  hasEnteredGuided: () => boolean;
  cancelled: () => boolean;
  timeoutMs?: number;
}): Promise<OrbitArrivalOutcome> {
  const deadline = Date.now() + (opts.timeoutMs ?? ARRIVAL_TIMEOUT_MS);
  let last: OrbitArrivalCheck | null = null;
  for (;;) {
    if (opts.cancelled()) return { status: 'cancelled' };
    try {
      const snapshot = await gcsApi.telemetry(opts.id);
      const modeName = typeof snapshot?.flight?.modeName === 'string' && snapshot.flight.modeName
        ? snapshot.flight.modeName
        : null;
      if (modeName) {
        opts.onMode(modeName);
        if (ABORT_MODES.has(modeName)) return { status: 'mode-abort', modeName };
        if (opts.hasEnteredGuided() && modeName !== 'GUIDED' && modeName !== 'CIRCLE') {
          return { status: 'mode-abort', modeName };
        }
      }
      const value = current(snapshot?.flight?.globalPosition);
      if (value && Number.isFinite(value.latDeg) && Number.isFinite(value.lonDeg)) {
        const relativeAltM =
          typeof value.relativeAltM === 'number' && Number.isFinite(value.relativeAltM) ? value.relativeAltM : null;
        last = evaluateOrbitArrival(
          { latDeg: value.latDeg, lonDeg: value.lonDeg, relativeAltM },
          opts.center,
          opts.altitudeM,
          opts.radiusM,
          distance,
        );
        if (last.reached) return { status: 'arrived', check: last, modeName };
      }
    } catch {
      // Telemetry gaps are retried until the deadline.
    }
    if (Date.now() >= deadline) return { status: 'timeout', check: last };
    const until = Date.now() + ARRIVAL_POLL_MS;
    while (Date.now() < until) {
      if (opts.cancelled()) return { status: 'cancelled' };
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
}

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
  // The arrival wait runs outside the shared `run`/`busy` lock so RTL, Land
  // and Pause stay usable while the aircraft is in transit.
  const [transit, setTransit] = useState<{ phase: 'idle' | 'sending' | 'waiting' | 'activating' | 'stopping'; error: string; note: string }>({
    phase: 'idle',
    error: '',
    note: '',
  });
  // Each Start run owns a monotonically increasing operation id; stale async
  // completions from an earlier run can never overwrite newer transit state.
  const transitOpRef = React.useRef<{ id: number; cancelled: boolean; enteredGuided: boolean } | null>(null);
  const opSeqRef = React.useRef(0);
  const invalidateTransitOp = () => {
    opSeqRef.current += 1;
    if (transitOpRef.current) transitOpRef.current.cancelled = true;
    transitOpRef.current = null;
  };

  const prevSessionKeyRef = React.useRef<string | null>(sessionKey);
  React.useEffect(() => {
    if (prevSessionKeyRef.current !== sessionKey) {
      prevSessionKeyRef.current = sessionKey;
      invalidateTransitOp();
      setTransit({ phase: 'idle', error: '', note: '' });
      setOrbit({ radiusM: 30, altitudeM: 25, direction: 'cw' });
      setOrbitCenterSource('aircraft');
      setOrbitCenterManual({ latDeg: NaN, lonDeg: NaN });
    }
  }, [sessionKey]);
  React.useEffect(() => () => invalidateTransitOp(), []);
  React.useEffect(() => {
    if (transit.phase === 'idle' || transit.phase === 'stopping' || !liveModeName) return;
    const op = transitOpRef.current;
    if (!op) return;
    if (liveModeName === 'GUIDED') {
      op.enteredGuided = true;
      return;
    }
    if (liveModeName === 'CIRCLE') return;
    // Always abort on failsafe/return/land transitions even before GUIDED is
    // confirmed, and on any mode change away from GUIDED after it was entered.
    if (ABORT_MODES.has(liveModeName) || op.enteredGuided) {
      op.cancelled = true;
      const reason = op.enteredGuided
        ? `mode changed to ${liveModeName} after entering GUIDED`
        : `aircraft entered ${liveModeName} before GUIDED was confirmed`;
      if (opSeqRef.current === op.id) {
        setTransit({
          phase: 'idle',
          error: '',
          note: `Orbit start stopped: ${reason}, before CIRCLE was requested. The aircraft is under ${liveModeName}; flight controls remain with the operator.`,
        });
      }
    }
  }, [liveModeName, transit.phase]);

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
  const orbitModes = flightModeOptions({
    firmwareFamily: controller?.identity.firmwareFamily,
    mavType: controller?.identity.mavType,
    currentMode: liveModeName,
  }).map((o) => o.name);
  const syncedOrbit = (snap?.parameters ?? {}) as Fields;
  // ArduPilot 4.7 uses CIRCLE_RADIUS_M (metres); older firmware CIRCLE_RADIUS (cm).
  const orbitConditions = readOrbitParamConditions(syncedOrbit);
  const configuredRadius = orbitConditions.radiusM;
  const configuredRate = orbitConditions.rate;
  const configuredRadiusParam = orbitConditions.radiusParam;
  // Radius limits come from the firmware radius parameter's metadata
  // (ArduCopter 4.7.3 caps CIRCLE_RADIUS_M at 2000 m), not a UI constant.
  const orbitLimits = orbitLimitsFor(configuredRadiusParam);
  const validation = validateOrbitPlan(plan, orbitLimits);
  const preview = describeOrbitPreview(plan, orbitLimits);
  const circleOptions =
    typeof syncedOrbit.CIRCLE_OPTIONS === 'number' && Number.isFinite(syncedOrbit.CIRCLE_OPTIONS)
      ? syncedOrbit.CIRCLE_OPTIONS
      : null;
  const eligibility = orbitExecutionEligible(controller?.identity.firmwareFamily, controller?.identity.mavType);
  const paramBlockers = eligibility.eligible ? orbitParamBlockers(orbitConditions, plan) : [];
  const arenaModeBlockers = [
    ...(eligibility.eligible ? [] : [eligibility.reason ?? 'Orbit execution is not supported for this vehicle.']),
    ...(!orbitModes.includes('CIRCLE') || !orbitModes.includes('GUIDED')
      ? ['The modes list for this firmware does not include both GUIDED and CIRCLE.']
      : []),
  ];
  const executionBlockers = [...arenaModeBlockers, ...paramBlockers];
  const canOrbit =
    validation.valid &&
    armed === true &&
    !!fix &&
    Number.isFinite(center.latDeg) &&
    Number.isFinite(center.lonDeg) &&
    executionBlockers.length === 0;
  const aircraftDistFromCenter =
    aircraftPos && Number.isFinite(center.latDeg) && Number.isFinite(center.lonDeg)
      ? distance(aircraftPos, center)
      : null;

  const verifyControllerFresh = async () => {
    await verifyFreshController();
  };

  const actualModeName = async (): Promise<string | null> => {
    try {
      const snapshot = await gcsApi.telemetry(id!);
      const mode = snapshot?.flight?.modeName;
      return typeof mode === 'string' && mode ? mode : null;
    } catch {
      return null;
    }
  };

  const startOrbit = async () => {
    if (transit.phase !== 'idle') return;
    if (
      !confirm(
        `Start orbit · ${id}\nCentre (${orbitCenterSource}): ${plan.center.latDeg.toFixed(6)}, ${plan.center.lonDeg.toFixed(6)}\nTarget altitude ${orbit.altitudeM} m above home (controller ${configuredRadiusParam}=${configuredRadius ?? 'unknown'}, CIRCLE_RATE=${configuredRate ?? 'unknown'})\nSend Go To to the centre, wait for arrival, then request CIRCLE mode?`,
      )
    )
      return;
    const op = { id: ++opSeqRef.current, cancelled: false, enteredGuided: liveModeName === 'GUIDED' };
    transitOpRef.current = op;
    const isCurrent = () => opSeqRef.current === op.id;
    const alive = () => isCurrent() && !op.cancelled;
    const setCurrent = (next: { phase: 'sending' | 'waiting' | 'activating'; note: string }) => {
      if (isCurrent()) setTransit({ ...next, error: '' });
    };
    const finish = (note: string, error = '') => {
      if (!isCurrent()) return;
      if (transitOpRef.current === op) transitOpRef.current = null;
      setTransit({ phase: 'idle', error, note });
    };
    try {
      setCurrent({ phase: 'sending', note: 'Verifying controller and sending Go To to the orbit centre…' });
      await verifyControllerFresh();
      if (!alive()) return;
      const gotoResult: unknown = await vehicle(id, 'flight/goto', {
        latDeg: plan.center.latDeg,
        lonDeg: plan.center.lonDeg,
        altM: orbit.altitudeM,
        auth,
      });
      if (gotoResult && typeof gotoResult === 'object' && 'accepted' in gotoResult && gotoResult.accepted === false) {
        const reason =
          ('message' in gotoResult && gotoResult.message ? String(gotoResult.message) : '') ||
          ('resultName' in gotoResult && gotoResult.resultName ? String(gotoResult.resultName) : 'unknown reason');
        if (isCurrent()) finish('', `Go To to the orbit centre was rejected (${reason}); CIRCLE was not requested.`);
        return;
      }
      if (!alive()) return;
      setCurrent({
        phase: 'waiting',
        note: `Waiting for the aircraft to reach the orbit centre (horizontal and altitude within tolerance, up to ${ARRIVAL_TIMEOUT_MS / 1000} s). Flight controls stay available. "Cancel orbit start" stops waiting and leaves the aircraft in GUIDED at the Go To target; "Stop movement" leaves GUIDED for LOITER.`,
      });
      const outcome = await waitForOrbitArrival({
        id: id!,
        center: plan.center,
        altitudeM: orbit.altitudeM,
        radiusM: orbit.radiusM,
        onMode: (modeName) => {
          if (modeName === 'GUIDED') op.enteredGuided = true;
        },
        hasEnteredGuided: () => op.enteredGuided,
        cancelled: () => !alive(),
      });
      if (!isCurrent()) return;
      if (outcome.status === 'cancelled') return;
      if (outcome.status === 'mode-abort') {
        finish(
          `Orbit start stopped: aircraft transitioned to ${outcome.modeName} before CIRCLE was requested. Flight controls remain with the operator.`,
        );
        return;
      }
      if (outcome.status === 'timeout') {
        const detail = outcome.check
          ? ` Last position: ${outcome.check.horizontalM.toFixed(0)} m from centre${outcome.check.verticalM !== null ? `, ${outcome.check.verticalM.toFixed(0)} m off altitude` : ', altitude unknown'}.`
          : ' No fresh position telemetry.';
        const actual = await actualModeName();
        throw Error(
          `Aircraft did not reach the orbit centre within ${ARRIVAL_TIMEOUT_MS / 1000} s; CIRCLE mode was not requested. Aircraft remains in ${actual ?? 'its current mode'} at the Go To target.${detail}`,
        );
      }
      if (!alive()) return;
      setCurrent({
        phase: 'activating',
        note: 'Aircraft arrived. Revalidating controller, GUIDED mode, and orbit parameters before requesting CIRCLE.',
      });
      // Revalidate the controller identity, live GUIDED mode, and synced orbit parameters after arrival.
      await verifyControllerFresh();
      const freshSnapshot = await gcsApi.telemetry(id!);
      const freshMode =
        typeof freshSnapshot?.flight?.modeName === 'string' && freshSnapshot.flight.modeName
          ? freshSnapshot.flight.modeName
          : null;
      if (freshMode === 'GUIDED') op.enteredGuided = true;
      if (!op.enteredGuided || freshMode !== 'GUIDED') {
        if (isCurrent())
          finish(
            '',
            `GUIDED mode was not confirmed before CIRCLE transition (actual mode: ${freshMode ?? 'unknown'}); CIRCLE was not requested.`,
          );
        return;
      }
      const freshBlockers = orbitParamBlockers(
        readOrbitParamConditions((freshSnapshot?.parameters ?? {}) as Fields),
        plan,
      );
      if (freshBlockers.length) {
        if (isCurrent()) finish('', `Orbit parameters changed during transit; CIRCLE was not requested. ${freshBlockers.join(' ')}`);
        return;
      }
      if (!alive()) return;
      // The CIRCLE command is now transmitted: no cancellation is offered.
      // Reconcile the aircraft's actual mode afterwards instead of trusting
      // the command acknowledgement alone.
      let modeResult: string;
      try {
        modeResult = await requestModeChange('CIRCLE');
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const actual = await actualModeName();
        if (isCurrent())
          finish(
            '',
            `Aircraft reached the orbit centre, but CIRCLE mode could not be set (${msg}). Actual mode: ${actual ?? 'unknown'}. Set CIRCLE mode manually once positioned.`,
          );
        return;
      }
      const actual = await actualModeName();
      finish(
        `${typeof modeResult === 'string' && modeResult ? modeResult + ' ' : ''}Reconciled aircraft mode: ${actual ?? 'not yet reported'}.`,
      );
    } catch (err) {
      if (isCurrent()) finish('', err instanceof Error ? err.message : String(err));
    } finally {
      if (transitOpRef.current === op) transitOpRef.current = null;
    }
  };

  const canCancelTransit = transit.phase === 'sending' || transit.phase === 'waiting';

  const cancelTransit = () => {
    if (!canCancelTransit) return;
    invalidateTransitOp();
    setTransit({
      phase: 'idle',
      error: '',
      note: 'Orbit start cancelled while in transit: CIRCLE will not be requested, and no stop command was sent. The aircraft remains in GUIDED toward the Go To target; use Stop movement or the flight controls to change that.',
    });
  };

  const stopMovement = async () => {
    if (!canCancelTransit) return;
    if (!confirm(`Stop movement · ${id}\nCancel the orbit start and request LOITER mode?`)) return;
    invalidateTransitOp();
    const stopOpId = ++opSeqRef.current;
    const isCurrentStop = () => opSeqRef.current === stopOpId;
    setTransit({ phase: 'stopping', error: '', note: 'Orbit start cancelled. Waiting for LOITER confirmation…' });
    try {
      await verifyControllerFresh();
      const result = await requestModeChange('LOITER');
      const actual = await actualModeName();
      if (isCurrentStop()) {
        setTransit({
          phase: 'idle',
          error: '',
          note: `${typeof result === 'string' && result ? result + ' ' : ''}Reconciled aircraft mode: ${actual ?? 'not yet reported'}.`,
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const actual = await actualModeName();
      if (isCurrentStop()) {
        setTransit({
          phase: 'idle',
          error: `Orbit start cancelled, but LOITER mode request failed (${msg}). Actual mode: ${actual ?? 'unknown'}; use the flight controls.`,
          note: '',
        });
      }
    }
  };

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
          Synced orbit params: {configuredRadiusParam ?? 'CIRCLE_RADIUS_M/CIRCLE_RADIUS'}{' '}
          {configuredRadius !== null ? `${configuredRadius.toFixed(1)} m` : '—'} · CIRCLE_RATE {configuredRate ?? '—'} ·
          CIRCLE_OPTIONS {circleOptions ?? '—'}
          {armed === true && ' (disarm to change parameters)'}
        </p>
      )}
      {controller?.identity.firmwareFamily === 'ardupilot' && executionBlockers.length > 0 && (
        <ul className="warning">
          {executionBlockers.map((b) => (
            <li key={b}>{b}</li>
          ))}
        </ul>
      )}
      {transit.note && <p role="status">{transit.note}</p>}
      {transit.error && <p role="alert">{transit.error}</p>}
      {controller?.identity.firmwareFamily === 'ardupilot' && (
        <button
          disabled={
            !ready ||
            busy ||
            armed !== false ||
            transit.phase !== 'idle' ||
            !validation.valid ||
            (configuredRadius === null && configuredRate === null && circleOptions === null)
          }
          onClick={() =>
            run(async () => {
              const rate = circleRateForDirection(configuredRate, orbit.direction);
              const changed: string[] = [];
              if (configuredRadiusParam !== null && configuredRadius !== null) {
                const raw = circleRadiusRawFromMeters(configuredRadiusParam, orbit.radiusM);
                await gcsApi.setParameter(id!, configuredRadiusParam, raw);
                changed.push(
                  configuredRadiusParam === 'CIRCLE_RADIUS_M'
                    ? `CIRCLE_RADIUS_M=${raw} m`
                    : `CIRCLE_RADIUS=${raw} cm (${orbit.radiusM} m)`,
                );
              }
              if (rate !== null) {
                await gcsApi.setParameter(id!, 'CIRCLE_RATE', rate);
                changed.push(`CIRCLE_RATE=${rate}`);
              }
              if (circleOptions !== null && !circleStartsAtCenter(circleOptions)) {
                const next = (Math.trunc(circleOptions) | CIRCLE_OPTIONS_INIT_AT_CENTER) >>> 0;
                await gcsApi.setParameter(id!, 'CIRCLE_OPTIONS', next);
                changed.push(`CIRCLE_OPTIONS=${next} (bit 2 set: start at centre)`);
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
      <button disabled={!ready || busy || flightCommands !== true || !canOrbit || transit.phase !== 'idle'} onClick={startOrbit}>
        Start orbit (ArduPilot)
      </button>
      {canCancelTransit && (
        <button onClick={cancelTransit}>Cancel orbit start (leave aircraft in GUIDED)</button>
      )}
      {canCancelTransit && (
        <button onClick={stopMovement}>Stop movement (LOITER)</button>
      )}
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
