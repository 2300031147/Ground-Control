export const ACCEL_POSITIONS = [
  { id: 'LEVEL', title: '1. Level', desc: 'Place vehicle flat on level surface' },
  { id: 'LEFT', title: '2. Left Side', desc: 'Rotate 90° onto left side' },
  { id: 'RIGHT', title: '3. Right Side', desc: 'Rotate 90° onto right side' },
  { id: 'NOSEDOWN', title: '4. Nose Down', desc: 'Point nose straight down 90°' },
  { id: 'NOSEUP', title: '5. Nose Up', desc: 'Point nose straight up 90°' },
  { id: 'BACK', title: '6. Upside Down', desc: 'Hold inverted level on back' },
];

export const FLIGHT_MODE_OPTIONS = [
  ...Object.entries({
    7: 'Circle',
    11: 'Drift',
    13: 'Sport',
    14: 'Flip',
    15: 'AutoTune',
    17: 'Brake',
    18: 'Throw',
    19: 'Avoid ADSB',
    20: 'Guided NoGPS',
    21: 'Smart RTL',
    22: 'FlowHold',
    23: 'Follow',
    24: 'ZigZag',
    25: 'System ID',
    26: 'Autorotate',
    27: 'Auto RTL',
  }).map(([code, name]) => ({ code: Number(code), name })),
  { code: 0, name: 'Stabilize' },
  { code: 2, name: 'AltHold' },
  { code: 3, name: 'Auto' },
  { code: 4, name: 'Guided' },
  { code: 5, name: 'Loiter' },
  { code: 6, name: 'RTL' },
  { code: 9, name: 'Land' },
  { code: 16, name: 'PosHold' },
  { code: 1, name: 'Acro' },
];

type ModeSlot = 1 | 2 | 3 | 4 | 5 | 6;
type Slot = { [K in ModeSlot]: { slot: K; range: string; param: `FLTMODE${K}`; defaultMode: number } }[ModeSlot];
export const MODE_SLOTS: Slot[] = [
  { slot: 1, range: '0 – 1230 µs', param: 'FLTMODE1', defaultMode: 0 },
  { slot: 2, range: '1231 – 1360 µs', param: 'FLTMODE2', defaultMode: 2 },
  { slot: 3, range: '1361 – 1490 µs', param: 'FLTMODE3', defaultMode: 5 },
  { slot: 4, range: '1491 – 1620 µs', param: 'FLTMODE4', defaultMode: 16 },
  { slot: 5, range: '1621 – 1749 µs', param: 'FLTMODE5', defaultMode: 3 },
  { slot: 6, range: '1750 – 2100 µs', param: 'FLTMODE6', defaultMode: 6 },
];
