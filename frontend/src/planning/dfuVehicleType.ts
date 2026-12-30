// Aircraft-type propagation for DFU recovery (Prompt 13).
//
// The validated type has two legitimate sources, in priority order:
//   1. the offline library record bound to the exact firmware bytes by
//      SHA-256 (reviewed provenance — the same claim Prompt 10 allows
//      for version/target), and
//   2. the operator's explicit selection for raw .dfu/.hex files, which
//      carry no identity of their own.
// The recorded value is compared at startup verification against the
// live MAV_TYPE (backend `vehicleTypeFromMavType` / frontend
// `vehicleFamily`, which share this exact vocabulary). Anything outside
// the known set is not a vehicle type a MAV_TYPE can confirm, so it is
// normalized away rather than recorded.

export const DFU_VEHICLE_TYPES = [
  'Copter',
  'Plane',
  'Rover',
  'Sub',
  'Helicopter',
  'Blimp',
  'AntennaTracker',
] as const;

export type DfuVehicleType = (typeof DFU_VEHICLE_TYPES)[number];

/** Canonical-casing match of a free-form value against the known types. */
export function normalizeDfuVehicleType(value?: string | null): DfuVehicleType | undefined {
  if (!value) return undefined;
  const key = value.trim().toLowerCase().replace(/[\s_-]+/g, '');
  return DFU_VEHICLE_TYPES.find((t) => t.toLowerCase() === key);
}

/**
 * Effective validated aircraft type for a DFU install session. The
 * digest-bound library claim wins; an operator selection that
 * contradicts it is refused (never silently overridden or merged),
 * while an unknown/free-form claim is treated as no claim.
 */
export function effectiveDfuVehicleType(
  claimed?: string | null,
  selected?: string | null,
): DfuVehicleType | undefined {
  const claimedType = normalizeDfuVehicleType(claimed);
  const selectedType = normalizeDfuVehicleType(selected);
  if (claimedType && selectedType && claimedType !== selectedType) {
    throw new Error(
      `Selected aircraft type '${selectedType}' conflicts with the offline library package type '${claimedType}' for these exact firmware bytes. Refusing to guess — re-select the package or clear the type.`,
    );
  }
  return claimedType ?? selectedType;
}
