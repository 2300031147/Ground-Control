// Never guess an enum from the firmware family. Catalogs differ by release.
export function copter(identity) {
  return identity?.firmwareFamily === 'ardupilot' && [2, 3, 4, 13, 14, 15, 29, 35].includes(identity.mavType);
}
const groups = {
  px4: {
    'Airframe and orientation': /^(SYS_AUTOSTART|SENS_BOARD_|CA_AIRFRAME)/,
    'Flight mode switch': /^(RC_MAP_FLTMODE|COM_FLTMODE\d+)$/,
    'Battery calibration': /^BAT\d+_(V_DIV|A_PER_V|V_EMPTY|V_CHARGED|N_CELLS|CAPACITY|SOURCE)$/,
    'Collision prevention': /^(CP_|MPC_OBS|COM_OBS)/,
    'Link loss and battery':
      /^(COM_(RC_LOSS|DL_LOSS|LOW_BAT|RCL_EXCEPT)|NAV_(RCL|DLL)_ACT|BAT_(LOW|CRIT|EMERGEN))/,
    'Return and landing': /^(RTL_|MPC_LAND|LND_)/,
    'Radio mapping': /^RC_MAP_/,
    'Serial assignment': /^(SER_.*_BAUD|MAV_\d+_(CONFIG|MODE|RATE)|GPS_\d+_CONFIG)/,
    'Multicopter tuning': /^MC_(ROLL|PITCH|YAW)/,
    'Fixed wing tuning': /^FW_(R_|P_|YR_|AIRSPD)/,
  },
  ardupilot: {
    'Frame and orientation': /^(FRAME_CLASS|FRAME_TYPE|AHRS_ORIENTATION|Q_FRAME_CLASS|Q_FRAME_TYPE)$/,
    'Mode switch': /^(FLTMODE[1-6]|FLTMODE_CH|MODE[1-6]|MODE_CH|SIMPLE|SUPER_SIMPLE)$/,
    'Battery calibration': /^BATT\d*_(MONITOR|VOLT_MULT|AMP_PERVLT|CAPACITY|AMP_OFFSET)$/,
    'Battery failsafes': /^BATT\d*_(LOW_VOLT|CRT_VOLT|LOW_MAH|CRT_MAH|FS_LOW_ACT|FS_CRT_ACT)$/,
    'Radio and link loss': /^(FS_(THR|GCS|OPTIONS|TIMEOUT)|THR_FAILSAFE|THR_FS_VALUE)/,
    'Collision and proximity': /^(AVOID_|PRX\d*_|OA_)/,
    'Return and landing': /^(RTL_|LAND_|Q_RTL|Q_LAND)/,
    'Radio mapping': /^RCMAP_/,
    'Serial assignment': /^SERIAL\d+_(BAUD|PROTOCOL|OPTIONS)$/,
    'Copter tuning': /^ATC_RAT_(RLL|PIT|YAW)_(P|I|D|FF)$/,
    'Plane tuning': /^(RLL2SRV_|PTCH2SRV_|TECS_|ARSPD_)/,
    'Rover tuning': /^ATC_(STR|SPEED|BRAKE)/,
    'Sub depth and leak': /^(SURFACE_DEPTH|LEAK|FS_LEAK|BARO_EXT|MOT_FV)/,
    'Mount and camera': /^(MNT1_|CAM1_)/,
  },
};
export function workflows(family, parameters) {
  const result = {};
  for (const [title, re] of Object.entries(groups[family] ?? {})) {
    const names = Object.keys(parameters)
      .filter((n) => re.test(n))
      .sort();
    if (names.length) result[title] = names;
  }
  for (const name of Object.keys(parameters)) {
    const output =
      family === 'ardupilot'
        ? name.match(/^(SERVO\d+)_(MIN|MAX|TRIM|REVERSED|FUNCTION)$/)
        : family === 'px4'
          ? name.match(/^(PWM_(?:MAIN|AUX))_(?:FUNC|MIN|MAX|DIS|FAIL)(\d+)$/)
          : null;
    if (output)
      (result['Output ' + output[1] + (output[2] && family === 'px4' ? ' ' + output[2] : '')] ??= []).push(name);
  }
  return result;
}
export function checkChanges(parameters, changes) {
  const val = (n) => changes[n] ?? parameters[n]?.value;
  for (const [key, value] of Object.entries(changes)) {
    const p = parameters[key],
      m = p?.metadata;
    if (
      !p ||
      m?.readOnly ||
      !Number.isFinite(value) ||
      (m?.min != null && value < m.min) ||
      (m?.max != null && value > m.max)
    )
      throw Error('Invalid value for ' + key);
    const servo = key.match(/^(SERVO\d+)_/);
    if (servo) {
      const [min, trim, max] = ['MIN', 'TRIM', 'MAX'].map((x) => val(servo[1] + '_' + x));
      if (min >= max || trim < min || trim > max) throw Error('Check minimum, trim and maximum for ' + servo[1]);
    }
    const pwm = key.match(/^(PWM_(?:MAIN|AUX))_\w+?(\d+)$/);
    if (pwm && val(pwm[1] + '_MIN' + pwm[2]) >= val(pwm[1] + '_MAX' + pwm[2]))
      throw Error('Check PWM min and max.');
  }
}
