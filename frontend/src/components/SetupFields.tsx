import type { Fields } from '../contracts.ts';
import React, { useState } from 'react';

const slots = (prefix: any) => Array.from({ length: 6 }, (_, i) => [prefix + (i + 1), 'Position ' + (i + 1)]);
const battery = [
  ['BATT_MONITOR', 'Monitor'],
  ['BATT_CAPACITY', 'Capacity'],
  ['BAT1_N_CELLS', 'Cell count'],
  ['BAT1_CAPACITY', 'Capacity'],
  ['BAT1_V_EMPTY', 'Empty cell voltage'],
  ['BAT1_V_CHARGED', 'Full cell voltage'],
];
const fields: Record<string, string[][]> = {
  airframe: [
    ['AHRS_ORIENTATION', 'Board orientation'],
    ['SENS_BOARD_ROT', 'Board orientation'],
  ],
  flight_modes: [
    ['RC_MAP_FLTMODE', 'Switch channel'],
    ['MODE_CH', 'Switch channel'],
    ['FLTMODE_CH', 'Switch channel'],
    ...slots('COM_FLTMODE'),
    ...slots('MODE'),
    ...slots('FLTMODE'),
  ],
  receiver: ['ROLL', 'PITCH', 'THROTTLE', 'YAW'].flatMap((axis) =>
    ['RCMAP_', 'RC_MAP_'].map((prefix) => [prefix + axis, axis[0] + axis.slice(1).toLowerCase()]),
  ),
  sensorParams: [
    ['COMPASS_USE', 'Primary compass'],
    ['COMPASS_USE2', 'Second compass'],
    ['COMPASS_USE3', 'Third compass'],
    ['INS_GYRO_FILTER', 'Gyro filter'],
    ['INS_ACCEL_FILTER', 'Acceleration filter'],
    ['IMU_GYRO_CUTOFF', 'Gyro cutoff'],
    ['IMU_ACCEL_CUTOFF', 'Acceleration cutoff'],
  ],
  gps: [
    ['GPS1_TYPE', 'Primary receiver'],
    ['GPS_TYPE', 'Primary receiver'],
    ['GPS2_TYPE', 'Second receiver'],
    ['GPS_AUTO_SWITCH', 'Receiver switching'],
    ['GPS_1_CONFIG', 'Primary port'],
    ['GPS_2_CONFIG', 'Second port'],
  ],
  battery,
  power: battery,
  safety: [
    ['FENCE_ENABLE', 'Geofence'],
    ['FENCE_RADIUS', 'Fence radius'],
    ['FENCE_ALT_MAX', 'Maximum altitude'],
    ['GF_ACTION', 'Fence action'],
    ['GF_MAX_HOR_DIST', 'Maximum distance'],
    ['GF_MAX_VER_DIST', 'Maximum altitude'],
  ],
  failsafes: [
    ['FS_THR_ENABLE', 'Radio loss'],
    ['FS_GCS_ENABLE', 'Ground station loss'],
    ['BATT_FS_LOW_ACT', 'Low battery'],
    ['BATT_FS_CRT_ACT', 'Critical battery'],
    ['NAV_RCL_ACT', 'Radio loss'],
    ['NAV_DLL_ACT', 'Data link loss'],
    ['COM_LOW_BAT_ACT', 'Low battery'],
  ],
  return: [
    ['RTL_ALT', 'Return altitude'],
    ['RTL_ALT_M', 'Return altitude'],
    ['RTL_RETURN_ALT', 'Return altitude'],
    ['RTL_DESCEND_ALT', 'Descent altitude'],
    ['RTL_LOIT_TIME', 'Loiter time'],
    ['MPC_LAND_SPEED', 'Landing speed'],
    ['LAND_SPEED', 'Landing speed'],
  ],
  ports: Array.from({ length: 9 }, (_, i) => [
    ['SERIAL' + i + '_PROTOCOL', 'Port ' + i + ' protocol'],
    ['SERIAL' + i + '_BAUD', 'Port ' + i + ' speed'],
    ['MAV_' + i + '_CONFIG', 'MAVLink ' + i + ' port'],
  ]).flat(),
  payload: [
    ['CAM1_TYPE', 'Camera'],
    ['MNT1_TYPE', 'Gimbal'],
    ['TRIG_MODE', 'Trigger mode'],
    ['TRIG_INTERVAL', 'Trigger interval'],
    ['MNT_MODE_IN', 'Control input'],
  ],
  logging: [
    ['LOG_DISARMED', 'Log while disarmed'],
    ['LOG_FILE_DSRMROT', 'Rotate on disarm'],
    ['SDLOG_MODE', 'Logging mode'],
  ],
  scripting: [
    ['SCR_ENABLE', 'Enable scripting'],
    ['SCR_HEAP_SIZE', 'Heap size'],
  ],
};
interface SetupFieldsProps {
  section: string;
  parameters: Fields;
  choices: any;
  enabled: boolean;
  review: any;
}

export default function SetupFields({ section, parameters, choices, enabled, review }: SetupFieldsProps) {
  const [draft, set] = useState<Fields>({});
  const available = fields[section]?.filter(([name]: any[]) => parameters[name]);
  if (!available) return null;
  if (!available.length)
    return section === 'airframe' ? null : <p>No matching settings reported by this controller.</p>;
  const changes = available.filter(
    ([name]: any[]) => Object.hasOwn(draft, name) && Number(draft[name]) !== parameters[name].value,
  );
  return (
    <form
      className="setup-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (enabled && changes.length)
          review(Object.fromEntries(changes.map(([name]: any[]) => [name, Number(draft[name])])));
      }}
    >
      {available.map(([name, label]: any[]) => {
        const p = parameters[name],
          choice = choices[name],
          value = draft[name] ?? p.value;
        const options = choice.options.length
          ? choice.options
          : /^(RCMAP_|RC_MAP_|MODE_CH|FLTMODE_CH)/.test(name)
            ? Array.from({ length: 19 }, (_, i) => [i, i ? 'Channel ' + i : 'Disabled'])
            : [];
        const disabled = !enabled || choice.readOnly || !!choice.bits.length;
        return (
          <label key={name} className="setup-line">
            <span>
              {label} {p.metadata?.units && ' (' + p.metadata.units + ')'}
            </span>
            {options.length ? (
              <select
                disabled={disabled}
                value={value}
                onChange={(e) => set({ ...draft, [name]: e.target.value })}
              >
                {!options.some(([v]: any[]) => Number(v) === Number(value)) && (
                  <option disabled value={value}>
                    Current ({value})
                  </option>
                )}
                {options.map(([v, text]: any[]) => (
                  <option key={v} value={v} disabled={/\bremoved\b/i.test(text)}>
                    {text}
                  </option>
                ))}
              </select>
            ) : (
              <input
                className="site-select"
                type="number"
                required
                step={p.wireType === 9 ? 'any' : 1}
                disabled={disabled}
                value={value}
                onChange={(e) => set({ ...draft, [name]: e.target.value })}
              />
            )}
          </label>
        );
      })}
      {Object.keys(draft).length > 0 && (
        <button className="btn-primary" disabled={!enabled || !changes.length}>
          Review changes
        </button>
      )}
    </form>
  );
}
