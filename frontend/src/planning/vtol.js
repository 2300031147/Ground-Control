// Additional planning estimate. The aircraft's mission checker remains authoritative.
export function transition(family, limits, heading, length, wind, from) {
  const px = family === 'px4';
  const speed = px ? limits?.FW_AIRSPD_TRIM : (limits?.AIRSPEED_CRUISE ?? limits?.TRIM_ARSPD_CM / 100);
  const radius = px ? limits?.NAV_ACC_RAD : limits?.WP_RADIUS;
  const decel = px ? limits?.VT_B_DEC_MSS : limits?.Q_TRANS_DECEL;
  if (![speed, radius, decel].every((n) => Number.isFinite(n) && n > 0))
    throw Error('Sync airspeed, braking and waypoint radius parameters.');
  if (![heading, length, wind, from].every(Number.isFinite) || wind < 0 || length <= 0)
    throw Error('Check wind and approach inputs.');
  const a = ((from - heading) * Math.PI) / 180;
  const cross = Math.abs(wind * Math.sin(a)),
    tail = -wind * Math.cos(a);
  if (cross >= speed || Math.sqrt(speed ** 2 - cross ** 2) <= -tail)
    throw Error('Wind exceeds estimated track capability.');
  // Never shorten the still-air stopping allowance for a headwind.
  const ground = speed + Math.max(0, tail);
  const orbit = !px && limits.Q_OPTIONS & 16 ? Math.abs(limits.Q_FW_LND_APR_RAD || limits.WP_LOITER_RAD) : 0;
  if (!px && limits.Q_OPTIONS & 16 && !(orbit > 0)) throw Error('Sync the fixed-wing loiter radius.');
  const required = radius + ground ** 2 / (2 * decel) + orbit * (1 + Math.PI / 2);
  const margin = length - required;
  const timeout =
    px &&
    (!(limits.MPC_XY_CRUISE > 0 && limits.VT_B_TRANS_DUR > 0) ||
      (ground - limits.MPC_XY_CRUISE) / decel > limits.VT_B_TRANS_DUR);
  return { required, margin, cross, tail, timeout, pass: margin > 0 && !timeout };
}
export function checkFinal(items, family, limits, settings) {
  const a = items.at(-2),
    b = items.at(-1);
  if (!a || a.command !== 16 || b.command !== 85) throw Error('Expected direct VTOL approach.');
  const north = (b.latDeg - a.latDeg) * 111195,
    east = (b.lonDeg - a.lonDeg) * 111195 * Math.cos(((a.latDeg + b.latDeg) * Math.PI) / 360);
  const report = transition(
    family,
    limits,
    (Math.atan2(east, north) * 180) / Math.PI,
    Math.hypot(north, east),
    settings.windMS,
    settings.windFromDeg,
  );
  if (!report.pass)
    throw Error(
      report.timeout
        ? 'Review back-transition duration and wind.'
        : 'Lengthen the final approach for wind and braking.',
    );
  return report;
}

// Use the tangent exit for signed loiter radii, matching the terrain sampler.
export function fixedWingFinal(items, family, limits, settings) {
  const a = items.at(-2),
    b = items.at(-1),
    px = family === 'px4';
  if (!a || a.command !== (px ? 31 : 16) || b.command !== 21) throw Error('Check fixed-wing final geometry.');
  const speed = px ? limits.FW_AIRSPD_TRIM : (limits.AIRSPEED_CRUISE ?? limits.TRIM_ARSPD_CM / 100);
  const north = (b.latDeg - a.latDeg) * 111195,
    east = (b.lonDeg - a.lonDeg) * 111195 * Math.cos((a.latDeg * Math.PI) / 180);
  const distance = Math.hypot(north, east),
    radius = px ? a.param2 : 0;
  const run = Math.sqrt(distance ** 2 - radius ** 2),
    drop = a.altM - b.altM;
  const { windMS, windFromDeg } = settings;
  if (
    ![run, drop, windMS, windFromDeg, speed].every(Number.isFinite) ||
    !(run > 0 && drop > 0 && windMS >= 0 && speed > 0)
  )
    throw Error('Check final distance, wind and synced trim speed.');
  const course = Math.atan2(east, north) + Math.asin(radius / distance);
  const angle = (windFromDeg * Math.PI) / 180 - course;
  const cross = Math.abs(windMS * Math.sin(angle)),
    tail = -windMS * Math.cos(angle);
  const ground = Math.sqrt(speed ** 2 - cross ** 2) + tail;
  if (cross >= speed || !(ground > 0)) throw Error('Wind exceeds estimated final track capability.');
  const sink = (ground * drop) / run;
  const maxSink = px ? limits.FW_T_SINK_MAX : limits.TECS_SINK_MAX;
  if (!(maxSink > 0) || sink > maxSink) throw Error('Check synced sink limit and wind-adjusted final descent.');
  const flareTime = px ? limits.FW_LND_FL_TIME : limits.LAND_FLARE_SEC;
  const flareHeight = px ? limits.FW_LND_FLALT : limits.LAND_FLARE_ALT;
  const flare = Math.max((flareTime ?? 0) * sink, flareHeight ?? 0);
  if (flare >= drop) throw Error('Approach begins inside the estimated flare zone.');
  return { ground, cross, tail, sink, flare: flare > 0 ? flare : null };
}
