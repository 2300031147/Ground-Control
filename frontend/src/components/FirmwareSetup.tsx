import { CompassControls } from './CompassCalibration.tsx';
import React, { useState } from 'react';
import { workflows, checkChanges } from '../planning/firmware.ts';
import { Section } from './Tools.tsx';
import type { FlightMap } from '../planning/quickCompass.ts';
import { CompatibilityDashboardPanel } from './firmware/CompatibilityDashboardPanel.tsx';

interface ParameterMeta {
  min?: number;
  max?: number;
  defaultValue?: number | null;
  description?: string;
  units?: string;
  enumValues?: Record<string, string>;
  readOnly?: boolean;
}

interface FirmwareSetupData {
  vehicle: { identity: { firmwareFamily?: string; vehicleKey?: string; componentId?: number } };
  parameters: Record<string, { value: number; metadata?: ParameterMeta }>;
}

export function FirmwareSetup({ data, busy, review }: { data: FirmwareSetupData; busy: boolean; review: (build: () => Record<string, number>) => void }) {
  const family = data.vehicle.identity.firmwareFamily ?? '';
  const groups = workflows(family, data.parameters);
  const [selected, select] = useState(''),
    [edits, set] = useState<Record<string, number>>({});
  const title = groups[selected] ? selected : Object.keys(groups)[0];
  if (!title) return <p>No matching firmware groups in this snapshot.</p>;
  const changes = Object.fromEntries(
    Object.entries(edits).filter(([name, x]) => x !== data.parameters[name]?.value),
  );
  return (
    <div className="tools" style={{ flexShrink: 0 }}>
      <Section title={family === 'px4' ? 'PX4 configuration' : 'ArduPilot configuration'}>
        <div className="tool-row">
          <small>
            Workflow {Object.keys(groups).indexOf(title) + 1} of {Object.keys(groups).length}
          </small>
          {[-1, 1].map((step) => (
            <button
              key={step}
              disabled={busy || !Object.keys(groups)[Object.keys(groups).indexOf(title) + step]}
              onClick={() => {
                if (Object.keys(changes).length && !confirm('Discard unreviewed changes?')) return;
                set({});
                select(Object.keys(groups)[Object.keys(groups).indexOf(title) + step]!);
              }}
            >
              {step === 1 ? 'Next group' : 'Previous group'}
            </button>
          ))}
        </div>
        <select
          aria-label="Firmware workflow"
          value={title}
          onChange={(e) => {
            if (Object.keys(changes).length && !confirm('Discard edits to this group?')) return;
            select(e.target.value);
            set({});
          }}
        >
          {Object.keys(groups).map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
        <p>
          Only reported fields are shown. Verify numeric codes and units against your firmware version. Serial and
          mode changes can interrupt control. Review is available before writing.
        </p>
        <div className="tool-grid" style={{ maxHeight: 230, overflow: 'auto' }}>
          {groups[title]!.map((name: string) => {
            const row = data.parameters[name];
            if (!row) return null;
            const { metadata: m, value } = row,
              v = edits[name] ?? value;
            const update = (x: number) => set({ ...edits, [name]: x });
            return (
              <label key={name} title={m?.description}>
                {name} {m?.units}
                {m?.enumValues && Object.keys(m.enumValues).length ? (
                  <select disabled={busy || m.readOnly} value={v} onChange={(e) => update(Number(e.target.value))}>
                    {!Object.hasOwn(m.enumValues, value) && <option value={value}>{value}</option>}
                    {Object.entries<string>(m.enumValues).map(([code, text]) => (
                      <option key={code} value={code}>
                        {code} · {text}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="number"
                    disabled={busy || m?.readOnly}
                    step="any"
                    value={Number.isFinite(v) ? v : ''}
                    onChange={(e) => update(e.target.valueAsNumber)}
                  />
                )}
              </label>
            );
          })}
        </div>
        <div className="tool-row">
          <button
            disabled={busy || !Object.keys(changes).length}
            onClick={() =>
              review(() => {
                checkChanges(data.parameters, changes);
                return changes;
              })
            }
          >
            Review group changes
          </button>
          <button disabled={busy} onClick={() => set({})}>
            Reset edits
          </button>
        </div>
      </Section>
    </div>
  );
}

interface CalibrationSetupData {
  vehicle: { identity: { firmwareFamily?: string; vehicleKey?: string; componentId?: number } };
  parameters: Record<string, { value: number }>;
  calibrations: Array<{ type: string; supported: boolean; reason?: string }>;
}

interface CompassSpareProps {
  flightMap: FlightMap;
  receivers: readonly unknown[];
  blocked: string;
  gpsPage?: boolean;
}

interface CalibrationChoicesProps {
  setup: CalibrationSetupData | undefined;
  disabled: boolean;
  start: (type: string, options?: Record<string, unknown>) => void;
  compassProps: CompassSpareProps;
}

export function CalibrationChoices({ setup, disabled, start, compassProps }: CalibrationChoicesProps) {
  const [props, removed] = useState(false),
    [battery, disconnected] = useState(false);
  const [mask, selectCompass] = useState(0);
  const px4 = setup?.vehicle.identity.firmwareFamily === 'px4';
  return (
    <div className="tools">
      <Section title="Firmware calibration">
        <p>
          Choose a supported procedure. Follow live firmware prompts and check the final result. Disconnect
          propulsion before bench calibration.
        </p>
        {setup?.calibrations.map(({ type, supported, reason }) => {
          if (type === 'fixed_yaw_compass' && supported)
            return (
              <CompassControls
                key={type}
                fastOnly
                setup={setup}
                disabled={disabled}
                start={start}
                {...compassProps}
              />
            );
          const esc = type === 'esc';
          return (
            <div key={type}>
              {supported && !px4 && type === 'compass' && (
                <label>
                  Compass selection
                  <select value={mask} onChange={(e) => selectCompass(+e.target.value)}>
                    <option value={0}>All eligible compasses</option>
                    {[1, 2, 3].map((n) => {
                      const device = setup.parameters['COMPASS_DEV_ID' + (n === 1 ? '' : n)]?.value;
                      return (device ?? 0) > 0 ? (
                        <option key={n} value={1 << (n - 1)}>
                          Compass {n} · device {device}
                        </option>
                      ) : null;
                    })}
                  </select>
                </label>
              )}
              {supported && esc && px4 && (
                <>
                  <label>
                    <span>
                      <input type="checkbox" checked={props} onChange={(e) => removed(e.target.checked)} />{' '}
                      Propellers removed
                    </span>
                  </label>
                  <label>
                    <span>
                      <input type="checkbox" checked={battery} onChange={(e) => disconnected(e.target.checked)} />{' '}
                      Flight battery disconnected
                    </span>
                  </label>
                </>
              )}
              <button
                disabled={disabled || !supported || (esc && (!px4 || !props || !battery))}
                onClick={() => {
                  if (esc) {
                    removed(false);
                    disconnected(false);
                  }
                  const compass = !px4 && type === 'compass' ? { compassMask: mask } : {};
                  start(type, esc ? { propellersRemoved: true, batteryDisconnected: true } : compass);
                }}
              >
                {type.replaceAll('_', ' ')}
              </button>{' '}
              {!supported && <small>{reason || 'Unavailable'}</small>}
            </div>
          );
        })}
      </Section>
      <CompatibilityDashboard />
    </div>
  );
}

/** Task 026: compatibility view generated from the backend hardware database. */
export function CompatibilityDashboard() {
  return <CompatibilityDashboardPanel />;
}
