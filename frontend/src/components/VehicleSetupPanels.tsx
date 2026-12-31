import React, { useMemo, useState } from 'react';
import { deriveMotorGeometry } from '../planning/motorGeometries';
import { reversibleMotorGuidance } from '../planning/reversibleMotors';
import { parseServoOutputs, validateServoOutputs, isMotorFunctionId } from '../planning/servoConfig';
import { listBatteryMonitors } from '../planning/multiBattery';
import { detectEscProtocol, escCalibrationGuidance } from '../planning/escConfig';
import { evaluateHelicopterSetup } from '../planning/helicopterSetup';
import { evaluateSubmarineSetup } from '../planning/submarineSetup';
import { evaluateFixedWingSurfaces } from '../planning/fixedWingSurfaces';
import { evaluateVtolSetup } from '../planning/vtolSetup';
import { OsdEditorPanel } from './OsdEditorPanel';
import { LuaScriptsPanel } from './LuaScriptsPanel';
import { apiFetch, getActiveActor } from '../api/gcsClient';
import type { OsdGridSize, OsdPositionCodec } from '../planning/osdLayout';

type Params = Readonly<Record<string, number | undefined>>;

/**
 * Vehicle setup summaries derived from parameters the controller actually
 * reported (tasks 028-038, 041, 042). Nothing here invents values: absent
 * evidence is shown as such. Editable rows exist only for parameters the
 * controller reported, and writes go through the caller's existing
 * preview/confirm/readback save path. The Lua section embeds the MAVFTP
 * script panel (task 042) when a vehicle key is supplied; destructive
 * script operations stay confirmation-gated there and in the backend.
 */
function ParamEditor({
  title,
  names,
  params,
  onSave,
}: {
  title: string;
  names: readonly string[];
  params: Params;
  onSave?: (values: Record<string, number>) => void;
}) {
  const [draft, setDraft] = useState<Record<string, string>>(() =>
    Object.fromEntries(names.map((n) => [n, String(params[n] ?? '')])),
  );
  const [note, setNote] = useState('');
  if (!names.length) return null;
  const changed: Record<string, number> = {};
  let invalid = false;
  for (const n of names) {
    const text = draft[n] ?? '';
    if (text.trim() === '') continue;
    const value = Number(text);
    if (!Number.isFinite(value)) invalid = true;
    else if (value !== params[n]) changed[n] = value;
  }
  return (
    <div className="mt-2">
      <div className="text-[11px] font-semibold text-slate-200">{title}</div>
      <div className="mt-1 flex flex-wrap gap-2">
        {names.map((n) => (
          <label key={n} className="text-[11px] text-slate-400">
            {n}
            <input
              aria-label={n}
              type="number"
              step="any"
              className="ml-1 w-24 rounded border border-slate-700 bg-slate-800 px-1 py-0.5 text-slate-200"
              value={draft[n] ?? ''}
              disabled={!onSave}
              onChange={(e) => setDraft((d) => ({ ...d, [n]: e.target.value }))}
            />
          </label>
        ))}
      </div>
      {onSave ? (
        <button
          type="button"
          className="mt-1 rounded border border-slate-600 px-2 py-0.5 text-[11px] text-slate-200"
          disabled={invalid || Object.keys(changed).length === 0}
          onClick={() => {
            onSave(changed);
            setNote(`Submitted ${Object.keys(changed).length} change(s) for confirmation.`);
          }}
        >
          Apply {Object.keys(changed).length} change(s)
        </button>
      ) : (
        <div className="mt-0.5 text-[11px] text-slate-500">Values shown from reported parameters; edit them in the parameter workspace.</div>
      )}
      {invalid && <span className="ml-2 text-[11px] text-rose-300">Enter numeric values.</span>}
      {note && <span className="ml-2 text-[11px] text-slate-400">{note}</span>}
    </div>
  );
}

const presentNames = (params: Params, names: readonly string[]) =>
  names.filter((n) => typeof params[n] === 'number');

const matchingNames = (params: Params, re: RegExp) =>
  Object.keys(params)
    .filter((n) => re.test(n) && typeof params[n] === 'number')
    .sort();

const uniqueNames = (...lists: ReadonlyArray<readonly string[]>) => {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const list of lists) {
    for (const n of list) {
      if (!seen.has(n)) {
        seen.add(n);
        out.push(n);
      }
    }
  }
  return out;
};

const HELI_CLASS_LABELS: Record<number, string> = { 6: 'Heli', 11: 'Heli_Dual', 13: 'HeliQuad' };

function WizardStep({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mt-1.5 rounded border border-slate-700/50 bg-slate-800/30 p-2">
      <div className="text-[11px] font-semibold text-slate-200">{title}</div>
      <div className="mt-0.5 text-[11px] text-slate-400">{children}</div>
    </div>
  );
}

// Guided, evidence-gated setup wizards (tasks 035-038, 041). Each wizard only
// renders steps backed by parameters the controller actually reported, and
// writes still go through the existing ParamEditor save path above.
function HelicopterWizard({ params, heli, outputs }: {
  params: Params;
  heli: ReturnType<typeof evaluateHelicopterSetup>;
  outputs: ReturnType<typeof parseServoOutputs>;
}) {
  const frameClass = params['FRAME_CLASS'];
  const colMin = params['H_COL_MIN'];
  const colMax = params['H_COL_MAX'];
  const rsc = outputs.filter((o) => o.functionId === 31 || o.functionId === 32);
  const lo = typeof colMin === 'number' && typeof colMax === 'number' ? Math.min(colMin, colMax, 1000) : 1000;
  const hi = typeof colMin === 'number' && typeof colMax === 'number' ? Math.max(colMin, colMax, 2000) : 2000;
  const pct = (v: number) => `${Math.round(((v - lo) / Math.max(1, hi - lo)) * 100)}%`;
  if (!heli.checks.some((c) => c.evidence.length)) return null;
  return (
    <div className="mt-2">
      <div className="text-[11px] font-semibold text-slate-100">Helicopter setup wizard</div>
      <WizardStep title="1 · Frame and swashplate">
        {typeof frameClass === 'number'
          ? <>FRAME_CLASS={frameClass}{HELI_CLASS_LABELS[frameClass] ? ` (${HELI_CLASS_LABELS[frameClass]})` : ''}</>
          : 'FRAME_CLASS not reported'}
        {typeof params['H_SW_TYPE'] === 'number' ? ` · H_SW_TYPE=${params['H_SW_TYPE']} (swashplate type as configured on the controller)` : ' · H_SW_TYPE not reported; swashplate geometry unverified'}
        {typeof params['H_TAIL_TYPE'] === 'number' ? ` · H_TAIL_TYPE=${params['H_TAIL_TYPE']}` : ' · H_TAIL_TYPE not reported'}
      </WizardStep>
      <WizardStep title="2 · Collective range">
        {typeof colMin === 'number' && typeof colMax === 'number' ? (
          <>
            <div className="relative mt-1 h-2 rounded bg-slate-700" aria-label={`Collective range ${colMin} to ${colMax}`}>
              <div
                className="absolute top-0 h-2 rounded bg-emerald-400/70"
                style={{ left: pct(Math.min(colMin, colMax)), width: pct(Math.abs(colMax - colMin)) }}
              />
            </div>
            <div>H_COL_MIN={colMin} · H_COL_MAX={colMax}{colMin < colMax ? '' : ' — range is inverted and will fail validation'}</div>
          </>
        ) : (
          'Collective limits not reported; edit below only if the controller reports them.'
        )}
      </WizardStep>
      <WizardStep title="3 · Rotor-speed (RSC) assignments">
        {rsc.length
          ? rsc.map((o) => `${o.bank} ch${o.channel}=${o.functionId === 31 ? 'HeliRSC' : 'HeliTailRSC'}`).join(', ')
          : 'No HeliRSC/HeliTailRSC (31/32) assignment read; rotor-speed outputs unverified.'}
      </WizardStep>
    </div>
  );
}

function SubmarineWizard({ params, sub, outputs }: {
  params: Params;
  sub: ReturnType<typeof evaluateSubmarineSetup>;
  outputs: ReturnType<typeof parseServoOutputs>;
}) {
  if (!sub.checks.some((c) => c.evidence.length)) return null;
  const frameNames = matchingNames(params, /^FRAME_/);
  const thrusters = outputs.filter((o) => o.functionId !== null && isMotorFunctionId(o.functionId, o.family));
  return (
    <div className="mt-2">
      <div className="text-[11px] font-semibold text-slate-100">Submarine (ArduSub) setup wizard</div>
      <WizardStep title="1 · Frame">
        {frameNames.length ? frameNames.map((n) => `${n}=${params[n]}`).join(', ') : 'No FRAME_* parameters reported.'}
      </WizardStep>
      <WizardStep title="2 · Thruster assignments">
        {thrusters.length
          ? thrusters.map((o) => `${o.bank} ch${o.channel} func${o.functionId}`).join(', ')
          : 'No motor/thruster functions read.'}
      </WizardStep>
      <WizardStep title="3 · Sensors and safety">
        {sub.checks.filter((c) => c.id !== 'frame-parameters-known' && c.id !== 'thruster-assignments-unique')
          .map((c) => `${c.id}: ${c.outcome}`).join(' · ')}
      </WizardStep>
    </div>
  );
}

const SURFACE_SPOT: Record<string, { x: number; y: number }> = {
  aileron: { x: 48, y: 34 },
  elevon: { x: 88, y: 80 },
  elevator: { x: 50, y: 86 },
  rudder: { x: 50, y: 94 },
  flap: { x: 18, y: 34 },
  vtail: { x: 50, y: 90 },
  other: { x: 50, y: 50 },
};

function FixedWingSchematic({ surfaces }: { surfaces: ReturnType<typeof evaluateFixedWingSurfaces>['surfaces'] }) {
  if (!surfaces.length) return null;
  const spots = new Map<string, number>();
  return (
    <div className="mt-1.5">
      <svg viewBox="0 0 100 100" className="h-28 w-44 rounded bg-slate-800/40" role="img" aria-label="Surface assignment schematic from reported functions">
        <line x1="50" y1="6" x2="50" y2="96" stroke="#64748b" strokeWidth="2" />
        <rect x="6" y="30" width="88" height="7" rx="3" fill="#334155" />
        <rect x="38" y="82" width="24" height="5" rx="2" fill="#334155" />
        {surfaces.map((s, i) => {
          const base = SURFACE_SPOT[s.kind] ?? SURFACE_SPOT['other']!;
          const n = spots.get(s.kind) ?? 0;
          spots.set(s.kind, n + 1);
          const x = Math.min(94, base.x + (s.kind === 'aileron' ? (n % 2 === 0 ? -34 : 34) : n * 4));
          return (
            <g key={i}>
              <circle cx={x} cy={base.y} r="4.5" fill="#38bdf8" fillOpacity="0.85" />
              <text x={x} y={base.y + 1.4} fontSize="5" textAnchor="middle" fill="#082f49">{s.channel}</text>
            </g>
          );
        })}
      </svg>
      <div className="text-[10px] text-slate-500">
        Schematic placement by reported surface kind only (channel numbers shown); not aircraft geometry.
      </div>
      <ul className="mt-0.5 space-y-0.5 text-[11px] text-slate-400">
        {surfaces.map((s, i) => (
          <li key={i}>
            ch{s.channel} {s.functionName ?? s.kind}
            {s.min !== null && s.max !== null ? ` · travel ${s.min}–${s.max}` : ''}
            {s.trim !== null ? ` · trim ${s.trim}` : ''}
            {s.reversed !== null ? ` · ${s.reversed ? 'reversed' : 'normal'}` : ''}
          </li>
        ))}
      </ul>
    </div>
  );
}

function VtolWizard({ params }: { params: Params }) {
  const groups: Array<{ title: string; names: string[]; pattern?: RegExp }> = [
    { title: 'Airframe type', names: ['VT_TYPE', 'Q_ENABLE'] },
    {
      title: 'Transition airspeed & deceleration',
      names: ['AIRSPEED_CRUISE', 'FW_AIRSPD_TRIM', 'TRIM_ARSPD_CM', 'VT_B_TRANS_DUR', 'VT_F_TRANS_DUR', 'Q_TRANS_DECEL', 'Q_TRANSITION_MS'],
      pattern: /^(Q_TRANS|VT_.*TRANS|VT_B_|AIRSPEED_|FW_AIRSPD_|TRIM_ARSPD_)/,
    },
    {
      title: 'Motor allocation',
      names: ['CA_ROTOR_COUNT', 'CA_AIRFRAME'],
      pattern: /^(CA_ROTOR_|CA_SV_|CA_AIRFRAME)/,
    },
  ];
  const anyPresent = groups.some(
    (g) => presentNames(params, g.names).length > 0 || (g.pattern ? matchingNames(params, g.pattern).length > 0 : false),
  );
  if (!anyPresent) return null;
  return (
    <div className="mt-2">
      <div className="text-[11px] font-semibold text-slate-100">VTOL transition wizard</div>
      {groups.map((g) => {
        const all = uniqueNames(
          presentNames(params, g.names),
          g.pattern ? matchingNames(params, g.pattern) : [],
        );
        return (
          <WizardStep key={g.title} title={g.title}>
            {all.length ? all.map((n) => `${n}=${params[n]}`).join(', ') : 'Not reported for this vehicle.'}
          </WizardStep>
        );
      })}
    </div>
  );
}

export function VehicleSetupPanels({ params, onSave, vehicleKey, filesDisabled, osdCodecs, osdDecodedPositions, osdGrid }: {
  params: Params;
  onSave?: (values: Record<string, number>) => void;
  vehicleKey?: string;
  filesDisabled?: boolean;
  osdCodecs?: Readonly<Record<string, OsdPositionCodec>>;
  osdDecodedPositions?: Readonly<Record<string, { x: number; y: number }>>;
  osdGrid?: OsdGridSize;
}) {
  const geometry = useMemo(() => deriveMotorGeometry(params, { kmDirectionConvention: 'km-positive-ccw' }), [params]);
  const reversibleInfo = useMemo(() => reversibleMotorGuidance(params), [params]);
  const reversible = reversibleInfo.support;
  const servoOutputs = useMemo(() => parseServoOutputs(params), [params]);
  const servoIssues = useMemo(() => validateServoOutputs(servoOutputs), [servoOutputs]);
  const batteries = useMemo(() => listBatteryMonitors(params), [params]);
  const [batteryChoice, setBatteryChoice] = useState(0);
  const activeBatteryIndex = Math.min(batteryChoice, Math.max(0, batteries.length - 1));
  const selectedBattery = batteries[activeBatteryIndex] ?? null;
  const esc = useMemo(() => detectEscProtocol(params), [params]);
  const escGuidance = useMemo(() => escCalibrationGuidance(esc.protocol), [esc.protocol]);
  const heli = useMemo(() => evaluateHelicopterSetup(params), [params]);
  const sub = useMemo(() => evaluateSubmarineSetup(params), [params]);
  const surfaces = useMemo(() => evaluateFixedWingSurfaces(params), [params]);
  const vtol = useMemo(() => evaluateVtolSetup(params), [params]);
  const editorKey = (names: readonly string[]) =>
    names.map((n) => `${n}=${params[n]}`).join('|');

  const reversibleNames = uniqueNames(
    presentNames(params, ['CA_R_REV', 'SERVO_BLH_OTYPE', 'DSHOT_BIDIR_EN']),
    matchingNames(params, /^(CA_R_REV|SERVO_BLH_RVMASK)/),
  );
  const escNames = uniqueNames(
    presentNames(params, [
      'MOT_PWM_TYPE',
      'MOT_PWM_MIN',
      'MOT_PWM_MAX',
      'Q_M_PWM_TYPE',
      'Q_M_PWM_MIN',
      'Q_M_PWM_MAX',
      'PWM_MAIN_MIN',
      'PWM_MAIN_MAX',
      'SERVO_BLH_OTYPE',
      'SERVO_BLH_AUTO',
      'DSHOT_CONFIG',
      'DSHOT_BIDIR_EN',
      'DSHOT_BIT',
      'ESC_CALIBRATION',
    ]),
    matchingNames(params, /^(MOT_PWM_|Q_M_PWM_|SERVO_BLH_|DSHOT_|ESC_)/),
  );
  const heliNames = useMemo(
    () =>
      uniqueNames(
        presentNames(params, ['FRAME_CLASS']),
        matchingNames(params, /^H_/),
      ),
    [params],
  );
  const vtolNames = useMemo(
    () =>
      uniqueNames(
        presentNames(params, ['VT_TYPE', 'Q_ENABLE', 'AIRSPEED_CRUISE', 'FW_AIRSPD_TRIM', 'TRIM_ARSPD_CM', 'CA_ROTOR_COUNT', 'CA_AIRFRAME']),
        matchingNames(params, /^(Q_TRANS|Q_M_|VT_|AIRSPEED_|FW_AIRSPD_|TRIM_ARSPD_|CA_ROTOR_|CA_SV_|CA_AIRFRAME)/),
      ),
    [params],
  );
  const subFrameNames = useMemo(() => matchingNames(params, /^FRAME_/), [params]);
  const subLeakDepthFailsafeNames = useMemo(
    () => matchingNames(params, /^(LEAK\d*_|BARO\d*_|DEPTH_|SCALING_|FS_LEAK_|FS_PRESS_|FS_TEMP_|FS_GCS_|FS_BATT_|FS_PILOT_|JOYSTICK)/),
    [params],
  );
  const subThrusterNames = useMemo(
    () =>
      uniqueNames(
        servoOutputs
          .filter((o) => o.functionId !== null && isMotorFunctionId(o.functionId, o.family))
          .flatMap((o) => o.presentParams)
          .filter((n) => /FUNCTION|_MIN|_MAX|_TRIM|REVERSED|(FUNC|MIN|MAX|DIS|FAIL)\d+$/.test(n)),
      ),
    [servoOutputs],
  );
  const surfaceNames = useMemo(
    () =>
      uniqueNames(
        servoOutputs
          .filter((o) => surfaces.surfaces.some((s) => s.channel === o.channel && s.bank === o.bank))
          .flatMap((o) => o.presentParams)
          .filter((n) => /FUNCTION|_MIN|_MAX|_TRIM|REVERSED|(FUNC|MIN|MAX|DIS|FAIL)\d+$/.test(n)),
      ),
    [servoOutputs, surfaces.surfaces],
  );
  const servoParamNames = useMemo(
    () =>
      uniqueNames(
        servoOutputs
          .flatMap((o) => o.presentParams)
          .filter((n) => /FUNCTION|_MIN|_MAX|_TRIM|REVERSED|(FUNC|MIN|MAX|DIS|FAIL)\d+$/.test(n)),
      ),
    [servoOutputs],
  );

  const checkList = (title: string, checks: readonly { id: string; outcome: string; detail?: string }[] | null, emptyNote: string) => (
    <div className="mt-2">
      <div className="text-[11px] font-semibold text-slate-200">{title}</div>
      {checks && checks.length ? (
        <ul className="mt-1 space-y-0.5 text-[11px] text-slate-400">
          {checks.map((c) => (
            <li key={c.id}>
              <span className={c.outcome === 'pass' ? 'text-emerald-300' : c.outcome === 'fail' ? 'text-rose-300' : 'text-amber-300'}>{c.outcome}</span>{' '}
              {c.id}{c.detail ? ` — ${c.detail}` : ''}
            </li>
          ))}
        </ul>
      ) : (
        <div className="mt-0.5 text-[11px] text-slate-500">{emptyNote}</div>
      )}
    </div>
  );

  return (
    <section className="mt-3 rounded-xl border border-slate-700/60 bg-slate-900/40 p-3">
      <h3 className="text-xs font-semibold text-slate-100">Vehicle setup (from reported parameters)</h3>

      <div className="mt-2 text-[11px] text-slate-300">
        <span className="font-semibold">Motor geometry:</span>{' '}
        {geometry.outcome === 'derived' && geometry.geometry
          ? `${geometry.geometry.rotors.length} rotor(s) derived from reported parameters.`
          : geometry.outcome === 'manual-review-required'
            ? 'Layout needs manual review before automatic identification.'
            : geometry.outcome === 'unsupported'
              ? 'Reported layout is not supported for automatic identification.'
              : 'No motor geometry evidence in reported parameters.'}
        {geometry.outcome === 'derived' && geometry.geometry && (
          <ul className="mt-1 space-y-0.5 text-slate-400">
            {geometry.geometry.rotors.map((r) => (
              <li key={r.index}>
                Motor {r.index}: {r.positionLabel}
                {r.direction ? `, expected ${r.direction}` : ', direction unconfirmed'}
                {typeof r.px === 'number' && typeof r.py === 'number' ? `, position (${r.px}, ${r.py})` : ''}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="mt-2 text-[11px] text-slate-300">
        <span className="font-semibold">Reversible motors:</span>{' '}
        {reversible.status === 'supported'
          ? `supported for rotor(s) ${reversible.motorIndexes.join(', ') || 'unspecified'} (evidence: ${reversible.evidence.map((e) => e.source).join(', ')})`
          : reversible.status === 'not-supported'
            ? 'no reversible outputs reported'
            : 'reversible capability unknown from reported parameters'}
        {reversibleInfo.notes.length > 0 && (
          <ul className="mt-1 space-y-0.5 text-amber-200/90">
            {reversibleInfo.notes.map((note, idx) => (
              <li key={idx}>{note}</li>
            ))}
          </ul>
        )}
        <div className="mt-0.5 text-slate-400">
          Neutral/stop pulse check: {reversibleInfo.neutral.usable ? `usable (${reversibleInfo.neutral.neutral} µs)` : `unverified — ${reversibleInfo.neutral.issues.join(' ')}`}
          {' · '}Auto-identification: {reversibleInfo.autoId.allowed ? 'eligible after authorization' : `blocked (${reversibleInfo.autoId.blockers.join(' ')})`}
        </div>
      </div>
      <ParamEditor key={editorKey(reversibleNames)} title="Reversible motor parameters (reported only)" names={reversibleNames} params={params} onSave={onSave} />

      <div className="mt-2 text-[11px] text-slate-300">
        <span className="font-semibold">Servo outputs:</span>{' '}
        {servoOutputs.length} output(s) reported,{' '}
        {servoIssues.length === 0
          ? 'no conflicts detected in reported assignments'
          : `${servoIssues.length} issue(s):`}
        {servoOutputs.length === 0 && (
          <div className="mt-0.5 text-slate-500">
            No SERVOx_* or PWM_MAIN/AUX_* parameters reported; reversal, min, max, and trim editing unavailable until synced.
          </div>
        )}
        {servoIssues.length > 0 && (
          <ul className="mt-1 space-y-0.5 text-slate-400">
            {servoIssues.map((i, idx) => (
              <li key={idx}>
                <span className={i.severity === 'error' ? 'text-rose-300' : 'text-amber-300'}>{i.severity}</span> {i.message}
              </li>
            ))}
          </ul>
        )}
        {servoOutputs.length > 0 && (
          <details className="mt-1">
            <summary className="cursor-pointer text-slate-400">Show reported servo/actuator assignments ({servoOutputs.length})</summary>
            <ul className="mt-1 space-y-0.5 text-slate-400">
              {servoOutputs.map((o) => (
                <li key={`${o.bank}-${o.channel}`}>
                  {o.bank} ch{o.channel}: func={o.functionId ?? '—'} · min={o.min ?? '—'} max={o.max ?? '—'} trim={o.trim ?? '—'}
                  {o.reversed != null ? ` · ${o.reversed ? 'reversed' : 'normal'}` : ' · reversal not reported'}
                </li>
              ))}
            </ul>
            <ParamEditor key={editorKey(servoParamNames)} title={`Servo/actuator outputs (${servoParamNames.length} reported parameters)`} names={servoParamNames} params={params} onSave={onSave} />
          </details>
        )}
      </div>

      <div className="mt-2 text-[11px] text-slate-300">
        <span className="font-semibold">Batteries:</span>{' '}
        {batteries.length === 0
          ? 'no battery monitor or failsafe parameters reported; battery setup unavailable for this vehicle.'
          : batteries.map((b) => `#${b.index} (${b.family})${b.capacityMah ? `, ${b.capacityMah} mAh` : ''}${b.lowFailsafeAction !== null ? `, FS_LOW_ACT=${b.lowFailsafeAction}` : ''}${b.criticalFailsafeAction !== null ? `, FS_CRT_ACT=${b.criticalFailsafeAction}` : ''}${b.missingCalibrationFields.length ? `, missing: ${b.missingCalibrationFields.join(', ')}` : ''}`).join('; ')}
      </div>
      {batteries.length > 0 && selectedBattery && (
        <>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-300">
            <label className="flex items-center gap-1">
              <span>Battery monitor:</span>
              <select
                aria-label="Select battery monitor"
                className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-[11px] text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-400"
                value={activeBatteryIndex}
                onChange={(e) => setBatteryChoice(Number(e.target.value))}
              >
                {batteries.map((b, i) => (
                  <option key={`${b.family}-${b.index}`} value={i}>
                    #{b.index} ({b.family})
                  </option>
                ))}
              </select>
            </label>
            <span>
              Monitor type {selectedBattery.monitorType ?? 'not reported'}, capacity {selectedBattery.capacityMah ?? 'not reported'} mAh,
              low voltage {selectedBattery.lowVoltage ?? 'not reported'}, critical voltage {selectedBattery.criticalVoltage ?? 'not reported'}
              {selectedBattery.missingCalibrationFields.length
                ? `, missing: ${selectedBattery.missingCalibrationFields.join(', ')}`
                : ', all calibration fields reported'}
            </span>
          </div>
          {selectedBattery.presentParams.length > 0 && (
            <details className="mt-1 text-[11px]">
              <summary className="cursor-pointer text-slate-400">
                Edit battery monitor #{selectedBattery.index} ({selectedBattery.family}) parameters ({selectedBattery.presentParams.length} reported)
              </summary>
              <ParamEditor
                key={editorKey(selectedBattery.presentParams)}
                title={`Battery monitor #${selectedBattery.index} (${selectedBattery.family}) parameters`}
                names={selectedBattery.presentParams}
                params={params}
                onSave={onSave}
              />
            </details>
          )}
        </>
      )}

      <div className="mt-2 text-[11px] text-slate-300">
        <span className="font-semibold">ESC protocol:</span> {esc.protocol} — {esc.evidence.join('; ')}. Legacy PWM calibration:{' '}
        {escGuidance.legacyPwmCalibration}
        {escGuidance.guidance.length > 0 && (
          <ul className="mt-0.5 space-y-0.5 text-slate-400">
            {escGuidance.guidance.map((n, idx) => (
              <li key={idx}>{n}</li>
            ))}
          </ul>
        )}
        {escGuidance.blockedProcedures.length > 0 && (
          <ul className="mt-0.5 space-y-0.5 text-amber-300">
            {escGuidance.blockedProcedures.map((b, idx) => (
              <li key={idx}>Blocked: {b.procedure} — {b.reason}</li>
            ))}
          </ul>
        )}
      </div>
      {escNames.length > 0 ? (
        <ParamEditor key={editorKey(escNames)} title={`ESC protocol & configuration (${escNames.length} reported parameters)`} names={escNames} params={params} onSave={onSave} />
      ) : (
        <div className="mt-0.5 text-[11px] text-slate-500">No ESC/PWM/DShot parameters reported; ESC configuration unavailable.</div>
      )}

      <HelicopterWizard params={params} heli={heli} outputs={servoOutputs} />
      {checkList('Helicopter setup', heli.checks.length ? heli.checks : null, 'No helicopter parameters reported; setup unavailable for this vehicle.')}
      {heli.options.length > 0 && (
        <ul className="mt-1 space-y-0.5 text-[11px] text-slate-400">
          {heli.options.map((opt) => (
            <li key={opt.id}>
              <span className={opt.available ? 'text-emerald-300' : 'text-amber-300'}>{opt.available ? 'available' : 'unavailable'}</span>{' '}
              {opt.id} — {opt.reason}
            </li>
          ))}
        </ul>
      )}
      {heliNames.length > 0 ? (
        <ParamEditor key={editorKey(heliNames)} title={`Helicopter collective / swashplate / RSC (${heliNames.length} reported parameters)`} names={heliNames} params={params} onSave={onSave} />
      ) : (
        <div className="mt-0.5 text-[11px] text-slate-500">No FRAME_CLASS or H_* parameters reported; helicopter editing unavailable.</div>
      )}

      <SubmarineWizard params={params} sub={sub} outputs={servoOutputs} />
      {checkList('Submarine (ArduSub) setup', sub.checks.length ? sub.checks : null, 'No submarine parameters reported; setup unavailable for this vehicle.')}
      {subFrameNames.length > 0 ? (
        <ParamEditor key={editorKey(subFrameNames)} title={`Submarine frame (${subFrameNames.length} reported FRAME_* parameters)`} names={subFrameNames} params={params} onSave={onSave} />
      ) : (
        <div className="mt-0.5 text-[11px] text-slate-500">No FRAME_* parameters reported; submarine frame selection unavailable.</div>
      )}
      {subThrusterNames.length > 0 ? (
        <ParamEditor key={editorKey(subThrusterNames)} title={`Submarine thruster outputs (${subThrusterNames.length} reported parameters)`} names={subThrusterNames} params={params} onSave={onSave} />
      ) : (
        <div className="mt-0.5 text-[11px] text-slate-500">No motor/thruster output assignments reported.</div>
      )}
      {subLeakDepthFailsafeNames.length > 0 ? (
        <ParamEditor key={editorKey(subLeakDepthFailsafeNames)} title={`Submarine leak, depth, failsafe & manual input (${subLeakDepthFailsafeNames.length} reported parameters)`} names={subLeakDepthFailsafeNames} params={params} onSave={onSave} />
      ) : (
        <div className="mt-0.5 text-[11px] text-slate-500">No LEAK*/BARO*/DEPTH*/FS_* or JOYSTICK* parameters reported; leak/depth/failsafe editing unavailable.</div>
      )}

      <div className="mt-2 text-[11px] text-slate-300">
        <span className="font-semibold">Fixed-wing surfaces:</span>{' '}
        {surfaces.surfaces.length === 0
          ? 'none assigned in reported parameters; surface travel/trim/reversal editing unavailable.'
          : surfaces.surfaces.map((s) => `ch${s.channel} ${s.kind}`).join(', ')}
        {surfaces.issues.length > 0 && (
          <ul className="mt-1 space-y-0.5 text-slate-400">
            {surfaces.issues.map((i, idx) => (
              <li key={idx}>
                <span className={i.severity === 'error' ? 'text-rose-300' : 'text-amber-300'}>{i.severity}</span> {i.message}
              </li>
            ))}
          </ul>
        )}
      </div>
      <FixedWingSchematic surfaces={surfaces.surfaces} />
      <ParamEditor key={editorKey(surfaceNames)} title={`Fixed-wing surface outputs (${surfaceNames.length} reported parameters)`} names={surfaceNames} params={params} onSave={onSave} />

      <VtolWizard params={params} />
      {checkList('VTOL transition', vtol.checks.length ? vtol.checks : null, 'No VTOL transition parameters reported; setup unavailable for this vehicle.')}
      {vtolNames.length > 0 ? (
        <ParamEditor key={editorKey(vtolNames)} title={`VTOL transition, airspeed & allocation (${vtolNames.length} reported parameters)`} names={vtolNames} params={params} onSave={onSave} />
      ) : (
        <div className="mt-0.5 text-[11px] text-slate-500">No Q_*/VT_*/AIRSPEED_*/CA_* parameters reported; VTOL transition editing unavailable.</div>
      )}

      <OsdEditorPanel
        params={params}
        onSave={onSave}
        codecs={osdCodecs}
        decodedPositions={osdDecodedPositions}
        grid={osdGrid}
      />

      <LuaScriptsPanel
        vehicleKey={vehicleKey}
        params={params}
        scrEnable={params['SCR_ENABLE']}
        scrHeapSize={params['SCR_HEAP_SIZE']}
        disabled={filesDisabled}
        onSave={onSave}
      />

      <PeripheralTransportPanel />
    </section>
  );
}

function PeripheralTransportPanel() {
  const [port, setPort] = useState('');
  const [nodeIds, setNodeIds] = useState('1, 10, 11, 12');
  const [canNodeId, setCanNodeId] = useState(1);
  const [canParamName, setCanParamName] = useState('');
  const [canParamIndex, setCanParamIndex] = useState('');
  const [canValueType, setCanValueType] = useState<'integer' | 'real' | 'boolean' | 'string'>('integer');
  const [canValueText, setCanValueText] = useState('');
  const [baud, setBaud] = useState(57600);
  const [sikCurrent, setSikCurrent] = useState<Record<string, unknown> | null>(null);
  const [sikNextText, setSikNextText] = useState('');
  const [sikRemoteText, setSikRemoteText] = useState('');
  const [sikReboot, setSikReboot] = useState(false);
  const [sikConfirmed, setSikConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [result, setResult] = useState<unknown>(null);

  const authPayload = () => ({ authorized: true as const, actor: getActiveActor() });

  async function discoverDroneCan() {
    setBusy(true);
    setStatus('');
    setResult(null);
    try {
      const ids = nodeIds
        .split(/[\s,]+/)
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isInteger(n) && n >= 1 && n <= 127);
      if (!port.trim() || !ids.length) throw Error('Enter a serial port and one or more DroneCAN node IDs (1–127).');
      const res = await apiFetch('/api/dronecan/slcan/discover', {
        method: 'POST',
        body: JSON.stringify({ port: port.trim(), nodeIds: ids }),
      });
      setResult(res);
      setStatus('DroneCAN SLCAN discovery finished.');
    } catch (err) {
      setStatus('DroneCAN error: ' + (err instanceof Error ? err.message : String(err)));
    } finally {
      setBusy(false);
    }
  }

  function droneCanTarget() {
    if (!port.trim()) throw Error('Enter a DroneCAN SLCAN serial port.');
    if (!Number.isInteger(canNodeId) || canNodeId < 1 || canNodeId > 127) {
      throw Error('DroneCAN node ID must be an integer between 1 and 127.');
    }
    const name = canParamName.trim();
    const indexText = canParamIndex.trim();
    if (!name && !indexText) throw Error('Provide a DroneCAN parameter name or index.');
    const index = indexText ? Number(indexText) : undefined;
    if (index !== undefined && (!Number.isInteger(index) || index < 0 || index > 8191)) {
      throw Error('DroneCAN parameter index must be an integer from 0 to 8191.');
    }
    return {
      port: port.trim(),
      nodeId: canNodeId,
      ...(name ? { name } : {}),
      ...(index !== undefined ? { index } : {}),
    };
  }

  async function readDroneCanParam() {
    setBusy(true);
    setStatus('');
    setResult(null);
    try {
      const res = await apiFetch('/api/dronecan/slcan/param-read', {
        method: 'POST',
        body: JSON.stringify(droneCanTarget()),
      });
      setResult(res);
      setStatus('DroneCAN parameter read finished.');
    } catch (err) {
      setStatus('DroneCAN read error: ' + (err instanceof Error ? err.message : String(err)));
    } finally {
      setBusy(false);
    }
  }

  async function writeDroneCanParam() {
    setBusy(true);
    setStatus('');
    setResult(null);
    try {
      const target = droneCanTarget();
      let value:
        | { type: 'integer'; value: number }
        | { type: 'real'; value: number }
        | { type: 'boolean'; value: boolean }
        | { type: 'string'; value: string };
      if (canValueType === 'integer') {
        const n = Number(canValueText.trim());
        if (!canValueText.trim() || !Number.isInteger(n)) throw Error('Enter an integer value.');
        value = { type: 'integer', value: n };
      } else if (canValueType === 'real') {
        const n = Number(canValueText.trim());
        if (!canValueText.trim() || !Number.isFinite(n)) throw Error('Enter a finite numeric value.');
        value = { type: 'real', value: n };
      } else if (canValueType === 'boolean') {
        const lower = canValueText.trim().toLowerCase();
        if (lower !== 'true' && lower !== 'false' && lower !== '1' && lower !== '0') {
          throw Error('Enter true/false or 1/0 for boolean value.');
        }
        value = { type: 'boolean', value: lower === 'true' || lower === '1' };
      } else {
        value = { type: 'string', value: canValueText };
      }
      const label = target.name ?? `#${target.index}`;
      if (!confirm(`Write DroneCAN node ${target.nodeId} parameter ${label} = ${String(value.value)} (${value.type})?`)) {
        setStatus('DroneCAN write cancelled.');
        return;
      }
      const res = await apiFetch('/api/dronecan/slcan/param-write', {
        method: 'POST',
        body: JSON.stringify({ ...target, value, auth: authPayload() }),
      });
      setResult(res);
      setStatus('DroneCAN parameter write completed with readback.');
    } catch (err) {
      setStatus('DroneCAN write error: ' + (err instanceof Error ? err.message : String(err)));
    } finally {
      setBusy(false);
    }
  }

  async function readSik() {
    setBusy(true);
    setStatus('');
    setResult(null);
    try {
      if (!port.trim()) throw Error('Enter the SiK radio serial port.');
      const res = await apiFetch<{ settings?: Record<string, unknown> }>('/api/sik/radio/read', {
        method: 'POST',
        body: JSON.stringify({ port: port.trim(), baudRate: baud }),
      });
      setResult(res);
      if (res.settings && typeof res.settings === 'object') {
        setSikCurrent(res.settings);
        setSikNextText(JSON.stringify(res.settings, null, 2));
        setSikRemoteText('');
        setSikConfirmed(false);
      }
      setStatus('SiK radio configuration read.');
    } catch (err) {
      setStatus('SiK error: ' + (err instanceof Error ? err.message : String(err)));
    } finally {
      setBusy(false);
    }
  }

  async function readRemoteSik() {
    setBusy(true);
    setStatus('');
    setResult(null);
    try {
      if (!port.trim()) throw Error('Enter the local SiK radio serial port.');
      const res = await apiFetch<{ settings?: Record<string, unknown> }>('/api/sik/radio/read-remote', {
        method: 'POST',
        body: JSON.stringify({ port: port.trim(), baudRate: baud }),
      });
      setResult(res);
      if (res.settings && typeof res.settings === 'object') {
        setSikRemoteText(JSON.stringify(res.settings, null, 2));
      }
      setStatus('Remote SiK radio configuration read (RTI/RTI5).');
    } catch (err) {
      setStatus('Remote SiK error: ' + (err instanceof Error ? err.message : String(err)));
    } finally {
      setBusy(false);
    }
  }

  async function applySik() {
    setBusy(true);
    setStatus('');
    setResult(null);
    try {
      if (!port.trim()) throw Error('Enter the SiK radio serial port.');
      if (!sikCurrent) throw Error('Read the SiK radio configuration before applying changes.');
      if (!sikRemoteText.trim()) {
        throw Error('Enter the actual remote SiK radio settings JSON before applying (never assume remote matches local).');
      }
      if (!sikConfirmed) throw Error('Confirm you verified both local and remote radio settings.');
      const next = JSON.parse(sikNextText) as Record<string, unknown>;
      const remote = JSON.parse(sikRemoteText) as Record<string, unknown>;
      if (!remote || typeof remote !== 'object' || Array.isArray(remote)) {
        throw Error('Remote SiK settings must be a JSON object.');
      }
      if (!confirm(`Apply SiK AT configuration to ${port.trim()}? Supplied remote settings will be validated against next before saving.`)) {
        setStatus('SiK apply cancelled.');
        return;
      }
      const res = await apiFetch('/api/sik/radio/apply', {
        method: 'POST',
        body: JSON.stringify({
          port: port.trim(),
          baudRate: baud,
          current: sikCurrent,
          next,
          remote,
          operatorConfirmed: true,
          rebootAfterSave: sikReboot,
          auth: authPayload(),
        }),
      });
      setResult(res);
      setSikConfirmed(false);
      setStatus('SiK radio configuration applied and read back.');
    } catch (err) {
      setStatus('SiK apply error: ' + (err instanceof Error ? err.message : String(err)));
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="mt-2 text-[11px] text-slate-300">
      <summary className="cursor-pointer font-semibold text-slate-200">
        Peripheral configuration transports (DroneCAN SLCAN &amp; SiK AT)
      </summary>
      <div className="mt-1 space-y-1.5 text-slate-300">
        <div className="flex flex-wrap items-center gap-2">
          <label>
            Serial port{' '}
            <input
              type="text"
              placeholder="/dev/ttyACM0 or COM5"
              value={port}
              onChange={(e) => setPort(e.target.value)}
            />
          </label>
          <label>
            DroneCAN node IDs{' '}
            <input
              type="text"
              value={nodeIds}
              onChange={(e) => setNodeIds(e.target.value)}
            />
          </label>
          <label>
            SiK baud{' '}
            <input
              type="number"
              value={baud}
              onChange={(e) => setBaud(Number(e.target.value) || 57600)}
            />
          </label>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy} onClick={() => void discoverDroneCan()}>
            Discover DroneCAN nodes
          </button>
          <button type="button" disabled={busy} onClick={() => void readSik()}>
            Read SiK radio (AT)
          </button>
          <button type="button" disabled={busy} onClick={() => void readRemoteSik()}>
            Read remote SiK (RT)
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-slate-700/60 pt-1.5">
          <label>
            Node ID{' '}
            <input
              type="number"
              min={1}
              max={127}
              value={canNodeId}
              onChange={(e) => setCanNodeId(Number(e.target.value) || 1)}
            />
          </label>
          <label>
            Param name{' '}
            <input
              type="text"
              placeholder="e.g. UAVCAN_NODE_ID"
              value={canParamName}
              onChange={(e) => setCanParamName(e.target.value)}
            />
          </label>
          <label>
            Index{' '}
            <input
              type="text"
              placeholder="optional"
              value={canParamIndex}
              onChange={(e) => setCanParamIndex(e.target.value)}
            />
          </label>
          <label>
            Type{' '}
            <select
              value={canValueType}
              onChange={(e) => setCanValueType(e.target.value as 'integer' | 'real' | 'boolean' | 'string')}
            >
              <option value="integer">integer</option>
              <option value="real">real</option>
              <option value="boolean">boolean</option>
              <option value="string">string</option>
            </select>
          </label>
          <label>
            Value{' '}
            <input
              type="text"
              placeholder="write value"
              value={canValueText}
              onChange={(e) => setCanValueText(e.target.value)}
            />
          </label>
          <button type="button" disabled={busy} onClick={() => void readDroneCanParam()}>
            Read DroneCAN param
          </button>
          <button type="button" disabled={busy} onClick={() => void writeDroneCanParam()}>
            Write DroneCAN param
          </button>
        </div>
        {sikCurrent && (
          <div className="space-y-1 border-t border-slate-700/60 pt-1.5">
            <label className="block">
              Next SiK settings JSON (read first; applied only after exact readback match)
              <textarea
                aria-label="Next SiK settings JSON"
                rows={4}
                className="mt-1 w-full rounded bg-slate-950/60 p-1.5 font-mono text-[10px]"
                value={sikNextText}
                onChange={(e) => setSikNextText(e.target.value)}
              />
            </label>
            <label className="block">
              Remote SiK radio settings JSON (required — read separately from the remote radio)
              <textarea
                aria-label="Remote SiK radio settings JSON"
                rows={3}
                placeholder='{"netId":25,"airRateBps":64000,...}'
                className="mt-1 w-full rounded bg-slate-950/60 p-1.5 font-mono text-[10px]"
                value={sikRemoteText}
                onChange={(e) => setSikRemoteText(e.target.value)}
              />
            </label>
            <div className="flex flex-wrap items-center gap-3">
              <label>
                <input
                  type="checkbox"
                  checked={sikReboot}
                  onChange={(e) => setSikReboot(e.target.checked)}
                />{' '}
                Reboot radio after save
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={sikConfirmed}
                  onChange={(e) => setSikConfirmed(e.target.checked)}
                />{' '}
                Confirmed local &amp; remote compatibility
              </label>
              <button type="button" disabled={busy || !sikConfirmed || !sikRemoteText.trim()} onClick={() => void applySik()}>
                Apply SiK config (AT&amp;W)
              </button>
            </div>
          </div>
        )}
        {status && <p role="status">{status}</p>}
        {result !== null && (
          <pre className="max-h-40 overflow-auto rounded bg-slate-950/60 p-1.5 text-[10px]">
            {JSON.stringify(result, null, 2)}
          </pre>
        )}
        <p className="text-slate-400">
          Connected endpoints: <code>/api/dronecan/slcan/discover|param-read|param-write</code> and{' '}
          <code>/api/sik/radio/read|apply</code>. Physical hardware testing remains pending.
        </p>
      </div>
    </details>
  );
}
