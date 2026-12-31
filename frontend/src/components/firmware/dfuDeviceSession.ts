import {
  DfuTransport,
  type ApplicationPlan, type DfuUsbDevice,
} from '../../planning/dfuse.ts';
import {
  isRecord, parseCompatiblePackages, parseLinkStates,
  type CompatibleLibraryPackage, type DfuSeReport,
} from '../../planning/firmwareContracts.ts';
import {
  detectDfuStorageLayout, mandatoryFlashProtection, STM32_INTERNAL_BASE,
  type BoardFlashProfile, type BoardSelection, type DfuStorageDetection,
  type MandatoryFlashProtection, type ReservedRange,
} from '../../planning/storageRecovery.ts';
import { station } from '../Tools.tsx';
import { compatibleLibraryQuery } from '../../planning/firmwareLibrary.ts';
import { normalizeDfuVehicleType } from '../../planning/dfuVehicleType.ts';

/**
 * DFU device-session layer (Prompt 118): WebUSB device discovery/connection,
 * single- and multi-region transport setup, library-version association by
 * exact digest, and mandatory flash-protection computation. Presentation and
 * install orchestration stay in DfuRecovery.tsx; this module owns how a
 * securely isolated STM32 DFU device is opened and described.
 */
/** Structural WebUSB device surface used by the single-region connect path. */
export interface DfuUsbInterface {
  interfaceNumber: number;
  alternates: Array<{
    alternateSetting: number;
    interfaceClass: number;
    interfaceSubclass: number;
    interfaceProtocol: number;
    interfaceName?: string;
  }>;
  alternate?: { interfaceName?: string };
}

export interface DfuConnectDevice extends DfuUsbDevice {
  serialNumber?: string;
  configuration?: { interfaces: DfuUsbInterface[] } | null;
  open(): Promise<void>;
  close(): Promise<void>;
  selectConfiguration(value: number): Promise<void>;
  claimInterface(index: number): Promise<void>;
  selectAlternateInterface(index: number, alternate: number): Promise<void>;
}

export interface DfuStage {
  device: DfuConnectDevice;
  serial: string;
  report: DfuSeReport;
  plan: ApplicationPlan;
  descriptor: string;
  savedHash: string;
  mandatory: MandatoryFlashProtection;
  expires: number;
}
/**
 * Associate a raw .dfu/.hex package with verified library metadata by exact
 * SHA-256: when the identical bytes are in the offline library, its recorded
 * version is trustworthy enough to carry into the install session and
 * verification. Raw containers themselves carry no version.
 */
export async function libraryVersionForSha(
  stack: string,
  boardId: number | undefined,
  sha256: string,
): Promise<{ version?: string; libraryPackageId?: string; vehicleType?: string } | undefined> {
  try {
    const query = compatibleLibraryQuery({
      stack,
      target: 'unknown',
      ...(boardId !== undefined ? { boardId } : {}),
    });
    const res: unknown = await station(`firmware/library/compatible?${query}`);
    const matches: CompatibleLibraryPackage[] = parseCompatiblePackages(res).filter(
      (p) => p.sha256.toLowerCase() === sha256.toLowerCase(),
    );
    // Identical bytes under several records (Prompt 10): claim an identity
    // only when every sha match records the same version/target/type —
    // never guess the first match's provenance for the install session.
    if (!matches.length) return undefined;
    const identities = new Set(matches.map((p) =>
      `${p.target ?? ''}|${p.version ?? ''}|${normalizeDfuVehicleType(p.vehicleType) ?? ''}`));
    if (identities.size > 1) return undefined;
    const pkg = matches[0];
    const vehicleType = normalizeDfuVehicleType(pkg?.vehicleType);
    return pkg ? { version: pkg.version, libraryPackageId: pkg.packageId, ...(vehicleType ? { vehicleType } : {}) } : undefined;
  } catch {
    return undefined;
  }
}
/**
 * Effective flash protection for multi-region recovery: the mandatory
 * floor from the verified hardware profile for the detected layout, plus
 * any operator-added reservation. Manual settings can only add protection;
 * they can never weaken or remove the mandatory floor.
 */
export function effectiveReserved(
  detection: DfuStorageDetection,
  extraKiB: number,
  selection?: BoardSelection,
): { reserved: ReservedRange[]; mandatory: MandatoryFlashProtection | null; error?: string; candidates: BoardFlashProfile[] } {
  const m = mandatoryFlashProtection(detection, selection);
  if ('error' in m) return { reserved: [], mandatory: null, error: m.error, candidates: m.candidates ?? [] };
  const reserved: ReservedRange[] = [...m.reserved];
  if (extraKiB > 0) {
    // Additional protection starts AT the mandatory boundary (the board's
    // application offset), never from flash base, and its end is rounded
    // up to a sector boundary within the detected capacity.
    const mandatoryEnd = STM32_INTERNAL_BASE + m.board.appOffset;
    let extraEnd = mandatoryEnd + extraKiB * 1024;
    const baseRegion = detection.internal.find((r) => r.baseAddress === STM32_INTERNAL_BASE);
    if (baseRegion) {
      const sectors = [...baseRegion.sectors].sort((a, b) => a.address - b.address);
      let cursor = STM32_INTERNAL_BASE;
      let aligned: number | undefined;
      for (const s of sectors) {
        cursor += s.bytes;
        if (cursor >= extraEnd) { aligned = cursor; break; }
      }
      if (aligned === undefined) {
        return { reserved: [], mandatory: null, candidates: m.candidates, error: 'Additional reserved region exceeds the detected flash capacity.' };
      }
      extraEnd = aligned;
    }
    if (extraEnd > STM32_INTERNAL_BASE + m.board.flashBytes) {
      return { reserved: [], mandatory: null, candidates: m.candidates, error: 'Additional reserved region exceeds the verified flash capacity for this board.' };
    }
    reserved.push({
      destination: 'internal',
      startAddress: mandatoryEnd,
      endAddress: extraEnd,
      label: `Operator-added reservation beyond mandatory boundary (${extraKiB} KiB past ${m.board.model} application offset, sector-aligned)`,
    });
  }
  return { reserved, mandatory: m, candidates: m.candidates };
}

export async function isolated() {
  const [usbRaw, linksRaw, recoveryRaw] = await Promise.all([station('usb'), station('links'), station('recovery/status')]);
  const usb: unknown = usbRaw;
  const recovery: unknown = recoveryRaw;
  const linkStates = parseLinkStates(linksRaw);
  if (
    (isRecord(usb) && usb.enabled === true) ||
    linkStates.some((l) => l.state !== undefined && l.state !== 'disconnected') ||
    (isRecord(recovery) && recovery.busy === true) ||
    (isRecord(recovery) && recovery.state === 'review')
  )
    throw Error('Disable USB discovery, disconnect all links and finish serial recovery first.');
}
export async function connect<T>(
  device: DfuConnectDevice,
  fn: (io: DfuTransport, descriptor: string) => Promise<T>,
): Promise<T> {
  if (!device.serialNumber) throw Error('No stable USB serial number.');
  await device.open();
  try {
    if (!device.configuration) await device.selectConfiguration(1);
    const interfaces = device.configuration?.interfaces ?? [];
    const candidates = interfaces.filter((i) =>
      i.alternates.some(
        (a) =>
          a.alternateSetting === 0 &&
          a.interfaceClass === 254 &&
          a.interfaceSubclass === 1 &&
          a.interfaceProtocol === 2,
      ),
    );
    if (candidates.length !== 1) throw Error('Expected one STM32 DFU interface.');
    const index = candidates[0]!.interfaceNumber;
    await device.claimInterface(index);
    await device.selectAlternateInterface(index, 0);
    const iface = interfaces.find((i) => i.interfaceNumber === index);
    const descriptor =
      iface?.alternates.find((a) => a.alternateSetting === 0)?.interfaceName ??
      iface?.alternate?.interfaceName ??
      '';
    return await fn(new DfuTransport(device, index), descriptor);
  } finally {
    await device.close().catch(() => {});
  }
}

export async function connectMultiRegion<T>(
  device: DfuConnectDevice,
  fn: (detection: DfuStorageDetection) => Promise<T>,
): Promise<T> {
  if (!device.serialNumber) throw Error('No stable USB serial number.');
  await device.open();
  try {
    if (!device.configuration) await device.selectConfiguration(1);
    const detection = detectDfuStorageLayout(device.configuration?.interfaces ?? []);
    const primary = detection.internal[0] ?? detection.external[0];
    if (!primary) throw Error('No readable, erasable, writable STM32 DFU storage region detected.');
    await device.claimInterface(primary.interfaceNumber);
    await device.selectAlternateInterface(primary.interfaceNumber, primary.alternate);
    return await fn(detection);
  } finally {
    await device.close().catch(() => {});
  }
}

export const fmtHex = (n: number) => '0x' + n.toString(16).toUpperCase().padStart(8, '0');
