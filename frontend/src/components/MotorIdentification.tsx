import type { Fields } from '../contracts.ts';
import React, { useState } from 'react';
import { auth, download, vehicle, useTask } from './Tools.tsx';
import { reviewRotors } from '../planning/rotorEvidence.ts';
import { evaluateMotorDirection, type RotorDirection } from '../planning/motorDirection.ts';

export function MotorIdentification({ id, enabled, review }: { id: string; enabled: boolean; review: any }) {
  const [plan, load] = useState<Fields | null>(null),
    [pulses, record] = useState<Fields>({}),
    [evidence, setEvidence] = useState<Fields | null>(null);
  const [manualObs, setManualObs] = useState<Record<number, RotorDirection | undefined>>({});
  const [escConvention, setEscConvention] = useState<'positive-is-cw' | 'positive-is-ccw' | null>(null);
  const [secured, secure] = useState(false),
    [calibrated, calibrate] = useState(false);
  const { run, busy, feedback } = useTask();
  const ready = enabled && !busy;
  const complete = plan?.rows.every((r: any) => pulses[r.motor]?.match);
  const stop = Object.values(pulses).some((p) => p && !p.match);
  const arm = () =>
    run(async () => {
      load(null);
      record({});
      setEvidence(null);
      setManualObs({});
      secure(false);
      calibrate(false);
      const next = await vehicle(id, 'setup/motor-identification');
      for (const msgId of [36, 291, 11030])
        await vehicle(id, 'telemetry/rate', { msgId, hz: msgId === 36 ? 10 : 5 });
      load(next);
      return 'Output stream requested. Confirm stable telemetry before testing.';
    });
  const pulse = (row: Fields) =>
    run(async () => {
      if (
        !ready ||
        !secured ||
        stop ||
        !window.confirm(
          'Motor ' +
            row.motor +
            ' on ' +
            id +
            ' · test slot ' +
            row.test +
            ' · one 5% pulse for 1 second. Confirm all propellers are removed, the airframe is restrained and everyone is clear.',
        )
      )
        return;
      setEvidence(null);
      calibrate(false);
      secure(false);
      record((old) => ({ ...old, [row.motor]: undefined }));
      let result;
      try {
        if (!plan) throw Error('Refresh motor identification before testing.');
        result = await vehicle(id, 'setup/motor-identification', {
          revision: plan.revision,
          motor: row.motor,
          secured: true,
          propellersRemoved: true,
          auth,
        });
      } catch (e) {
        load(null);
        throw e;
      }
      record((old) => ({ ...old, [row.motor]: result }));
      if (!result.match) throw Error('Unexpected responding output. Stop and check the motor assignments.');
    });
  return (
    <section>
      <h4>Automatic output and rotation check</h4>
      <p>
        Start with the aircraft disarmed. This requests additional telemetry. Motor commands require bench and
        flight control permissions. Each pulse needs separate confirmation.
      </p>
      <button disabled={!ready} onClick={arm}>
        {plan ? 'Reset test' : 'Read layout and request feedback'}
      </button>
      {feedback}
      {plan && (
        <>
          <p>
            Output changes confirm the controller signal. ESC forward and reverse are relative to the ESC. Physical
            position and direction require separate signed shaft measurements.
          </p>
          <label>
            <input
              type="checkbox"
              checked={secured}
              disabled={!ready || stop}
              onChange={(e) => secure(e.target.checked)}
            />{' '}
            All propellers removed, vehicle secured, area clear
          </label>
          <div>
            ESC signed-RPM sign convention (state it from the ESC documentation; without it ESC sign is not
            interpreted):{' '}
            <select
              value={escConvention ?? ''}
              onChange={(e) =>
                setEscConvention(e.target.value === '' ? null : (e.target.value as 'positive-is-cw' | 'positive-is-ccw'))
              }
            >
              <option value="">not stated</option>
              <option value="positive-is-cw">positive = CW from above</option>
              <option value="positive-is-ccw">positive = CCW from above</option>
            </select>
          </div>
          <table>
            <thead>
              <tr>
                <th>Rotor</th>
                <th>Expected</th>
                <th>Observed output</th>
                <th>Physical feedback</th>
                <th>Test</th>
              </tr>
            </thead>
            <tbody>
              {plan.rows.map((r: any) => {
                const p = pulses[r.motor],
                  o = evidence?.find((x: Fields) => x.motor === r.motor);
                return (
                  <tr key={r.motor}>
                    <td>
                      {r.motor} · {r.position}
                    </td>
                    <td>
                      {r.name} · {r.direction ?? 'Unknown'}
                    </td>
                    <td>
                      {p
                        ? 'CH' +
                          p.channel +
                          ' · ' +
                          p.idleUs +
                          ' → ' +
                          p.peakUs +
                          ' → ' +
                          p.idleUs +
                          ' µs' +
                          (p.match ? '' : ' · MISMATCH')
                        : 'Pending'}
                      {p?.peakRpm != null && (
                        <div>
                          ESC {p.peakRpm} RPM{p.signedPeakRpm != null ? ` (signed ${p.signedPeakRpm})` : ''} ·{' '}
                          {p.escRotation ?? 'sign unknown'}
                        </div>
                      )}
                    </td>
                    <td>
                      {o
                        ? 'Rotor ' +
                          o.physical +
                          ' · ' +
                          o.direction +
                          ' · ' +
                          (o.directionMatches === null
                            ? 'expected direction unknown'
                            : o.directionMatches
                              ? 'direction matches'
                              : 'WRONG DIRECTION') +
                          (o.locationMatches ? '' : ' · WRONG POSITION')
                        : (() => {
                            const v = evaluateMotorDirection({
                              expected: r.direction === 'CW' || r.direction === 'CCW' ? r.direction : null,
                              escRpmSigned: p?.signedPeakRpm ?? null,
                              escSignConvention: escConvention,
                              manualConfirmed: manualObs[r.motor] ?? null,
                            });
                            return (
                              <span>
                                {v.verdict === 'match'
                                  ? 'direction matches'
                                  : v.verdict === 'mismatch'
                                    ? 'WRONG DIRECTION'
                                    : v.verdict === 'unverified'
                                      ? 'measured, expected unknown'
                                      : 'Unverified'}
                                {v.measured ? ` · measured ${v.measured} (${v.measuredSource})` : ''}
                                {v.manuallyConfirmed ? ` · observed ${v.manuallyConfirmed}` : ''}
                                <div className="text-slate-400">{v.reason}</div>
                              </span>
                            );
                          })()}
                      <div>
                        Observed:{' '}
                        {(['CW', 'CCW'] as const).map((d) => (
                          <label key={d}>
                            <input
                              type="radio"
                              name={`obs-${r.motor}`}
                              checked={manualObs[r.motor] === d}
                              onChange={() =>
                                setManualObs((old) => ({ ...old, [r.motor]: d }))
                              }
                            />{' '}
                            {d}{' '}
                          </label>
                        ))}
                        <label>
                          <input
                            type="radio"
                            name={`obs-${r.motor}`}
                            checked={manualObs[r.motor] === undefined}
                            onChange={() =>
                              setManualObs((old) => {
                                const next = { ...old };
                                delete next[r.motor];
                                return next;
                              })
                            }
                          />{' '}
                          not observed
                        </label>
                      </div>
                    </td>
                    <td>
                      <button disabled={!ready || !secured || stop} onClick={() => pulse(r)}>
                        Pulse {r.motor}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {complete && (
            <>
              <button
                onClick={() =>
                  download(
                    'output-check.json',
                    JSON.stringify({ id, plan, pulses, evidence, manualObs, escConvention }, null, 2),
                  )
                }
              >
                Export test record
              </button>
              <p>
                Import an independent multi-channel tachometer log. Align sensor numbers with the physical rotor
                labels, sample at 10 Hz or faster and use the same clock as the GCS. Header{' '}
                <code>{['unix_ms', ...plan.rows.map((r: any) => 'rpm' + r.motor)].join(',')}</code>.
              </p>
              <label>
                <input
                  type="checkbox"
                  checked={calibrated}
                  onChange={(e) => {
                    calibrate(e.target.checked);
                    setEvidence(null);
                  }}
                />{' '}
                Sensor positions confirmed. Positive RPM is clockwise viewed from above, negative is
                counterclockwise.
              </label>
              <input
                aria-label="Signed rotor log"
                type="file"
                accept=".csv"
                disabled={!ready || !calibrated}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
                  setEvidence(null);
                  run(async () => {
                    if (file.size > 2000000) throw Error('Choose a log under 2 MB.');
                    setEvidence(reviewRotors(plan, pulses, await file.text()));
                  });
                }}
              />
              {calibrated && evidence?.some((r: any) => !r.locationMatches) && (
                <button
                  disabled={!ready}
                  onClick={() =>
                    run(async () => {
                      if (
                        !confirm(
                          'Disconnect propulsion before reviewing the output reassignment. Verify each identified location first.',
                        )
                      )
                        return;
                      const current = await vehicle(id, 'setup/motor-identification');
                      if (current.revision !== plan.revision)
                        throw Error('Configuration changed. Repeat the checks.');
                      await review(
                        await vehicle(id, 'setup/motor-map', {
                          outputs: Object.fromEntries(plan.rows.map((r: any) => [r.name, r.fn])),
                          observations: evidence.map((r: any) => r.physical),
                        }),
                      );
                    })
                  }
                >
                  Review identified wiring
                </button>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
