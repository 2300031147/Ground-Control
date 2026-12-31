import { regionalFormat } from '../api/locale.ts';
import type { Fields, Setup } from '../contracts.ts';
import React, { useState } from 'react';
import { loadSetup } from '../api/gcsClient.ts';
import { endpoint, useRead, download, auth, vehicle, useTask } from './Tools.tsx';
import {
  gainSnapshot,
  compareGains,
  reviewedGains,
  loadAutoTuneSnapshot,
  saveAutoTuneSnapshot,
  clearAutoTuneSnapshot,
} from '../planning/gainReview.ts';
interface AutoTuneReviewProps {
  id: string;
  run: any;
  disabled: boolean;
  setData: (data: Setup) => void;
  data: Setup;
  review: any;
  canApply: boolean;
}

export function AutoTuneReview({ id, run, disabled, setData, data, review, canApply }: AutoTuneReviewProps) {
  const firstSeen = data.vehicle.firstSeenAtMs;
  const [restoredFromStorage] = useState(() => !!loadAutoTuneSnapshot(id, firstSeen));
  const [baseline, setBaseline] = useState(() => loadAutoTuneSnapshot(id, firstSeen));
  const [changes, setChanges] = useState<Fields | null>(null);
  const [candidate, record] = useState<Fields | null>(null);
  const { data: live, error } = useRead(endpoint(id, 'telemetry'), 1000);
  // Hydrate persisted backend AutoTune session on mount/reconnect so runs
  // survive browser storage clears and tab reloads (#044).
  React.useEffect(() => {
    let active = true;
    void vehicle(id, 'tuning/status')
      .then((res: Fields) => {
        if (!active || !res?.run || res.run.session !== firstSeen) return;
        setBaseline((prev: any) => {
          if (prev?.session?.runId === res.run.runId) return prev;
          const next = { ...(prev ?? { firstSeen, requested: true }), session: res.run };
          saveAutoTuneSnapshot(id, firstSeen, next);
          return next;
        });
      })
      .catch(() => undefined);
    return () => { active = false; };
  }, [id, firstSeen]);
  const flight = live?.flight;
  const start = useTask();
  const ack = live?.autoTuneAck;
  const [policy, selectPolicy] = useState('');
  const sent = baseline?.requested === true;
  const session = baseline?.session;
  const saveSession = (base: any, result: any) => {
    if (
      !result?.runId ||
      result.session !== base.firstSeen ||
      (base.session && base.session.runId !== result.runId)
    )
      throw Error('Unexpected tuning session. Check controller status.');
    const next = { ...base, session: result };
    saveAutoTuneSnapshot(id, base.firstSeen, next);
    setBaseline(next);
  };
  const follow = (action: any) =>
    start.run(async () => {
      if (!session || session.session !== data.vehicle.firstSeenAtMs) throw Error('Controller changed.');
      const accepting = action === 'accept';
      if (
        accepting &&
        !confirm(
          'Record acceptance of the displayed gains after a second readback? This does not write gains.',
        )
      )
        return;
      const result = await vehicle(id, 'tuning/' + action, {
        auth,
        firstSeenAtMs: baseline.firstSeen,
        pilotConfirmed: true,
        runId: session.runId,
        ...(accepting ? { review: session.review, confirmGains: true } : {}),
      });
      saveSession(baseline, result);
      if (accepting && result.phase === 'accepted')
        download(`${px ? 'px4' : 'ardupilot'}-gain-review.json`, JSON.stringify({ id, ...result }, null, 2));
      return result.phase === 'awaiting-disarm' ? 'The vehicle is waiting for the pilot to land and disarm.' : undefined;
    });
  const launch = () =>
    start.run(async () => {
      if (
        !baseline ||
        sent ||
        !flight?.armed ||
        flight.landedState !== 2 ||
        baseline.firstSeen !== data.vehicle.firstSeenAtMs
      )
        throw Error('Check aircraft, baseline and airborne status.');
      if (
        !confirm(
          'Request in-flight AutoTune for ' +
            id +
            '? This deliberately moves the aircraft. Confirm stable hover, clear airspace, a qualified pilot on RC controls and a tested mode-switch override.',
        )
      )
        return;
      const next = { ...baseline, requested: true, requestedAt: Date.now() };
      saveAutoTuneSnapshot(id, baseline.firstSeen, next);
      setBaseline(next);
      const result = await vehicle(id, 'tuning/start', {
        auth,
        firstSeenAtMs: baseline.firstSeen,
        pilotConfirmed: true,
      });
      if (px) saveSession(next, result);
      else if (result?.runId) saveSession(next, { ...result, completionConfirmed: false });
      return result.message;
    });
  const messages =
    live?.recentStatusTexts
      ?.filter((m: any) => m.receivedAtMs >= (baseline?.capturedAt ?? 0) && /auto.?tun/i.test(m.text))
      .slice(-5) ?? [];
  const px = data.vehicle.identity.firmwareFamily === 'px4';
  const copter = [2, 3, 4, 13, 14, 15, 29, 35].includes(data.vehicle.identity.mavType);
  const decide = (restore: any) =>
    run('Verifying current gains…', async () => {
      const fresh = await loadSetup(id, true);
      setData(fresh);
      const values = reviewedGains(baseline, candidate, gainSnapshot(id, fresh), restore);
      if (restore) await review(values);
      else {
        download(
          'accepted-gains.json',
          JSON.stringify(
            { id, session: baseline.key, acceptedAt: new Date().toISOString(), changes, values },
            null,
            2,
          ),
        );
        clearAutoTuneSnapshot(id, baseline.firstSeen);
        setBaseline(null);
        setChanges(null);
        record(null);
      }
    });
  const capture = () =>
    run('Reading controller gains…', async () => {
      setChanges(null);
      const data = await loadSetup(id, true);
      setData(data);
      const snapshot = {
        ...gainSnapshot(id, data),
        capturedAt: Date.now(),
        firstSeen: data.vehicle.firstSeenAtMs,
      };
      if (baseline) {
        setChanges(compareGains(baseline, snapshot));
        record(snapshot);
      } else {
        saveAutoTuneSnapshot(id, snapshot.firstSeen, snapshot);
        setBaseline(snapshot);
      }
    });
  return (
    <details open className="tuning-lab">
      <summary>AutoTune gain review</summary>
      <p role="status">
        {error || !flight
          ? 'Telemetry unavailable'
          : flight.modeName +
            ' · ' +
            (flight.armed === true ? 'Armed' : flight.armed === false ? 'Disarmed' : 'Arm state unknown')}
      </p>
      <strong>
        {!baseline
          ? '1 · Prepare'
          : !flight
            ? 'Waiting for telemetry'
            : flight.armed
              ? /auto.?tun/i.test(flight.modeName)
                ? '2 · Tuning mode active'
                : '2 · Monitor pilot-controlled run'
              : changes
                ? '4 · Review measured changes'
                : '3 · Compare after the run'}
      </strong>
      <ol>
        <li>Capture disarmed gains and check tuning axes. Review the aircraft procedure before flight.</li>
        <li>
          Pilot starts and controls tuning. Watch mode and controller messages. Mode alone cannot confirm
          completion.
        </li>
        <li>
          {px
            ? 'Check the firmware gain application setting before flight. MC_AT_APPLY is ' +
              (data.parameters.MC_AT_APPLY?.value ?? 'unavailable') +
              '.'
            : copter
              ? 'ArduCopter saves selected gains at disarm. Check the AutoTune switch or mode before disarming.'
              : 'Follow the aircraft firmware procedure for saving or discarding gains.'}
        </li>
        <li>
          After landing and disarming, compare gains. Accept records the current values locally. Restore opens a
          separate parameter review.
        </li>
      </ol>
      {px && copter && !baseline && data.parameters.MC_AT_APPLY && (
        <div>
          <label>
            Gain application
            <select value={policy} onChange={(e) => selectPolicy(e.target.value)}>
              <option value="">Keep firmware setting</option>
              <option value="0">Test only</option>
              <option value="1">Apply after disarm</option>
            </select>
          </label>
          <button
            disabled={!canApply || !policy}
            onClick={() => run('Reviewing gain policy…', () => review({ MC_AT_APPLY: Number(policy) }))}
          >
            Review policy
          </button>
        </div>
      )}
      {px && sent && ack && ack.receivedAtMs >= baseline.requestedAt && (
        <p role="status">
          Last firmware response · {new Date(ack.receivedAtMs).toLocaleTimeString(regionalFormat)} ·{' '}
          {['Accepted', 'Temporarily rejected', 'Denied', 'Unsupported', 'Failed', 'In progress', 'Cancelled'][
            ack.result
          ] ?? 'Result ' + ack.result}
          {ack.progress != null && (
            <>
              {' '}
              <progress max="100" value={ack.progress} /> {ack.progress}%
            </>
          )}
        </p>
      )}
      {baseline && copter && (
        <div>
          <p>
            One start request per baseline. Monitor the aircraft and use the pilot override to stop.
            Acknowledgement alone does not verify a successful tune.
          </p>
          <button
            disabled={
              sent ||
              start.busy ||
              !data.vehicle.identity.trusted ||
              flight?.armed !== true ||
              flight?.landedState !== 2 ||
              !!error
            }
            onClick={launch}
          >
            {sent ? 'Start requested · check firmware status' : 'Request in-flight AutoTune'}
          </button>
          {start.feedback}
        </div>
      )}
      {session && (
        <section className="tools">
          <strong role="status">
            {px ? 'PX4' : 'ArduPilot'} · {session.phase.replaceAll('-', ' ')}
            {px ? ` · ${session.progress ?? '—'}%` : ''}
          </strong>
          {!px && ['requested', 'running', 'awaiting-disarm'].includes(session.phase) && (
            <button disabled={start.busy || !!error} onClick={() => follow('poll')}>
              Check AutoTune mode and armed state
            </button>
          )}
          {px && session.phase === 'running' && (
            <>
              <p>
                Only while tuning is active, press about once per second. Each press resends the AutoTune command.
                Stop after any interruption or pilot override. Stopping requests does not stop tuning.
              </p>
              <button
                disabled={
                  start.busy ||
                  !!error ||
                  !flight?.armed ||
                  flight.landedState !== 2 ||
                  !['POSCTL', 'ALTCTL'].includes(flight.modeName)
                }
                onClick={() => follow('poll')}
              >
                Continue AutoTune and check progress
              </button>
            </>
          )}
          {(px
            ? ['complete', 'awaiting-disarm', 'running', 'review', 'interrupted', 'unknown']
            : ['requested', 'awaiting-disarm', 'running', 'review', 'interrupted']
          ).includes(session.phase) && (
            <button
              disabled={start.busy || disabled || !!error || flight?.armed !== false || flight.landedState !== 1}
              onClick={() => follow('verify')}
            >
              Verify {px ? 'PX4' : 'ArduPilot'} gains after disarm
            </button>
          )}
          {session.phase === 'test-only' && <p>Test only · no gain changes detected.</p>}
          {session.changes?.length > 0 && (
            <table>
              <thead>
                <tr>
                  <th>Gain</th>
                  <th>Before</th>
                  <th>Controller</th>
                </tr>
              </thead>
              <tbody>
                {session.changes.map((c: any) => (
                  <tr key={c.name}>
                    <td>{c.name}</td>
                    <td>{c.before}</td>
                    <td>{c.after}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {session.phase === 'review' && (
            <>
              <p>
                Review expires after 60 seconds. Verify again if expired.{' '}
                {px ? 'PX4 controls gain application.' : 'ArduPilot saves gains during the tune; acceptance only records review.'}
              </p>
              <button
                disabled={start.busy || disabled || !!error || flight?.armed !== false || flight.landedState !== 1}
                onClick={() => follow('accept')}
              >
                {px ? 'Recheck, accept and export PX4 gains' : 'Recheck and accept ArduPilot gains'}
              </button>
            </>
          )}
          {session.phase === 'accepted' && (
            <p>Backend acceptance recorded. Flight stability remains unverified.</p>
          )}
          {['interrupted', 'unknown'].includes(session.phase) && (
            <p role="alert">
              AutoTune status is {session.phase}. Completion is NOT confirmed — land, disarm, and verify gains before deciding.
            </p>
          )}
          {!px && session.phase === 'requested' && (
            <p>
              ArduPilot AutoTune start requested. Acknowledgement alone does not confirm tuning completed; monitor
              mode/status messages and compare gains after landing and disarming.
            </p>
          )}
        </section>
      )}
      {restoredFromStorage && baseline && (
        <p role="status">
          Baseline restored from browser storage for this vehicle session. Refresh telemetry and compare after
          disarming to confirm controller state.
        </p>
      )}
      {messages.map((m: any, i: number) => (
        <p key={i}>
          {new Date(m.receivedAtMs).toLocaleTimeString(regionalFormat)} · {m.text}
        </p>
      ))}
      <p>
        {baseline
          ? 'Baseline saved for ' +
            baseline.rows.length +
            ' gains (persisted for this vehicle session). After the pilot-controlled run, land and disarm before comparing.'
          : 'Capture a baseline while disarmed. Keep the same controller connected; baselines persist across reloads for this session.'}{' '}
        Both steps read parameters only.
      </p>
      <button className="btn-ghost" disabled={disabled || start.busy} onClick={capture}>
        {baseline ? 'Compare current gains' : 'Capture baseline'}
      </button>
      {baseline && (
        <button
          className="btn-ghost"
          disabled={disabled || start.busy}
          onClick={() => {
            clearAutoTuneSnapshot(id, baseline.firstSeen);
            setBaseline(null);
            setChanges(null);
          }}
        >
          Clear baseline
        </button>
      )}
      {changes &&
        (changes.length ? (
          <div>
            <table>
              <thead>
                <tr>
                  <th>Gain</th>
                  <th>Before</th>
                  <th>After</th>
                </tr>
              </thead>
              <tbody>
                {changes.map((p: any) => (
                  <tr key={p.name}>
                    <td>{p.name}</td>
                    <td>{p.before}</td>
                    <td>{p.after}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!(px && sent) && (
              <button disabled={disabled} onClick={() => decide(false)}>
                Accept current gains and export record
              </button>
            )}
            <button disabled={disabled || start.busy || !canApply} onClick={() => decide(true)}>
              Review restoring baseline
            </button>
          </div>
        ) : (
          <p>No baseline gains changed.</p>
        ))}
    </details>
  );
}
