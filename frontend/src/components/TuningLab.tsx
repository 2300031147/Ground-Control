import type { Fields } from '../contracts.ts';
import React, { useState, useEffect } from 'react';
import { groups, tracking } from '../planning/tuning.ts';
import { endpoint, useRead, download, fmt } from './Tools.tsx';

function Trace({ id, axis, rate }: { id: string; axis: any; rate: any }) {
  const [paused, pause] = useState(false),
    [rows, store] = useState<Fields[]>([]),
    [since, reset] = useState(Date.now);
  const { data, error } = useRead(paused ? null : endpoint(id, 'tuning'), 250);
  useEffect(() => {
    if (!data) return;
    store((old) =>
      [...old, ...data.rows.filter((r: any) => r.t >= since && r.seq > (old.at(-1)?.seq ?? 0))].slice(-1200),
    );
  }, [data, since]);
  const series = rows.map((r) => tracking(r, axis, rate)).filter((s) => s !== null),
    paired = series.filter((s) => s.error !== null);
  const peak = Math.max(1, ...series.flatMap((s) => [Math.abs(s.actual), Math.abs(s.target)]));
  const first = series[0]?.t ?? 0,
    span = Math.max(1, (series.at(-1)?.t ?? 0) - first);
  const latest =
    paused || (!error && data?.rows?.length && Date.now() - data.rows.at(-1).t <= 1000) ? series.at(-1) : null;
  const unit = rate ? '°/s' : '°';
  function path(key: 'actual' | 'target' | 'error') {
    let last: number | null = null;
    return series
      .map((s) => {
        const join = last !== null && s.t - last < 500;
        last = s[key] === null ? null : s.t;
        return last === null
          ? ''
          : (join ? 'L' : 'M') + ((s.t - first) / span) * 600 + ',' + (75 - (s[key] / peak) * 68);
      })
      .join(' ');
  }
  return (
    <div>
      <p>
        <span style={{ color: '#56acff' }}>Measured {fmt(latest?.actual)}</span> ·{' '}
        <span style={{ color: '#36cc96' }}>Target {fmt(latest?.target)}</span> {unit} · {fmt(span / 1000, 1)} s · ±
        {fmt(peak, 1)} {unit}
      </p>
      <svg
        viewBox="0 0 600 150"
        style={{ background: '#101826', width: '100%', maxHeight: 170 }}
        aria-label={axis + ' tracking'}
      >
        <path stroke="#586272" d="M0 75H600" />
        <path stroke="#56acff" fill="none" strokeWidth="2" d={path('actual')} />
        <path stroke="#36cc96" fill="none" strokeWidth="2" d={path('target')} />
      </svg>
      <p>
        {error ||
          (!paused && (!data?.rows?.length || Date.now() - data.rows.at(-1).t > 1000)
            ? 'Waiting for fresh ATTITUDE'
            : paused
              ? 'Paused'
              : 'Recording')}{' '}
        ·{' '}
        {paired.length
          ? paired.length +
            ' pairs · RMS ' +
            fmt(Math.sqrt(paired.reduce((s, r) => s + r.error ** 2, 0) / paired.length)) +
            ' · peak error ' +
            fmt(Math.max(...paired.map((s) => Math.abs(s.error!)))) +
            unit
          : 'No aligned ATTITUDE_TARGET for this axis'}
      </p>
      <button onClick={() => pause(!paused)}>{paused ? 'Resume' : 'Pause'}</button>
      <button
        onClick={() => {
          store([]);
          reset(Date.now());
        }}
      >
        Reset plot
      </button>
      <button
        disabled={!series.length}
        onClick={() =>
          download(
            axis + (rate ? '-rate' : '-angle') + '.csv',
            [
              'time_ms,measured_' + (rate ? 'deg_s' : 'deg') + ',target,error',
              ...series.map((s) => [s.t, s.actual, s.target, s.error].join(',')),
            ].join('\n'),
          )
        }
      >
        Export CSV
      </button>
    </div>
  );
}
interface TuningLabProps {
  params: Fields[];
  id: string;
  review: any;
  busy: boolean;
}

export function TuningLab({ params, id, review, busy }: TuningLabProps) {
  const sets = groups(params),
    [choice, pick] = useState(''),
    [axis, select] = useState('roll'),
    [rate, mode] = useState(true),
    [changes, stage] = useState<Fields>({});
  const selected = sets[choice] ? choice : Object.keys(sets)[0];
  const entries = Object.entries(changes);
  const invalid = entries.some(
    ([k, v]) => v === '' || !Number.isFinite(Number(v)) || !params.some((p) => p.name === k),
  );
  return (
    <details className="tuning-lab" open>
      <summary>Advanced tuning · {entries.length} staged</summary>
      <div className="tuning-body">
        <div>
          <select
            aria-label="Gain group"
            value={selected ?? ''}
            onChange={(e) => {
              const k = e.target.value;
              pick(k);
              select(/PIT|PTCH|_PR|FW_P$/.test(k) ? 'pitch' : /YAW|_YR|FW_Y$/.test(k) ? 'yaw' : 'roll');
              mode(!/ANG_|MC_(ROLL|PITCH|YAW)$/.test(k));
            }}
          >
            {Object.keys(sets)
              .sort()
              .map((k) => (
                <option key={k}>{k}</option>
              ))}
          </select>
          {!selected && <p>Sync parameters to see supported gain groups.</p>}
          {sets[selected!]?.map((p) => (
            <label key={p.name} title={p.metadata?.description}>
              {p.name} · {p.value} {p.metadata?.units}
              <input
                type="number"
                step="any"
                aria-label={p.name}
                disabled={busy || p.metadata?.readOnly}
                value={changes[p.name] ?? p.value}
                onChange={(e) => {
                  const copy = { ...changes };
                  if (e.target.value !== '' && Number(e.target.value) === p.value) delete copy[p.name];
                  else copy[p.name] = e.target.value;
                  stage(copy);
                }}
              />
            </label>
          ))}
          <button
            disabled={!entries.length || invalid || busy}
            onClick={() => review(Object.fromEntries(entries.map(([k, v]) => [k, Number(v)])))}
          >
            Review gains
          </button>
          <button onClick={() => stage({})}>Discard staged</button>
        </div>
        <div>
          <select aria-label="Tracking axis" value={axis} onChange={(e) => select(e.target.value)}>
            {['roll', 'pitch', 'yaw'].map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
          <select
            aria-label="Tracking mode"
            value={rate ? 'rate' : 'angle'}
            onChange={(e) => mode(e.target.value === 'rate')}
          >
            <option value="rate">Body rate</option>
            <option value="angle">Attitude</option>
          </select>
          <small>
            Uses incoming telemetry. For missing targets check message 83 and attitude message 30 under Stream
            rates.
          </small>
          <Trace id={id} axis={axis} rate={rate} />
        </div>
      </div>
    </details>
  );
}
