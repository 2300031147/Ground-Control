import React, { useState } from 'react';
import { loadSetup } from '../api/gcsClient.js';
import { endpoint, useRead, download, auth, vehicle, useTask } from './Tools.jsx';
import { gainSnapshot, compareGains, reviewedGains } from '../planning/gainReview.js';
const snapshots = new Map();
export function AutoTuneReview({ id, run, disabled, setData, data, review, canApply }) {
  const [baseline, setBaseline] = useState(() => snapshots.get(id));
  const [changes, setChanges] = useState(null);
  const [candidate, record] = useState(null);
  const { data: live, error } = useRead(endpoint(id, 'telemetry'), 1000);
  const flight = live?.flight;
  const start = useTask();
  const ack = live?.autoTuneAck;
  const [policy, selectPolicy] = useState('');
  const sent = baseline?.requested === true;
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
      snapshots.set(id, next);
      setBaseline(next);
      const result = await vehicle(id, 'tuning/start', {
        auth,
        firstSeenAtMs: baseline.firstSeen,
        pilotConfirmed: true,
      });
      return result.message;
    });
  const messages =
    live?.recentStatusTexts
      ?.filter((m) => m.receivedAtMs >= (baseline?.capturedAt ?? 0) && /auto.?tun/i.test(m.text))
      .slice(-5) ?? [];
  const px = data.vehicle.identity.firmwareFamily === 'px4';
  const copter = [2, 3, 4, 13, 14, 15, 29, 35].includes(data.vehicle.identity.mavType);
  const decide = (restore) =>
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
        snapshots.delete(id);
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
        snapshots.set(id, snapshot);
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
          Last firmware response · {new Date(ack.receivedAtMs).toLocaleTimeString()} ·{' '}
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
            One request per baseline. Monitor the aircraft and use the pilot override to stop. Acknowledgement
            alone does not verify a successful tune.
          </p>
          <button
            disabled={
              sent ||
              start.busy ||
              !data.vehicle.identity.trusted ||
              flight?.armed !== true ||
              flight?.landedState !== 2 ||
              error
            }
            onClick={launch}
          >
            {sent ? 'Start requested · check firmware status' : 'Request in-flight AutoTune'}
          </button>
          {start.feedback}
        </div>
      )}
      {messages.map((m, i) => (
        <p key={i}>
          {new Date(m.receivedAtMs).toLocaleTimeString()} · {m.text}
        </p>
      ))}
      <p>
        {baseline
          ? 'Baseline saved for ' +
            baseline.rows.length +
            ' gains in this tab. After the pilot-controlled run, land and disarm before comparing.'
          : 'Capture a baseline while disarmed. Keep this tab open and the same controller connected.'}{' '}
        Both steps read parameters only.
      </p>
      <button className="btn-ghost" disabled={disabled} onClick={capture}>
        {baseline ? 'Compare current gains' : 'Capture baseline'}
      </button>
      {baseline && (
        <button
          className="btn-ghost"
          disabled={disabled}
          onClick={() => {
            snapshots.delete(id);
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
                {changes.map((p) => (
                  <tr key={p.name}>
                    <td>{p.name}</td>
                    <td>{p.before}</td>
                    <td>{p.after}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <button disabled={disabled} onClick={() => decide(false)}>
              Accept current gains and export record
            </button>
            <button disabled={disabled || !canApply} onClick={() => decide(true)}>
              Review restoring baseline
            </button>
          </div>
        ) : (
          <p>No baseline gains changed.</p>
        ))}
    </details>
  );
}
