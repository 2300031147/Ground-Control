// Keep absent values blank. Zero is a valid controller reading.
export function setupFields(parameters: Record<string, { value: number }>) {
  const declination = parameters.COMPASS_DEC?.value;
  return {
    declinationDeg: declination == null ? '' : String((declination * 180) / Math.PI),
    compassOrientation: String(parameters.COMPASS_ORIENT?.value ?? ''),
    battCapacityMah: String(parameters.BATT_CAPACITY?.value ?? ''),
    lowVoltWarn: String(parameters.BATT_LOW_VOLT?.value ?? ''),
    critVoltFail: String(parameters.BATT_CRT_VOLT?.value ?? ''),
  };
}
