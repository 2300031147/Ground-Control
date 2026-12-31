import catalog from './firmwareBoards.json' with { type: 'json' };
export const boards = catalog.boards;

export type FirmwareBoard = (typeof boards)[number];

/** Minimal structural views of backend-reported identity/device records.
 *  Callers pass richer backend types; these name only the fields the
 *  target-detection logic actually reads. */
export interface UsbDeviceLike {
  vendorId?: string;
  productId?: string;
  serialNumber?: string;
  path?: string;
  friendlyName?: string;
  manufacturer?: string;
  pnpId?: string;
  firmwareModel?: string;
  radioAdapter?: boolean;
  recoveryEligible?: boolean;
}

export interface VehicleIdentityLike {
  vehicleKey?: string;
  componentId?: number;
  linkId?: string;
  systemId?: number;
  firmwareFamily?: string;
  mavType?: number;
  hardware?: {
    px4BoardId?: number;
    apjBoardId?: number;
    vendorId?: string | number;
    productId?: string | number;
  };
}

export function vehicleFamily(type: number | undefined) {
  if (type === undefined) return '';
  if (type === 4) return 'Helicopter';
  if (type === 7) return 'Blimp';
  if ([2, 3, 13, 14, 15, 29, 35].includes(type)) return 'Copter';
  if ([1, 19, 20, 21, 22, 23, 24, 25].includes(type)) return 'Plane';
  if ([10, 11].includes(type)) return 'Rover';
  return { 5: 'AntennaTracker', 12: 'Sub' }[type] || '';
}

const usbHex = (value: string | number) => Number(value).toString(16).padStart(4, '0');

export function crossFlightUsb(device?: UsbDeviceLike | null, reportedUsb?: string | null) {
  const usb = [device?.vendorId, device?.productId].map(v => v?.replace(/^0x/i, '')).join(':');
  const label = [device?.friendlyName, device?.manufacturer, device?.pnpId].join(' ');
  if (device?.firmwareModel === 'CrossRace-Pro' || /cross[ _-]*race[ _-]*pro/i.test(label)) return 'CrossRace-Pro';
  if (device?.firmwareModel === 'CrossRace' || reportedUsb === '8836:1718' || usb === '8836:1718' ||
      /cross[ _-]*race|VID_8836[&+]PID_1718/i.test(label)) return 'CrossRace';
  if (device?.firmwareModel === 'CrossFlight-CE' || /cross[ _-]*flight[ _-]*ce(?:$|[^a-z0-9])/i.test(label))
    return 'CrossFlight-CE';
  // RadioLink's HC32F4A0 CrossFlight/CrossFlight-CE bootloader reports USB string "minipix-v2-BL".
  if (device?.firmwareModel === 'CrossFlight' || reportedUsb === '8836:1717' || usb === '8836:1717' ||
      /cross[ _-]*flight|VID_8836[&+]PID_1717|(?:^|[^a-z0-9])mini[ _-]*pix[ _-]*v2(?:$|[^a-z0-9])/i.test(label)) return 'CrossFlight';
  return null;
}

export function firmwareRestriction(boardId?: number, device?: UsbDeviceLike | null, reportedUsb?: string | null) {
  if (device?.firmwareModel === 'conflict') return 'Conflicting USB labels. Check the controller model.';
  const vendor = crossFlightUsb(device, reportedUsb);
  if (vendor) return vendor + ' requires RadioLink firmware. Use the guided update with a direct USB connection.';
  if (boardId === 3 && device?.firmwareModel !== 'mini-pix')
    return 'Board ID 3 is shared by CrossFlight, CrossFlight-CE, CrossRace, CrossRace Pro, and Mini Pix. Automatic selection and flashing are blocked until the USB model is identified. For RadioLink boards, use RadioLink recovery.';
  return null;
}

function usbMatches(key: string | null) {
  // 1209 is shared by many unrelated ArduPilot targets.
  if (!key || key.startsWith('1209:')) return [];
  return boards.filter((board) => board.usb.includes(key));
}

export function detectTarget(identity?: VehicleIdentityLike | null, device?: UsbDeviceLike | null) {
  const hardware = identity?.hardware;
  // PX4 telemetry carries px4BoardId (decoded backend-side from the genuine
  // USB-PID board_version via the reviewed mapping); ArduPilot carries
  // apjBoardId. PX4 board IDs numerically collide with ArduPilot board IDs,
  // so PX4 identities never take evidence from the ArduPilot board catalog.
  const isPx4 = identity?.firmwareFamily === 'px4';
  const id = isPx4 ? hardware?.px4BoardId : hardware?.apjBoardId;
  const reported =
    hardware?.vendorId && hardware?.productId
      ? [hardware.vendorId, hardware.productId].map(usbHex).join(':')
      : null;
  const attached = [device?.vendorId, device?.productId].map((v) => v?.toLowerCase().replace(/^0x/, '')).join(':');
  const restriction = firmwareRestriction(id, device, reported);
  const evidence = isPx4 ? [] : [usbMatches(reported), usbMatches(attached)].filter((set) => set.length);
  if (id && !isPx4) evidence.unshift(boards.filter((b) => b.id === id));
  const candidates = !restriction && evidence.length
    ? evidence.reduce((left, right) => left.filter((b) => right.includes(b)))
    : [];
  const conflict = evidence.length > 1 && !candidates.length;
  const standard = candidates.filter((b) => !/-bdshot$/i.test(b.name));
  const target = standard.length === 1 ? standard[0] : null;
  return {
    restriction,
    radioLink: crossFlightUsb(device, reported),
    target,
    candidates,
    conflict,
    boardId: id || target?.id || null,
    family: vehicleFamily(identity?.mavType),
  };
}

// Asset names are matched exactly against the selected PX4 release before download.
export function px4Target(name: string, images: readonly { file: string }[]) {
  const known: Record<string, string> = {
    CubeOrangePlus: 'cubepilot_cubeorangeplus',
    CubeOrange: 'cubepilot_cubeorange',
    Pixhawk6C: 'px4_fmu-v6c',
    Pixhawk6X: 'px4_fmu-v6x',
    Pixhawk4: 'px4_fmu-v5',
  };
  return images.find((i) => i.file === known[name] + '_default.px4')?.file || '';
}
