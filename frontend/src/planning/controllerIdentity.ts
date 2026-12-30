// Shared physical-controller identity matching for automatic bootloader entry,
// firmware installation, reboot re-identification, and post-DFU startup checks.
//
// A controller is tracked across USB disconnect/reconnect by, in reliability order:
//   1. USB serial number (unique per device unless the firmware/clone reports a
//      blank or duplicated serial),
//   2. USB topology (Linux locationId hub/port path; Windows pnpId instance path),
//   3. vendor/product IDs, then a single newly appeared device after a reboot whose
//      serial legitimately changed (verified afterwards by board ID).
// Identical controllers (same serial, or several new devices after a reboot) are
// NEVER auto-selected: the matcher returns 'ambiguous' and the caller must ask the
// operator to confirm the exact physical port.

export interface ControllerIdentity {
  path?: string;
  serialNumber?: string;
  vendorId?: string;
  productId?: string;
  pnpId?: string;
  locationId?: string;
}

export type IdentifiableDevice = ControllerIdentity & { path: string; radioAdapter?: boolean };

export function normalizeUsbId(value?: string): string | undefined {
  const normalized = value?.trim().toLowerCase().replace(/^0x/, '');
  return normalized ? normalized : undefined;
}

export function sameSerial(a?: string, b?: string): boolean {
  if (!a || !b) return false;
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

/** Stable physical-port topology key: Linux locationId, else the Windows PnP instance path. */
export function topologyKeyOf(device: ControllerIdentity): string | undefined {
  return device.locationId?.trim() || device.pnpId?.trim() || undefined;
}

/** Devices (excluding radio adapters) reporting the given USB serial number. */
export function devicesSharingSerial(devices: readonly IdentifiableDevice[], serial?: string): IdentifiableDevice[] {
  if (!serial) return [];
  return devices.filter((d) => !d.radioAdapter && sameSerial(d.serialNumber, serial));
}

export function describeDeviceIdentity(device: ControllerIdentity & { friendlyName?: string; manufacturer?: string }): string {
  const parts: string[] = [];
  if (device.path) parts.push(device.path);
  if (device.serialNumber) parts.push(`serial ${device.serialNumber}`);
  const vidPid = [normalizeUsbId(device.vendorId), normalizeUsbId(device.productId)].filter(Boolean).join(':');
  if (vidPid) parts.push(`USB ${vidPid}`);
  const topology = topologyKeyOf(device);
  if (topology) parts.push(`port ${topology}`);
  const name = device.friendlyName || device.manufacturer;
  if (name) parts.push(name);
  return parts.join(' · ') || 'unknown USB device';
}

export type IdentityMatchMethod = 'serial' | 'serial+topology' | 'topology' | 'new-device';

export type IdentityMatch =
  | { state: 'matched'; device: IdentifiableDevice; method: IdentityMatchMethod; needsConfirmation: false; reason: string }
  | { state: 'ambiguous'; candidates: IdentifiableDevice[]; reason: string; needsConfirmation: true }
  | { state: 'not-found'; reason: string; needsConfirmation: true };

export interface MatchControllerOptions {
  /**
   * 'same-mode': the device must keep its serial (install/reboot within one USB mode).
   * 're-enumeration': serial may change across a reboot/DFU exit; a single newly
   * appeared device (not in baselineSerials) may match, subject to board-ID checks
   * by the caller.
   */
  mode: 'same-mode' | 're-enumeration';
  /** Serials present before the transition; used to spot newly appeared devices. */
  baselineSerials?: ReadonlySet<string>;
  /** Whether a single newly appeared replacement device may be accepted in re-enumeration mode. */
  allowNewDevice?: boolean;
}

function serialKey(serial?: string): string {
  return (serial ?? '').trim().toLowerCase();
}

export function matchController(
  candidates: readonly IdentifiableDevice[],
  expected: ControllerIdentity,
  options: MatchControllerOptions,
): IdentityMatch {
  const eligible = candidates.filter((d) => !!d.path && d.radioAdapter !== true);
  const wantVid = normalizeUsbId(expected.vendorId);
  const wantPid = normalizeUsbId(expected.productId);
  const vidPidFiltered = wantVid || wantPid
    ? eligible.filter((d) =>
        (!wantVid || normalizeUsbId(d.vendorId) === wantVid) &&
        (!wantPid || normalizeUsbId(d.productId) === wantPid))
    : eligible;
  // If VID/PID filtering removes everything but unfiltered devices exist, the expected
  // device is not among them — report not-found rather than matching a different model.
  const pool = vidPidFiltered.length ? vidPidFiltered : [];

  const expectedTopology = topologyKeyOf(expected);
  const byTopology = (list: IdentifiableDevice[]) =>
    expectedTopology ? list.filter((d) => topologyKeyOf(d) === expectedTopology) : [];

  if (expected.serialNumber) {
    const serialMatches = pool.filter((d) => sameSerial(d.serialNumber, expected.serialNumber));
    if (serialMatches.length === 1) {
      return {
        state: 'matched', device: serialMatches[0]!, method: 'serial', needsConfirmation: false,
        reason: `Matched by USB serial number (${serialMatches[0]!.serialNumber})`,
      };
    }
    if (serialMatches.length > 1) {
      const narrowed = byTopology(serialMatches);
      if (narrowed.length === 1) {
        return {
          state: 'matched', device: narrowed[0]!, method: 'serial+topology', needsConfirmation: false,
          reason: `Serial ${expected.serialNumber} is duplicated; matched the confirmed USB port (${expectedTopology})`,
        };
      }
      return {
        state: 'ambiguous', candidates: serialMatches, needsConfirmation: true,
        reason: `Multiple controllers report USB serial ${expected.serialNumber}. Confirm the exact physical port — another identical controller will not be selected automatically.`,
      };
    }
    // Expected serial absent.
    if (options.mode === 'same-mode' || !options.allowNewDevice) {
      return {
        state: 'not-found', needsConfirmation: true,
        reason: `Controller with USB serial ${expected.serialNumber} is not present. It may have disconnected or changed mode.`,
      };
    }
    const baseline = new Set([...(options.baselineSerials ?? [])].map(serialKey));
    const newlyAppeared = pool.filter(
      (d) => !!d.serialNumber && !baseline.has(serialKey(d.serialNumber)) && !sameSerial(d.serialNumber, expected.serialNumber),
    );
    if (newlyAppeared.length === 1) {
      const device = newlyAppeared[0]!;
      // A different serial number is never accepted on appearance/board-ID
      // alone. The only automatic acceptance is the same physical USB port
      // (exact topology match); anything else needs operator confirmation.
      if (expectedTopology && topologyKeyOf(device) === expectedTopology) {
        return {
          state: 'matched', device, method: 'new-device', needsConfirmation: false,
          reason: `Serial changed across reboot; device re-enumerated at the same USB port (${expectedTopology})`,
        };
      }
      return {
        state: 'ambiguous', candidates: [device], needsConfirmation: true,
        reason: `A new controller appeared with a different USB serial number (${device.serialNumber}). Board ID or a single new device alone never proves it is the same controller — confirm the exact physical port with the operator.`,
      };
    }
    if (newlyAppeared.length > 1) {
      return {
        state: 'ambiguous', candidates: newlyAppeared, needsConfirmation: true,
        reason: 'Multiple new controllers appeared after reboot. Confirm the exact physical port — none is selected automatically.',
      };
    }
    return {
      state: 'not-found', needsConfirmation: true,
      reason: `Controller with USB serial ${expected.serialNumber} has not re-enumerated yet.`,
    };
  }

  // No expected serial: topology is the only stable physical identity available.
  if (expectedTopology) {
    const topologyMatches = pool.filter((d) => topologyKeyOf(d) === expectedTopology);
    if (topologyMatches.length === 1) {
      return {
        state: 'matched', device: topologyMatches[0]!, method: 'topology', needsConfirmation: false,
        reason: `Matched by USB port topology (${expectedTopology})`,
      };
    }
    if (topologyMatches.length > 1) {
      return {
        state: 'ambiguous', candidates: topologyMatches, needsConfirmation: true,
        reason: 'Multiple controllers share the expected USB port topology. Confirm the exact device.',
      };
    }
  }
  return {
    state: 'not-found', needsConfirmation: true,
    reason: 'No USB serial number or USB port topology is recorded for the expected controller, so it cannot be identified reliably.',
  };
}

/** True when an automatic match must stop and ask the operator to confirm the exact port. */
export function identityMatchNeedsConfirmation(match: IdentityMatch): boolean {
  return match.needsConfirmation;
}
