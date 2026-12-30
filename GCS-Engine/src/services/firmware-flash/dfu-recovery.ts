import { z } from 'zod';
import { GcsError } from '../../models/index.js';
import combined from './ardu-dfu.json' with { type: 'json' };

// Fixed, reviewed HEX releases. A blank STM32 identifies its memory layout, not the PCB.
// See docs/FIRMWARE_COMPATIBILITY.md for the board maker's exact target mappings.
const builds = {
  matekBf: {
    stack: 'betaflight', version: '2026.12.2', target: 'MATEKF405TE', cpu: 'STM32F405', manufacturer: 'MTKS',
    bytes: 1545803, sha256: '1a9f3900b6cce3b4bcbea9efb8dc9856dd9d8562c585c178eeb695fecaa4219e',
  },
  blitzBf: {
    stack: 'betaflight', version: '2026.12.2', target: 'IFLIGHT_BLITZ_F722', cpu: 'STM32F722', manufacturer: 'IFRC',
    bytes: 1123883, sha256: '973f6056d4722f6886646a226876448780b579151bcaeca520b7450e1079c247',
  },
  matekInav: {
    stack: 'inav', version: '9.1.0', target: 'MATEKF405TE', cpu: 'STM32F405',
    bytes: 1756048, sha256: '644c4d077a6e189d460e9192a5dcea40c8f8f03d82072810c4c292386bce32fe',
  },
  matekSdInav: {
    stack: 'inav', version: '9.1.0', target: 'MATEKF405TE_SD', cpu: 'STM32F405',
    bytes: 1766083, sha256: '256ea73efe56b48a60f72eb64480db608d6bb319c9418f3c0f061c2d58dce368',
  },
  speedyInav: {
    stack: 'inav', version: '9.1.0', target: 'SPEEDYBEEF405V4', cpu: 'STM32F405',
    bytes: 1758727, sha256: 'ad19c350ad03f123117e4b0b8db69d1e0ef873f347d223851296501fe1f9af69',
  },
} as const;

function profile(model: string, build: (typeof builds)[keyof typeof builds]) {
  const { stack, version, cpu, target } = build;
  const mcu = stack === 'betaflight' ? cpu : undefined;
  const file = [stack, version, mcu, target].filter(Boolean).join('_') + '.hex';
  return { model, ...build, mcu, file, flashBytes: cpu === 'STM32F405' ? 1048576 : 524288, firstSector: 16384 };
}

const fpv = [
  profile('iFlight BLITZ F7 V1.2', builds.blitzBf),
  profile('Matek F405-miniTE', builds.matekBf),
  profile('Matek F405-miniTE', builds.matekInav),
  profile('Matek F405-HDTE', builds.matekInav),
  profile('Matek F405-WMN', builds.matekInav),
  profile('Matek F405-TE', builds.matekSdInav),
  profile('Matek F405-WTE', builds.matekSdInav),
  profile('Matek F405-VTOL', builds.matekSdInav),
  profile('SpeedyBee F405 V4 30x30', builds.speedyInav),
];

// Only these combined images were compared byte-for-byte with their companion APJs.
const models: Record<string, string[]> = {
  'MatekF405-TE': ['miniTE', 'HDTE', 'WMN', 'TE', 'WTE', 'VTOL'].map(s => 'Matek F405-' + s),
  speedybeef4v3: ['SpeedyBee F405 V3 30x30'],
  speedybeef4v4: ['SpeedyBee F405 V4 30x30'],
};
export const recoveryImages = [...fpv, ...combined.flatMap(build =>
  (models[build.target] ?? []).map(model => ({
    model, ...build, stack: 'ardupilot' as const, version: '4.7.3', cpu: 'STM32F405',
    file: 'ardu' + build.family.toLowerCase() + '_with_bl.hex', flashBytes: 1048576, firstSector: 16384,
  })))];

export const recoverySelection = z.strictObject({
  model: z.string().min(1).max(64),
  stack: z.enum(['betaflight', 'inav', 'ardupilot']),
  target: z.string().min(1).max(64),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  flashBytes: z.int().positive(),
  firstSector: z.int().positive(),
});

export function recoveryImage(selection: z.infer<typeof recoverySelection>) {
  const image = recoveryImages.find(r => r.model === selection.model && r.target === selection.target &&
    r.stack === selection.stack && r.sha256 === selection.sha256 &&
    r.flashBytes === selection.flashBytes && r.firstSector === selection.firstSector);
  if (!image) throw new GcsError('CONFLICT', 'No reviewed recovery image for this board, target and flash layout.');
  return image;
}
