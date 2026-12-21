import { GcsError } from '../../models/index.js';
import type { MissionPlan } from './index.js';
import type { VehicleRegistry } from '../../vehicle/index.js';

export function landingCheck(plan: MissionPlan, s: ReturnType<VehicleRegistry['getSession']>) {
  const a = plan.items,
    { firmwareFamily: f, mavType: t } = s.identity;
  if (plan.type !== 'mission' || !a.some((i) => [21, 85, 189].includes(i.command))) return null;
  function requireCheck(ok: unknown, msg: string) {
    if (!ok) throw new GcsError('VALIDATION_ERROR', msg);
  }
  const envelope=plan.landingEnvelope;
  if(envelope){
    requireCheck(envelope.crosswindMps<=envelope.maxCrosswindMps,'Crosswind exceeds the aircraft limit');
    requireCheck(envelope.tailwindMps<=envelope.maxTailwindMps,'Tailwind exceeds the aircraft limit');
  }
  const end = a.at(-1)!;
  const vtol = end.command === 85;
  const quadPlane =
    f === 'ardupilot' && [1, 19, 20, 21, 22, 23, 24].includes(t) && s.parameterCache.get('Q_ENABLE')?.value === 1;
  const pxVtol = f === 'px4' && [19, 20, 21, 22, 23, 24].includes(t);
  requireCheck(
    (vtol || end.command === 21) && a.filter((i) => [21, 85].includes(i.command)).length === 1,
    'Use exactly one terminal LAND or VTOL_LAND.',
  );
  const markers = a.filter((i) => i.command === 189);
  if (vtol) requireCheck(quadPlane || pxVtol, 'VTOL_LAND requires a PX4 VTOL or enabled ArduPilot QuadPlane');
  else requireCheck(!pxVtol && !quadPlane, 'Use VTOL_LAND for this aircraft');
  if ([2, 3, 4, 13, 14, 15, 29, 35].includes(t) && !markers.length) {
    requireCheck([3, 6].includes(end.frame) && end.altM === 0, 'Use a relative LAND at zero for rotorcraft');
    requireCheck(!envelope?.reserveM,'Use a horizontal reserve only for fixed-wing or VTOL approaches');
    return 'Rotorcraft LAND checked. Confirm the touchdown area and descent settings.';
  }
  requireCheck(
    vtol || (t === 1 && (f === 'px4' || f === 'ardupilot')),
    'Unsupported aircraft or firmware for this landing sequence',
  );
  const px = f === 'px4',
    approach = a.at(-2);
  const rtl = s.parameterCache.get('RTL_AUTOLAND')?.value;
  if (!px && markers.length)
    requireCheck(rtl !== 0, 'LAND_START conflicts with disabled RTL_AUTOLAND. Remove the marker and revalidate.');
  if (!px && !markers.length) requireCheck(rtl !== 1 && rtl !== 2, 'RTL_AUTOLAND requires LAND_START');
  const marked = markers.length === 1 && a.at(-3)?.command === 189;
  requireCheck(
    (marked || (!px && !markers.length)) && approach?.command === (px && !vtol ? 31 : 16),
    vtol
      ? px
        ? 'Expected LAND_START → approach waypoint → VTOL_LAND'
        : 'Expected a direct approach waypoint followed by VTOL_LAND'
      : px
        ? 'Expected LAND_START → LOITER_TO_ALT → LAND'
        : 'Expected an approach waypoint followed by LAND',
  );
  requireCheck(
    a
      .slice(marked ? -3 : -2)
      .every((i) => ([3, 6].includes(i.frame) || (px && i.command === 189 && i.frame === 2)) && i.autocontinue),
    'Use relative altitudes and auto-continue throughout the approach',
  );
  if (quadPlane) requireCheck(rtl !== undefined, 'Sync RTL_AUTOLAND before validating QuadPlane landings');
  const start = approach!,
    drop = start.altM - end.altM;
  const rad = Math.PI / 180,
    dy = (start.latDeg - end.latDeg) * 111195,
    dx = (start.lonDeg - end.lonDeg) * 111195 * Math.cos(((start.latDeg + end.latDeg) * rad) / 2);
  const distance = Math.hypot(dx, dy),
    r = px && !vtol ? Math.abs(start.param2) : 0;
  requireCheck(
    drop > 0 && distance > r && distance <= 50000 && Math.abs(end.latDeg) <= 85,
    'Invalid descent, radius or approach distance',
  );
  const run = Math.sqrt(distance ** 2 - r ** 2)-(envelope?.reserveM??0);
  requireCheck(run>0,'Reserve consumes the approach');
  const angle = Math.atan2(drop, run) / rad;
  function param(name: string, legacy?: string) {
    const v = s.parameterCache.get(name)?.value ?? (legacy ? (s.parameterCache.get(legacy)?.value ?? 0) / 100 : 0);
    requireCheck(Number.isFinite(v) && v > 0, 'Sync a positive ' + name + ' limit before landing validation');
    return v;
  }
  const speed = px ? param('FW_AIRSPD_TRIM') : param('AIRSPEED_CRUISE', 'TRIM_ARSPD_CM');
  requireCheck((envelope?.crosswindMps??0)<speed,'Crosswind exceeds trim speed');
  // Use the adverse along-track component without crediting any headwind.
  const groundSpeed=speed+(envelope?.tailwindMps??0);
  if (vtol) {
    const flags=px?0:s.parameterCache.get('Q_OPTIONS')?.value;
    requireCheck(Number.isInteger(flags),'Sync Q_OPTIONS for the QuadPlane approach');
    const orbit=!!(Number(flags)&16),early=!!(Number(flags)&65536);
    requireCheck(!(orbit&&early),'Review combined Q_OPTIONS approach modes separately');
    requireCheck(end.param1===0&&end.param2===0&&end.param3===0,'Unsupported VTOL landing options');
    requireCheck(orbit?end.altM>0:end.altM===0,orbit?'Q_OPTIONS fixed-wing approach needs a positive loiter altitude':'Use zero command altitude relative to home elevation');
    let mode=early?'early VTOL transition':'direct transition';
    requireCheck(
      start.param1 === 0 && start.param2 === 0 && start.param3 === 0,
      'Use a direct approach waypoint without hold or pass radius',
    );
    const decel = param(px ? 'VT_B_DEC_MSS' : 'Q_TRANS_DECEL');
    const brake = groundSpeed ** 2 / (2 * decel);
    const acceptance = param(px ? 'NAV_ACC_RAD' : 'WP_RADIUS');
    requireCheck(
      run > brake + acceptance,
      'Insufficient VTOL transition distance at trim speed including waypoint acceptance',
    );
    if (px) {
      const duration = param('VT_B_TRANS_DUR'),
        cruise = param('MPC_XY_CRUISE');
      requireCheck(
        (speed - cruise) / decel <= duration,
        'Back-transition may time out before multicopter cruise speed',
      );
    }else if(orbit){
      const configured=s.parameterCache.get('Q_FW_LND_APR_RAD')?.value;
      requireCheck(Number.isFinite(configured),'Sync Q_FW_LND_APR_RAD');
      const radius=Math.abs(configured||s.parameterCache.get('WP_LOITER_RAD')?.value||0);
      const bank=param('ROLL_LIMIT_DEG','LIM_ROLL_CD');
      requireCheck(bank<90&&radius>=speed**2/(9.80665*Math.tan(bank*rad)),'Approach orbit too tight for trim speed and bank limit');
      requireCheck(run>radius*(1+Math.PI/2)+brake+acceptance,'Increase final distance for approach orbit, turn and transition');
      mode='fixed-wing approach, orbit radius '+radius+' m, loiter altitude '+end.altM+' m above home';
    }else if(early){
      const cruise=param('Q_WP_SPD','Q_WP_SPEED');
      mode='early VTOL transition, allow at least '+Math.ceil(run/cruise)+' s at planned multicopter speed plus reserve';
    }
    return (
      f +
      ' VTOL approach · '+mode+' · ' +
      run.toFixed(1) +
      ' m · estimated braking ' +
      brake.toFixed(1) +
      ' m at ' +
      groundSpeed +
      ' m/s · ' +
      (orbit?'Verify turn space and pad elevation.':start.altM.toFixed(1)+' m approach height relative to home. Check pad elevation.')
    );
  }
  const sink = (groundSpeed * drop) / run;
  const flareTime=s.parameterCache.get(px?'FW_LND_FL_TIME':'LAND_FLARE_SEC')?.value;
  const flareAlt=s.parameterCache.get(px?'FW_LND_FLALT':'LAND_FLARE_ALT')?.value;
  if(flareTime && flareTime>0) requireCheck(run/groundSpeed>flareTime,'Approach starts inside the flare time window');
  if(flareAlt && flareAlt>0) requireCheck(drop>flareAlt,'Approach starts below flare height');
  if (px) {
    requireCheck(start.param4 === 1 && r > 0, 'Use explicit loiter radius and tangent exit');
    const bank = param('FW_R_LIM');
    requireCheck(
      bank < 90 && r >= speed ** 2 / (9.80665 * Math.tan(bank * rad)),
      'Loiter radius requires excessive bank at trim speed',
    );
    if(envelope&&s.parameterCache.has('FW_T_SINK_MAX')) requireCheck(sink<=param('FW_T_SINK_MAX'),'Estimated descent exceeds FW_T_SINK_MAX');
    requireCheck(angle <= param('FW_LND_ANG'), 'Approach exceeds FW_LND_ANG');
  } else requireCheck(sink <= param('TECS_SINK_MAX'), 'Estimated descent exceeds TECS_SINK_MAX');
  return (
    f +
    ' approach · ' +
    run.toFixed(1) +
    ' m · ' +
    angle.toFixed(2) +
    '° · ' +
    sink.toFixed(2) +
    ' m/s descent at ' +
    groundSpeed +
    ' m/s estimated groundspeed. Verify terrain, wind, flare and runway independently.'
  );
}
