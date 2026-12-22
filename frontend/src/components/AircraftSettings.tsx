import type { Fields } from '../contracts.ts';
import React, { useState } from 'react';
import { endpoint, useRead, useTask, vehicle } from './Tools.tsx';

const names: Record<string, string> = {
  trimAirspeedMps: 'Trim airspeed (m/s)',
  bankLimitDeg: 'Bank limit (°)',
  sinkLimitMps: 'Maximum sink (m/s)',
  acceptanceRadiusM: 'Acceptance radius (m)',
  flareHeightM: 'Flare height (m)',
  flareTimeS: 'Flare time (s)',
  approachAngleDeg: 'Approach angle (°)',
  transitionDecelMps2: 'Transition deceleration (m/s²)',
  hoverCruiseMps: 'Hover cruise (m/s)',
  transitionTimeS: 'Transition time (s)',
  touchdownSpeedMps: 'Touchdown speed (m/s)',
};
interface AircraftSettingsProps {
  id: string;
  session: any;
  enabled: boolean;
  preview: any;
}

export default function AircraftSettings({ id, session, enabled, preview }: AircraftSettingsProps) {
  const { data, error } = useRead(endpoint(id, 'setup/aircraft'));
  const [draft, set] = useState<Fields>({});
  const { run, busy, feedback } = useTask();
  if (error || !data || data.firstSeenAtMs !== session)
    return <p>{error || (!data ? 'Reading aircraft settings…' : 'Controller changed. Sync parameters.')}</p>;
  const fields = Object.entries<Fields>(data.fields);
  if (!fields.length) return <p>No aircraft-specific limits reported. Check the parameter sync.</p>;
  const changes = fields.filter(
    ([k, f]) => draft[k] !== undefined && (draft[k] === '' || Number(draft[k]) !== f.value),
  );
  return (
    <details className="tools" style={{ flexShrink: 0, maxHeight: '40vh', overflow: 'auto', padding: 10 }}>
      <summary>
        Aircraft settings · {data.aircraft} · {data.version || data.family}
      </summary>
      <div className="tool-grid">
        {fields.map(([k, f]) => (
          <label key={k}>
            {names[k] || k}
            <input
              type="number"
              disabled={!enabled || busy}
              step={f.scale === 100 ? '0.01' : 'any'}
              value={draft[k] ?? f.value}
              onChange={(e) => set({ ...draft, [k]: e.target.value })}
            />
            <small>
              {f.parameter} · current {f.value}
            </small>
          </label>
        ))}
      </div>
      <button
        disabled={!enabled || busy || !changes.length}
        onClick={() =>
          run(async () => {
            const values = Object.fromEntries(changes.map(([k]) => [k, Number(draft[k])]));
            if (Object.values(values).some((n) => !Number.isFinite(n) || n <= 0))
              throw Error('Enter positive values for changed fields.');
            preview(await vehicle(id, 'setup/aircraft/preview', { firstSeenAtMs: session, values }));
          })
        }
      >
        Review changes ({changes.length})
      </button>
      <button disabled={busy || !changes.length} onClick={() => set({})}>
        Reset edits
      </button>
      {feedback}
    </details>
  );
}
