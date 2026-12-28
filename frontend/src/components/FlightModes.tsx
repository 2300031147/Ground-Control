import React from 'react';
import { Save } from 'lucide-react';
import { FLIGHT_MODE_OPTIONS } from '../planning/setupOptions.ts';
import { activeSlot, type FlightMode, type ModeChannel } from '../planning/flightModes.ts';

interface Props {
  modeChannel: ModeChannel;
  setModeChannel: (channel: ModeChannel) => void;
  flightModes: FlightMode[];
  setFlightModes: React.Dispatch<React.SetStateAction<FlightMode[]>>;
  disabled: boolean;
  supportsSimple: boolean;
  modePwm?: number | null;
  handleSaveFlightModes: () => void;
}

export function FlightModes({
  modeChannel,
  setModeChannel,
  flightModes,
  setFlightModes,
  disabled,
  supportsSimple,
  modePwm,
  handleSaveFlightModes,
}: Props) {
  const activeModeSlot = activeSlot(modePwm);
  return (
    <div className="cal-panel-stack">
      <div className="cal-header-row">
        <div>
          <h2 className="cal-title">Flight Modes</h2>
          <p className="cal-desc">Assign flight modes to the positions of your radio switch.</p>
        </div>
        <button
          type="button"
          className="btn-primary"
          disabled={
            disabled ||
            modeChannel === '' ||
            flightModes.length !== 6 ||
            flightModes.some((m) => m.modeCode === '')
          }
          onClick={handleSaveFlightModes}
        >
          <Save size={13} /> Save Flight Modes
        </button>
      </div>

      <div className="setup-form mode-switches">
        <label className="setup-line">
          <span>Switch channel</span>
          <select
            className="site-select"
            value={modeChannel}
            onChange={(e) => setModeChannel(e.target.value === '' ? '' : Number(e.target.value))}
          >
            <option value="">—</option>
            <option value={0}>Disabled</option>
            {Array.from({ length: 14 }, (_, i) => i + 5).map((ch) => (
              <option key={ch} value={ch}>
                Channel {ch}
              </option>
            ))}
          </select>
        </label>
        <p className="cal-desc">
          {modeChannel === 0
            ? 'Switch disabled'
            : modePwm == null
              ? 'No switch signal'
              : modePwm + ' µs · Position ' + activeModeSlot}
        </p>
        {flightModes.map((slot) => (
          <div
            key={slot.slot}
            className="setup-line"
            aria-current={modeChannel !== 0 && slot.slot === activeModeSlot}
          >
            <span>
              Position {slot.slot} <small>{slot.range}</small>
            </span>
            <select
              aria-label={'Position ' + slot.slot}
              className="site-select"
              style={{ flex: 1 }}
              value={slot.modeCode}
              onChange={(e) => {
                const code = Number(e.target.value);
                setFlightModes((prev) => prev.map((m) => (m.slot === slot.slot ? { ...m, modeCode: code } : m)));
              }}
            >
              {!FLIGHT_MODE_OPTIONS.some((m) => m.code === slot.modeCode) && (
                <option value={slot.modeCode}>Mode {slot.modeCode}</option>
              )}
              {FLIGHT_MODE_OPTIONS.map((opt) => (
                <option key={opt.code} value={opt.code}>
                  {opt.name}
                </option>
              ))}
            </select>

            <label>
              <input
                type="checkbox"
                disabled={!supportsSimple}
                checked={slot.simple}
                onChange={(e) =>
                  setFlightModes((prev) =>
                    prev.map((m) => (m.slot === slot.slot ? { ...m, simple: e.target.checked } : m)),
                  )
                }
              />
              Simple
            </label>
          </div>
        ))}
      </div>
    </div>
  );
}
