import { regionalFormat } from '../api/locale.ts';
import type { Fields, Snapshot } from '../contracts.ts';
import { catalogFor } from '../planning/parameterChoices.ts';
import React, { useEffect, useState } from 'react';
import { receiverEvidence, fresh, detectSwitch, auxChoices, scaleReading, rcHealth } from '../planning/bench.ts';
import { download, fmt, useTask, vehicle } from './Tools.tsx';

interface BenchProps {
  setup: Fields;
  snap: Snapshot;
  id: string;
  apply: any;
  enabled: boolean;
}

export function Bench({ setup, snap, id, apply, enabled }: BenchProps) {
  const catalog = catalogFor(setup.vehicle.identity);
  const params = React.useMemo(
    () =>
      Object.fromEntries(
        Object.entries<Fields>(setup.parameters).map(([name, p]) => [
          name,
          catalog[name] ? { ...p, metadata: { ...catalog[name], ...p.metadata } } : p,
        ]),
      ),
    [setup.parameters, setup.vehicle.identity],
  );
  const px = setup.vehicle.identity.firmwareFamily === 'px4';
  const [frames, store] = useState<Fields[]>([]),
    [capture, setCapture] = useState<Fields[] | null>(null),
    [result, show] = useState<Fields | null>(null),
    [choice, choose] = useState(''),
    [meter, enter] = useState(''),
    [scale, setScale] = useState(''),
    [secured, secure] = useState(false);
  const [history, record] = useState<Fields[]>([]),
    [esc, setEsc] = useState<Fields>({});
  const { busy, feedback, run } = useTask();
  useEffect(() => {
    if (!enabled) {
      secure(false);
      setCapture(null);
      show(null);
      setEsc({});
      enter('');
    }
  }, [enabled]);
  useEffect(() => {
    if (snap?.vehicleKey !== id) return;
    store((old) => [...old, snap].slice(-20));
    const m = snap.rcChannels;
    if (capture && fresh(m))
      setCapture((old) => (old && old.at(-1)?.receivedAtMs !== m.receivedAtMs ? [...old, m].slice(-100) : old));
    const health = rcHealth(snap.systemHealth);
    record((old) => (old.at(-1)?.health === health ? old : [...old, { health, t: Date.now() }].slice(-8)));
  }, [snap, id]);
  const review = async (values: Fields) => {
    if (!enabled || !secured) throw Error('Confirm bench conditions first');
    await apply(await vehicle(id, 'settings/preview', { values }));
  };
  const scales = Object.keys(params).filter((k) =>
    /^(BATT\d*_(VOLT_MULT|AMP_PERVLT)|BAT\d+_(V_DIV|A_PER_V))$/.test(k),
  );
  const field = /AMP_PERVLT|A_PER_V/.test(scale) ? 'currentA' : 'voltageV';
  const index = Number(scale.match(/\d+/)?.[0] ?? 1) - 1;
  const pack = fresh(snap.batteries?.[index]);
  const disabled = busy || !enabled || !secured;
  const protocols = Object.values<Fields>(params).filter((p) =>
    /^(MOT_PWM_TYPE|Q_M_PWM_TYPE|PWM_(MAIN|AUX)_TIM\d+|DSHOT_CONFIG|SERVO_BLH_OTYPE)$/.test(p.name),
  );
  return (
    <section className="tools strip-card" style={{ display: 'block', padding: 18, flexShrink: 0 }}>
      <h2>Bench setup</h2>
      <label>
        <input
          type="checkbox"
          checked={secured}
          disabled={!enabled || busy}
          onChange={(e) => {
            secure(e.target.checked);
            setCapture(null);
            show(null);
          }}
        />{' '}
        Propellers removed, propulsion disconnected and aircraft secured
      </label>
      {!enabled && <p>Connect, trust, disarm and sync to enable changes. End any active calibration first.</p>}
      {feedback}
      <h3>Battery meter calibration</h3>
      <p>
        Use a calibrated external meter and a steady non-propulsion load. Confirm the battery ID matches the analog
        monitor. Check zero offset separately. Repeat the measurement after applying.
      </p>
      {!scales.length && <p>No analog battery scale parameters reported.</p>}
      <select
        aria-label="Monitor scale"
        value={scale}
        onChange={(e) => {
          setScale(e.target.value);
          enter('');
        }}
      >
        <option value="">Select voltage or current scale</option>
        {scales.map((k) => (
          <option key={k}>{k}</option>
        ))}
      </select>
      {scale && (
        <>
          <p>
            Battery ID {index} · reported {fmt(pack?.[field], 3)} {field === 'currentA' ? 'A' : 'V'} · scale{' '}
            {params[scale]?.value}
          </p>
          <label>
            Meter reading{' '}
            <input type="number" min="0" step="any" value={meter} onChange={(e) => enter(e.target.value)} />
          </label>
          <button
            disabled={disabled || !meter || !pack}
            onClick={() =>
              run(async () => {
                const { value } = scaleReading(frames, index, field, params[scale]!.value, meter);
                await review({ [scale]: value });
                enter('');
              })
            }
          >
            Review scale correction
          </button>
        </>
      )}
      <h3>Auxiliary switch</h3>
      <p>
        Keep sticks still. Start capture, then move one switch through its full travel. Pause at both ends for at
        least two seconds.
      </p>
      <button
        disabled={disabled}
        onClick={() => {
          setCapture([]);
          show(null);
          choose('');
        }}
      >
        {capture ? 'Restart' : 'Start'} capture
      </button>
      {capture && (
        <button
          disabled={disabled || capture.length < 6}
          onClick={() =>
            run(async () => {
              const found = detectSwitch(capture);
              if (!found || !capture.length) throw Error('No switch movement detected.');
              if (rcHealth(snap.systemHealth) === 'Fault') throw Error('Receiver fault. Restart after recovery.');
              if (!fresh(capture.at(-1)) || capture.at(-1)!.receivedAtMs - capture[0]!.receivedAtMs > 30000)
                throw Error('Capture expired. Restart.');
              show({ ...found, options: auxChoices(params, found.channel, px) });
              setCapture(null);
            })
          }
        >
          Identify switch · {capture.length} samples
        </button>
      )}
      {result && (
        <>
          <p>
            CH{result.channel} · {result.min}–{result.max} µs
          </p>
          {!result.options.length ? (
            <p>No unassigned functions available. Check firmware metadata.</p>
          ) : (
            <>
              <select aria-label="Switch function" value={choice} onChange={(e) => choose(e.target.value)}>
                <option value="">Select function</option>
                {result.options.map((o: any, i: number) => (
                  <option key={i} value={i}>
                    {o.label}
                  </option>
                ))}
              </select>
              <button
                disabled={disabled || choice === ''}
                onClick={() =>
                  run(async () => {
                    await review(result.options[choice].values);
                    show(null);
                  })
                }
              >
                Review mapping
              </button>
            </>
          )}
        </>
      )}
      <h3>Receiver health history</h3>
      <p>{receiverEvidence(history)}</p>
      <button
        disabled={!secured || !enabled}
        onClick={() => record([{ t: Date.now(), health: rcHealth(snap.systemHealth) }])}
      >
        Start new observation
      </button>
      <button
        disabled={!history.length}
        onClick={() =>
          download(
            'receiver-evidence.json',
            JSON.stringify(
              {
                id,
                firstSeenAtMs: setup.vehicle.firstSeenAtMs,
                observations: history,
                assessment: receiverEvidence(history),
                messages: snap.recentStatusTexts?.filter(
                  (m) => m.receivedAtMs >= history[0]!.t && /failsafe|radio|rc loss/i.test(m.text),
                ),
                parameters: Object.fromEntries(
                  Object.entries(params)
                    .filter(([key]) => /^(FS_|THR_FS|COM_RC_LOSS|NAV_RCL|RC_FAILS)/.test(key))
                    .map(([name, p]) => [name, p.value]),
                ),
              },
              null,
              2,
            ),
          )
        }
      >
        Export receiver report
      </button>
      <p>
        Controller-reported receiver status only. A signal interruption does not prove that the configured failsafe
        action executed.
      </p>
      {history.map((r, i) => (
        <span key={i}>
          {new Date(r.t).toLocaleTimeString(regionalFormat)} · {r.health}　
        </span>
      ))}
      {Object.entries(params)
        .filter(([k]) =>
          /^(FS_THR_ENABLE|FS_THR_VALUE|FS_TIMEOUT|COM_RC_LOSS_T|NAV_RCL_ACT|RC_FAILS_THR|THR_FAILSAFE|THR_FS_VALUE)$/.test(
            k,
          ),
        )
        .map(([k, p]) => (
          <p key={k}>
            {k} · {p.metadata?.enumValues?.[p.value] ?? p.value} {p.metadata?.units}
          </p>
        ))}
      <h3>ESC protocols and feedback</h3>
      <p>
        Confirm timer groups and ESC compatibility before changing protocols. RPM alone cannot confirm physical
        rotation direction.
      </p>
      {protocols.map((p) => (
        <p key={p.name}>
          {p.name} · {p.value}{' '}
          {p.metadata?.enumValues && !p.metadata.readOnly && (
            <select
              aria-label={p.name}
              value={esc[p.name] ?? ''}
              onChange={(e) => setEsc({ ...esc, [p.name]: e.target.value })}
            >
              <option value="">Keep current</option>
              {Object.entries<string>(p.metadata.enumValues).map(([n, title]) => (
                <option key={n} value={n}>
                  {title}
                </option>
              ))}
            </select>
          )}
        </p>
      ))}
      <button
        disabled={disabled || !Object.values(esc).some(Boolean)}
        onClick={() =>
          run(async () => {
            await review(
              Object.fromEntries(
                Object.entries(esc)
                  .filter(([, n]) => n !== '')
                  .map(([k, n]) => [k, Number(n)]),
              ),
            );
            setEsc({});
          })
        }
      >
        Review ESC protocols
      </button>
      <p>Only request additional data if the link has sufficient bandwidth.</p>
      <button
        disabled={disabled}
        onClick={() =>
          run(async () => {
            for (const msgId of px ? [290, 291] : [11030, 11031, 11032])
              await vehicle(id, 'telemetry/rate', { msgId, hz: 1 });
            return 'Requested ESC telemetry at 1 Hz. Check for fresh feedback below.';
          })
        }
      >
        Request ESC telemetry
      </button>
      {[...new Set([...Object.keys(snap.escInfo ?? {}), ...Object.keys(snap.escTelemetry ?? {})])].map((i) => {
        const m = snap.escTelemetry?.[i],
          v = fresh(m),
          info = fresh(snap.escInfo?.[i]);
        return (
          <p key={i}>
            ESC index {i} · {fmt(v?.rpm)} rpm{' '}
            {m?.sourceMessage === 'ESC_STATUS' && v?.rpm < 0 ? '(reverse reported)' : ''} ·{' '}
            {fmt(info?.temperatureC ?? v?.temperatureC)} °C · {fmt(v?.currentA)} A · {fmt(v?.voltageV)} V · faults{' '}
            {info?.failureFlags ?? '—'} · errors {info?.errors ?? '—'}
          </p>
        );
      })}
    </section>
  );
}
