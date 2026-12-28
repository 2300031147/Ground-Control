import type { Fields } from '../contracts.ts';
import catalog from './firmwareBoards.json' with { type: 'json' };
export const boards = catalog.boards;

export function vehicleFamily(type: number) {
  if (type === 4) return 'Helicopter';
  if (type === 7) return 'Blimp';
  if ([2, 3, 13, 14, 15, 29, 35].includes(type)) return 'Copter';
  if ([1, 19, 20, 21, 22, 23, 24, 25].includes(type)) return 'Plane';
  if ([10, 11].includes(type)) return 'Rover';
  return { 5: 'AntennaTracker', 12: 'Sub' }[type] || '';
}

const usbHex = (value: any) => Number(value).toString(16).padStart(4, '0');

function usbMatches(key: string | null) {
  // 1209 is shared by many unrelated ArduPilot targets.
  if (!key || key.startsWith('1209:')) return [];
  return boards.filter((board) => board.usb.includes(key));
}

export function detectTarget(identity?: Fields | null, device?: Fields | null) {
  const hardware = identity?.hardware;
  const id = hardware?.apjBoardId;
  const reported =
    hardware?.vendorId && hardware?.productId
      ? [hardware.vendorId, hardware.productId].map(usbHex).join(':')
      : null;
  const attached = [device?.vendorId, device?.productId].map((v) => v?.toLowerCase().replace(/^0x/, '')).join(':');
  const evidence = [usbMatches(reported), usbMatches(attached)].filter((set) => set.length);
  if (id) evidence.unshift(boards.filter((b) => b.id === id));
  const candidates = evidence.length
    ? evidence.reduce((left, right) => left.filter((b) => right.includes(b)))
    : [];
  const conflict = evidence.length > 1 && !candidates.length;
  const standard = candidates.filter((b) => !/-bdshot$/i.test(b.name));
  const target = standard.length === 1 ? standard[0] : null;
  return {
    target,
    candidates,
    conflict,
    boardId: id || target?.id || null,
    family: vehicleFamily(identity?.mavType),
  };
}

// Asset names are matched exactly against the selected PX4 release before download.
export function px4Target(name: string, images: any) {
  const known: Record<string, string> = {
    CubeOrangePlus: 'cubepilot_cubeorangeplus',
    CubeOrange: 'cubepilot_cubeorange',
    Pixhawk6C: 'px4_fmu-v6c',
    Pixhawk6X: 'px4_fmu-v6x',
    Pixhawk4: 'px4_fmu-v5',
  };
  return images.find((i: Fields) => i.file === known[name] + '_default.px4')?.file || '';
}
