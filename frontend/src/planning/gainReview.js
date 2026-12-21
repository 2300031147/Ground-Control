const gains = {
  ardupilot: /^((ATC|Q_A)_(RAT|ANG|ACC)_|(RLL|PTCH|YAW)_RATE_)/,
  px4: /^(MC_(ROLL|PITCH|YAW)|FW_(RR|PR|YR)_)/,
};
export function gainSnapshot(id, { vehicle, parameters, indexed }) {
  const { firmwareFamily, firmwareVersion, mavType } = vehicle.identity;
  const filter = gains[firmwareFamily];
  if (!indexed || !filter || vehicle.armed !== false) throw Error('A complete disarmed snapshot is required.');
  const rows = Object.values(parameters)
    .filter((p) => filter.test(p.name) && Number.isFinite(p.value))
    .map(({ name, value, wireType }) => ({ name, value, wireType }));
  if (!rows.length) throw Error('No supported gains found.');
  return { key: JSON.stringify([id, vehicle.firstSeenAtMs, firmwareFamily, firmwareVersion, mavType]), rows };
}
export function compareGains(before, after) {
  if (before.key !== after.key) throw Error('Vehicle or firmware changed. Capture a new baseline.');
  const current = new Map(after.rows.map((p) => [p.name, p]));
  return before.rows.flatMap((p) => {
    const next = current.get(p.name);
    if (!next || next.wireType !== p.wireType) throw Error('Gain list changed. Capture a new baseline.');
    return next.value === p.value ? [] : [{ name: p.name, before: p.value, after: next.value }];
  });
}

export function reviewedGains(baseline, candidate, fresh, restore) {
  const changes = compareGains(baseline, candidate);
  if (!changes.length || compareGains(candidate, fresh).length || fresh.rows.length !== candidate.rows.length)
    throw Error('Gains changed or no differences. Compare again before review.');
  return Object.fromEntries(changes.map((p) => [p.name, restore ? p.before : p.after]));
}
