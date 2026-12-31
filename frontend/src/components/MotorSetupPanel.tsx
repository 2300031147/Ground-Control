import React from 'react';
import { Fan, ShieldAlert } from 'lucide-react';

interface MotorSetupProps {
  p(name: string): number | undefined;
  activeMotors: readonly number[];
  triggerMotorTest(motor: number): void;
  quad: boolean;
  rows?: {test:number;position:string;direction:string|null}[];
  px?: boolean;
  layoutError?: string;
  motorPropsRemoved: boolean;
  setMotorPropsRemoved(value: boolean): void;
  motorThrottlePct: number;
  setMotorThrottlePct(value: number): void;
  ready: boolean;
  active: boolean;
}
export function MotorSetupPanel({
  p,
  activeMotors,
  triggerMotorTest,
  quad, rows = [], px = false, layoutError,
  motorPropsRemoved,
  setMotorPropsRemoved,
  motorThrottlePct,
  setMotorThrottlePct,
  ready,
  active,
}: MotorSetupProps) {
  const canPulse = ready && !active && (quad || !!rows.length) && motorPropsRemoved && !activeMotors.length;
  const caRev = p('CA_R_REV');
  const revRotors: number[] = [];
  if (typeof caRev === 'number' && Number.isFinite(caRev) && caRev > 0) {
    for (let i = 0; i < 32; i++) if (caRev & (1 << i)) revRotors.push(i + 1);
  }
  const bidirHint =
    revRotors.length > 0 ||
    (typeof p('DSHOT_BIDIR_EN') === 'number' && (p('DSHOT_BIDIR_EN') ?? 0) > 0) ||
    typeof p('SERVO_BLH_OTYPE') === 'number';
  return (
    <div className="cal-panel-stack">
      <div className="cal-header-row">
        <div>
          <h2 className="cal-title">Motor test</h2>
          <p className="cal-desc">Remove all propellers before testing motor order and direction.</p>
        </div>
        <span>
          Frame class {p('FRAME_CLASS') ?? '—'} · Type {p('FRAME_TYPE') ?? '—'}
        </span>
      </div>
      {bidirHint && (
        <div
          role="alert"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '8px 12px',
            borderRadius: 8,
            background: 'rgba(244, 63, 94, 0.12)',
            border: '1px solid rgba(244, 63, 94, 0.35)',
            fontSize: 11.5,
          }}
        >
          <ShieldAlert size={16} color="#F43F5E" />
          <span>
            {revRotors.length
              ? `Reversible motors detected (CA_R_REV rotor(s) ${revRotors.join(', ')}). Verify neutral/stop pulse and remove propellers before pulsing — thrust direction may reverse.`
              : 'Bidirectional / BLHeli ESC configuration detected (DSHOT_BIDIR_EN / SERVO_BLH_OTYPE). Confirm ESC reversal and stop-pulse settings externally before testing.'}
          </span>
        </div>
      )}

      <div className="cal-grid-2">
        <div
          className="strip-card"
          style={{ padding: 18, alignItems: 'center', justifyContent: 'center', gap: 12 }}
        >
          {quad ? <svg width="320" height="264" viewBox="0 0 320 264">
            {/* Quad-X Arms */}
            <line
              x1="80"
              y1="58"
              x2="240"
              y2="206"
              stroke="var(--border-strong)"
              strokeWidth="6"
              strokeLinecap="round"
            />
            <line
              x1="240"
              y1="58"
              x2="80"
              y2="206"
              stroke="var(--border-strong)"
              strokeWidth="6"
              strokeLinecap="round"
            />

            {/* Center Frame Body + Forward Nose Marker */}
            <rect
              x="134"
              y="106"
              width="52"
              height="52"
              rx="11"
              fill="var(--bg-control)"
              stroke="var(--border-strong)"
              strokeWidth="2"
            />
            <polygon points="160,84 169,100 151,100" fill="var(--accent-blue)" />
            <text x="160" y="136" textAnchor="middle" fill="var(--text-muted)" fontSize="9.5" fontWeight="600">
              FRONT ↑
            </text>

            {/* Clockwise Motor Arrangement: M1 (Top-Right) -> M2 (Bottom-Right) -> M3 (Bottom-Left) -> M4 (Top-Left) */}
            {[
              { idx: 1, x: 240, y: 58, dir: 'CCW', cw: false, armDeg: 137 },
              { idx: 2, x: 240, y: 206, dir: 'CW', cw: true, armDeg: 223 },
              { idx: 3, x: 80, y: 206, dir: 'CCW', cw: false, armDeg: 317 },
              { idx: 4, x: 80, y: 58, dir: 'CW', cw: true, armDeg: 43 },
            ].map((m) => {
              const spinning = activeMotors.includes(m.idx);
              const arcR = 38;
              const clearanceDeg = 60;
              const startDeg = m.cw ? m.armDeg + clearanceDeg : m.armDeg - clearanceDeg;
              const endDeg = m.cw ? m.armDeg - clearanceDeg : m.armDeg + clearanceDeg;
              const sRad = (startDeg * Math.PI) / 180;
              const eRad = (endDeg * Math.PI) / 180;
              const sx = m.x + arcR * Math.cos(sRad);
              const sy = m.y + arcR * Math.sin(sRad);
              const ex = m.x + arcR * Math.cos(eRad);
              const ey = m.y + arcR * Math.sin(eRad);
              const tangentDeg = m.cw ? endDeg + 90 : endDeg - 90;
              const strokeColor = spinning ? '#4ADE80' : m.cw ? '#60A5FA' : '#F59E0B';

              return (
                <g
                  key={m.idx}
                  onClick={canPulse ? () => triggerMotorTest(m.idx) : undefined}
                  style={{ cursor: canPulse ? 'pointer' : 'default' }}
                >
                  {/* Outer curved rotation arrow */}
                  <path
                    d={`M ${sx.toFixed(2)} ${sy.toFixed(2)} A ${arcR} ${arcR} 0 1 ${m.cw ? 1 : 0} ${ex.toFixed(2)} ${ey.toFixed(2)}`}
                    fill="none"
                    stroke={strokeColor}
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    opacity={spinning ? 1 : 0.85}
                  />
                  <g transform={`translate(${ex.toFixed(2)}, ${ey.toFixed(2)}) rotate(${tangentDeg})`}>
                    <polygon points="5,0 -4,-4.2 -4,4.2" fill={strokeColor} />
                  </g>

                  {/* Motor node */}
                  <circle
                    cx={m.x}
                    cy={m.y}
                    r="29"
                    fill={spinning ? 'rgba(74, 222, 128, 0.24)' : 'var(--bg-control)'}
                    stroke={spinning ? '#4ADE80' : 'var(--border-strong)'}
                    strokeWidth="2.2"
                  />
                  <text
                    x={m.x}
                    y={m.y - 3}
                    textAnchor="middle"
                    fill="var(--text-primary)"
                    fontSize="13.5"
                    fontWeight="700"
                  >
                    Test {m.idx}
                  </text>
                  <text
                    x={m.x}
                    y={m.y + 13}
                    textAnchor="middle"
                    fill={spinning ? '#4ADE80' : 'var(--text-muted)'}
                    fontSize="10"
                    fontWeight="600"
                  >
                    {m.dir}
                  </text>
                </g>
              );
            })}
          </svg> : rows.length ? <div>
            {rows.map(({test,position,direction})=><p key={test}>Test {test} · {position} · {direction || 'Direction unreported'}</p>)}
          </div> : <p>{layoutError || 'Sync all parameters to identify motor outputs.'}</p>}
          <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
            {quad
              ? 'Quad X · Test positions in clockwise order · 10 second test'
              : rows.length ? (px ? 'PX4 · 1 second pulse' : 'ArduPilot · 10 second pulse') : 'Tests unavailable'}
          </div>
        </div>

        <div className="strip-card" style={{ padding: 16, gap: 12 }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              padding: '8px 10px',
              borderRadius: 8,
              background: 'rgba(245, 158, 11, 0.12)',
              border: '1px solid rgba(245, 158, 11, 0.35)',
            }}
          >
            <ShieldAlert size={16} color="#F59E0B" />
            <span style={{ fontSize: 11 }}>
              {activeMotors.length
                ? 'Pulse accepted · wait for the motor to stop'
                : motorPropsRemoved
                  ? 'Choose one test position. Each pulse requires confirmation.'
                  : 'Remove all propellers before enabling motor tests.'}
            </span>
          </div>

          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              fontSize: 12,
              fontWeight: 500,
              cursor: 'pointer',
            }}
          >
            <input
              type="checkbox"
              disabled={!quad || !ready || active || !!activeMotors.length}
              checked={motorPropsRemoved}
              onChange={(e) => setMotorPropsRemoved(e.target.checked)}
            />
            Propellers are removed and aircraft is secured
          </label>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>Throttle</span>
            <input
              type="range"
              aria-label="Motor test throttle percent"
              disabled={!!activeMotors.length}
              min={1}
              max={10}
              value={motorThrottlePct}
              onChange={(e) => setMotorThrottlePct(Number(e.target.value))}
              style={{ flex: 1 }}
            />
            <span className="status-chip tabular" style={{ fontWeight: 600 }}>
              {motorThrottlePct}%
            </span>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 8 }}>
            {(quad ? [1, 2, 3, 4] : rows.map(r=>r.test).sort((a,b)=>a-b)).map((idx) => (
              <button
                key={idx}
                aria-label={'Test motor ' + idx + ' at ' + motorThrottlePct + '%'}
                type="button"
                className="btn-ghost"
                disabled={!canPulse}
                onClick={() => triggerMotorTest(idx)}
                style={{ opacity: motorPropsRemoved ? 1 : 0.45 }}
              >
                <Fan size={13} /> {activeMotors.includes(idx) ? 'Testing' : 'Test'} {idx} · {motorThrottlePct}%
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
