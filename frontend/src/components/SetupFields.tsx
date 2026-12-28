import type { Fields } from '../contracts.ts';
import { toggleFlag } from '../planning/parameterChoices.ts';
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
const safetyGroups: Record<string, string[][]> = {
  'Ground station': [
    ['FS_GCS_ENABLE', 'Link loss action'],
    ['FS_GCS_TIMEOUT', 'Timeout'],
    ['NAV_DLL_ACT', 'Link loss action'],
    ['COM_DL_LOSS_T', 'Timeout'],
    ['COM_DLL_EXCEPT', 'Mode exceptions'],
    ['FS_OPTIONS', 'Failsafe options'],
  ],
  Radio: [
    ['FS_THR_ENABLE', 'Throttle failsafe'],
    ['FS_THR_VALUE', 'Threshold (µs)'],
    ['NAV_RCL_ACT', 'Signal loss action'],
    ['COM_RC_LOSS_T', 'Timeout'],
    ['COM_RCL_EXCEPT', 'Mode exceptions'],
  ],
  Battery: [
    ['BATT_FS_LOW_ACT', 'Low action'],
    ['BATT_LOW_VOLT', 'Low voltage'],
    ['BATT_LOW_MAH', 'Low capacity'],
    ['BATT_FS_CRT_ACT', 'Critical action'],
    ['BATT_CRT_VOLT', 'Critical voltage'],
    ['BATT_CRT_MAH', 'Critical capacity'],
    ['COM_LOW_BAT_ACT', 'Low action'],
    ['BAT_LOW_THR', 'Low threshold'],
    ['BAT_CRIT_THR', 'Critical threshold'],
    ['BAT_EMERGEN_THR', 'Emergency threshold'],
  ],
  Geofence: [...fields.safety!, ['FENCE_ACTION', 'Breach action'], ['FENCE_TYPE', 'Fence types']],
  'Return and land': [...fields.return!, ['RTL_ALT_FINAL', 'Final altitude'], ['RTL_SPEED', 'Return speed']],
  'Arming checks': [
    ['ARMING_CHECK', 'Checks'],
    ['ARMING_SKIPCHK', 'Skipped checks'],
    ['ARMING_REQUIRE', 'Arming required'],
    ['COM_ARM_WO_GPS', 'GPS requirement'],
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
  const safety = ['safety', 'return', 'failsafes'].includes(section);
  const groups = safety ? safetyGroups : { [section]: fields[section] };
  const available = (safety ? Object.values(safetyGroups).flat() : fields[section])?.filter(
    ([name]: any[]) => parameters[name],
  );
  if (!available) return null;
  if (!available.length)
    return section === 'airframe' ? null : <p>No matching settings reported by this controller.</p>;
  const changes = available.filter(
    ([name]: any[]) => Object.hasOwn(draft, name) && Number(draft[name]) !== parameters[name].value,
  );
  return (
    <form
      className={safety ? 'safety-grid' : 'setup-form'}
      onSubmit={(event) => {
        event.preventDefault();
        if (enabled && changes.length)
          review(Object.fromEntries(changes.map(([name]: any[]) => [name, Number(draft[name])])));
      }}
    >
      {Object.entries(groups).map(([title, rows]) => {
        const visible = rows?.filter(([key]) => key && parameters[key]);
        if (!visible?.length) return null;
        return (
          <div className={safety ? 'safety-card' : 'setup-form'} key={title}>
            {safety && <h3>{title}</h3>}
            {visible.map(([name, label]: any[]) => {
              const p = parameters[name],
                choice = choices[name],
                value = draft[name] ?? p.value;
              const options = choice.options.length
                ? choice.options
                : /^(RCMAP_|RC_MAP_|MODE_CH|FLTMODE_CH)/.test(name)
                  ? Array.from({ length: 19 }, (_, i) => [i, i ? 'Channel ' + i : 'Disabled'])
                  : [];
              const disabled = !enabled || choice.readOnly;
              if (choice.bits.length)
                return (
                  <details key={name}>
                    <summary>
                      {label} · {value}
                    </summary>
                    {choice.bits.map(([index, text]: [number, string]) => (
                      <label key={index} className="safety-flag">
                        <input
                          type="checkbox"
                          disabled={disabled}
                          checked={!!(Number(value) & (1 << index))}
                          onChange={() =>
                            set({ ...draft, [name]: String(toggleFlag(String(value), Number(index), p.wireType)) })
                          }
                        />
                        {text}
                      </label>
                    ))}
                  </details>
                );
              return (
                <label key={name} title={name} className="setup-line">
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
          </div>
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
