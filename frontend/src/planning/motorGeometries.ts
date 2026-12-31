// Derive expected multirotor geometry from parameters actually read.
// ArduPilot FRAME_CLASS/FRAME_TYPE ids verified against copter473.json
// metadata in this repo. PX4 geometry comes from CA_ROTOR{i}_* values
// (see actuators.ts / VehicleLab.tsx); KM is passed through raw and only
// mapped to a direction when the caller states the KM sign convention.

export type ParamValues = Readonly<Record<string, number | undefined>>;
export type RotorDirection = 'CW' | 'CCW';

export interface ExpectedRotor {
  index: number; // 1-based motor/rotor number
  positionLabel: string;
  direction: RotorDirection | null;
  px?: number;
  py?: number;
  km?: number;
}

export interface MotorGeometry {
  id: string;
  family: 'ardupilot-frame' | 'px4-ca-rotor';
  frameClass: number | null;
  frameType: number | null;
  rotorCount: number;
  rotors: ExpectedRotor[];
}

export type GeometryOutcome = 'derived' | 'manual-review-required' | 'unsupported' | 'unknown';

export interface DerivedGeometry {
  outcome: GeometryOutcome;
  geometry: MotorGeometry | null;
  reason: string;
  evidence: string[];
}

// FRAME_CLASS ids that map to a fixed layout in this module.
const CLASS_LAYOUT: Record<number, { id: string; count: number; suffix: 'plus' | 'x' | 'frame' }> = {
  1: { id: 'quad', count: 4, suffix: 'frame' },
  2: { id: 'hexa', count: 6, suffix: 'frame' },
  3: { id: 'octa', count: 8, suffix: 'frame' },
  4: { id: 'octa-quad', count: 8, suffix: 'frame' },
  5: { id: 'y6', count: 6, suffix: 'frame' },
  7: { id: 'tricopter', count: 3, suffix: 'frame' },
  9: { id: 'coaxcopter', count: 2, suffix: 'frame' },
  12: { id: 'dodeca-hexa', count: 12, suffix: 'frame' },
  14: { id: 'deca', count: 10, suffix: 'frame' },
};

// ArduPilot layout convention (viewed from above, motor-number order 1..N,
// verified against AP_MotorsMatrix.cpp and GCS-Engine motor-identification.ts):
// Quad X: M1 front-right CCW, M2 rear-left CCW, M3 front-left CW, M4 rear-right CW.
// Quad +: M1 right CCW, M2 left CCW, M3 front CW, M4 rear CW.
const QUAD_X: Array<[string, RotorDirection]> = [
  ['front-right', 'CCW'], ['rear-left', 'CCW'], ['front-left', 'CW'], ['rear-right', 'CW'],
];
const QUAD_PLUS: Array<[string, RotorDirection]> = [
  ['right', 'CCW'], ['left', 'CCW'], ['front', 'CW'], ['rear', 'CW'],
];
const QUAD_H: Array<[string, RotorDirection]> = [
  ['front-right', 'CW'], ['rear-left', 'CW'], ['front-left', 'CCW'], ['rear-right', 'CCW'],
];
const HEXA_X: Array<[string, RotorDirection]> = [
  ['right', 'CW'], ['left', 'CCW'], ['front-left', 'CW'],
  ['rear-right', 'CCW'], ['front-right', 'CCW'], ['rear-left', 'CW'],
];
const HEXA_PLUS: Array<[string, RotorDirection]> = [
  ['front', 'CW'], ['rear', 'CCW'], ['rear-left', 'CW'],
  ['front-right', 'CCW'], ['front-left', 'CCW'], ['rear-right', 'CW'],
];
// AP_MotorsCoax.cpp: six outputs are mapped, but only MOT_5 and MOT_6 are
// motors (output 5 drives the CCW rotor, output 6 the CW rotor); outputs 1-4
// are control actuators.
const COAX: Array<[string, RotorDirection]> = [
  ['output-5-ccw', 'CCW'], ['output-6-cw', 'CW'],
];
// Y6 layouts verified against AP_MotorsMatrix.cpp setup_y6_matrix and the
// ArduCopter Y6 A/B/F motor-order diagrams (FRAME_TYPE 0 = A/default,
// 10 = Y6B, 11 = Y6F).
const Y6_A: Array<[string, RotorDirection]> = [
  ['front-right-bottom', 'CCW'], ['front-left-top', 'CW'], ['front-left-bottom', 'CCW'],
  ['rear-bottom', 'CW'], ['front-right-top', 'CW'], ['rear-top', 'CCW'],
];
const Y6_B: Array<[string, RotorDirection]> = [
  ['front-right-top', 'CW'], ['front-right-bottom', 'CCW'], ['rear-top', 'CW'],
  ['rear-bottom', 'CCW'], ['front-left-top', 'CW'], ['front-left-bottom', 'CCW'],
];
const Y6_F: Array<[string, RotorDirection]> = [
  ['rear-top', 'CCW'], ['front-right-top', 'CCW'], ['front-left-top', 'CCW'],
  ['rear-bottom', 'CW'], ['front-right-bottom', 'CW'], ['front-left-bottom', 'CW'],
];
// AP_MotorsTri.cpp: outputs 1 (Front right), 2 (Front left), and 4 (Rear);
// output 3 is unused (tail yaw servo is a servo function, not a motor).
// Spin directions are not fixed by the frame definition.
const TRI: Array<[string, RotorDirection | null]> = [
  ['front-right', null], ['front-left', null], ['rear', null],
];

type LayoutFor = { id: string; rows: Array<[string, RotorDirection | null]>; motors?: number[] };

function layoutFor(frameClass: number, frameType: number | null): LayoutFor | null {
  if (frameClass === 1 && frameType === 3) return { id: 'quad-h', rows: QUAD_H };
  // Quad and Hexa only have a fixed layout for FRAME_TYPE 0 (Plus) and 1 (X).
  // Any other or missing value (V, V-Tail, A-Tail, DJI X, ...) must not be
  // guessed as Plus; it requires manual review.
  switch (frameClass) {
    case 1:
      if (frameType === 0) return { id: 'quad-plus', rows: QUAD_PLUS };
      if (frameType === 1) return { id: 'quad-x', rows: QUAD_X };
      return null;
    case 2:
      if (frameType === 0) return { id: 'hexa-plus', rows: HEXA_PLUS };
      if (frameType === 1) return { id: 'hexa-x', rows: HEXA_X };
      return null;
    case 9: return { id: 'coaxcopter', rows: COAX, motors: [5, 6] };
    case 5:
      // Missing FRAME_TYPE is not evidence for Y6A (0 is not guaranteed a
      // default once parameters are partially synced) and requires review.
      if (frameType === null) return null;
      if (frameType === 10) return { id: 'y6b', rows: Y6_B };
      if (frameType === 11) return { id: 'y6f', rows: Y6_F };
      // AP_MotorsMatrix uses the Y6 A layout for every other explicit value.
      return { id: 'y6', rows: Y6_A };
    case 7:
      if (frameType === 6) return null;
      return { id: 'tricopter', rows: TRI, motors: [1, 2, 4] };
    default: return null;
  }
}

export function deriveMotorGeometry(
  params: ParamValues,
  opts: { kmDirectionConvention?: 'km-positive-cw' | 'km-positive-ccw' } = {},
): DerivedGeometry {
  const frameClass = params['FRAME_CLASS'];
  const frameType = typeof params['FRAME_TYPE'] === 'number' ? params['FRAME_TYPE'] : null;
  const caCount = params['CA_ROTOR_COUNT'];

  if (typeof caCount === 'number' && Number.isFinite(caCount) && caCount > 0) {
    const count = Math.trunc(caCount);
    const rotors: ExpectedRotor[] = [];
    const missing: string[] = [];
    for (let i = 0; i < count; i++) {
      const px = params[`CA_ROTOR${i}_PX`], py = params[`CA_ROTOR${i}_PY`], km = params[`CA_ROTOR${i}_KM`];
      if (typeof px !== 'number' || typeof py !== 'number' || !Number.isFinite(px) || !Number.isFinite(py)) missing.push(`CA_ROTOR${i}_PX/PY`);
      let direction: RotorDirection | null = null;
      if (opts.kmDirectionConvention && typeof km === 'number' && km !== 0)
        direction = opts.kmDirectionConvention === 'km-positive-cw' ? (km > 0 ? 'CW' : 'CCW') : (km > 0 ? 'CCW' : 'CW');
      rotors.push({
        index: i + 1, positionLabel: `rotor-${i + 1}`, direction,
        ...(typeof px === 'number' ? { px } : {}), ...(typeof py === 'number' ? { py } : {}),
        ...(typeof km === 'number' && Number.isFinite(km) ? { km } : {}),
      });
    }
    if (missing.length)
      return { outcome: 'manual-review-required', geometry: null, reason: `PX4 CA_ROTOR_COUNT=${count} but positions missing: ${missing.join(', ')}.`, evidence: [`CA_ROTOR_COUNT=${count}`] };
    return {
      outcome: 'derived',
      geometry: { id: `px4-custom-${count}`, family: 'px4-ca-rotor', frameClass: null, frameType: null, rotorCount: count, rotors },
      reason: 'Positions read from CA_ROTOR{i}_PX/PY parameters.',
      evidence: [`CA_ROTOR_COUNT=${count} with all positions present`],
    };
  }

  if (typeof frameClass !== 'number' || !Number.isFinite(frameClass))
    return { outcome: 'unknown', geometry: null, reason: 'Neither FRAME_CLASS nor CA_ROTOR_COUNT was supplied.', evidence: [] };
  if (frameClass === 0)
    return { outcome: 'unsupported', geometry: null, reason: 'FRAME_CLASS=0 (Undefined); no layout can be derived.', evidence: ['FRAME_CLASS=0'] };

  const layout = CLASS_LAYOUT[frameClass];
  if (!layout)
    return { outcome: 'manual-review-required', geometry: null, reason: `FRAME_CLASS=${frameClass} has no fixed layout table here; manual review required.`, evidence: [`FRAME_CLASS=${frameClass}`] };

  const resolved = layoutFor(frameClass, frameType);
  if (resolved) {
    if (typeof caCount === 'number' && Math.trunc(caCount) !== resolved.rows.length)
      return { outcome: 'manual-review-required', geometry: null, reason: `CA_ROTOR_COUNT=${caCount} conflicts with FRAME_CLASS layout of ${resolved.rows.length} rotors.`, evidence: [`FRAME_CLASS=${frameClass}`, `CA_ROTOR_COUNT=${caCount}`] };
    return {
      outcome: 'derived',
      geometry: {
        id: resolved.id, family: 'ardupilot-frame', frameClass, frameType, rotorCount: resolved.rows.length,
        rotors: resolved.rows.map(([positionLabel, direction], i) => ({
          index: resolved.motors ? resolved.motors[i]! : i + 1,
          positionLabel,
          direction,
        })),
      },
      reason: 'Layout derived from FRAME_CLASS/FRAME_TYPE parameters read from the vehicle.',
      evidence: [`FRAME_CLASS=${frameClass}`, `FRAME_TYPE=${frameType ?? 'unsupplied'}`],
    };
  }
  return {
    outcome: 'manual-review-required', geometry: null,
    reason: `FRAME_CLASS=${frameClass}, FRAME_TYPE=${frameType ?? 'unsupplied'} (${layout.id}, ${layout.count} rotors) has no fixed layout here; manual review required.`,
    evidence: [`FRAME_CLASS=${frameClass}`, `FRAME_TYPE=${frameType ?? 'unsupplied'}`],
  };
}
