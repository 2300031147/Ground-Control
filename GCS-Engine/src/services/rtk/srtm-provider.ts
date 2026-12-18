import fs from 'node:fs';
import path from 'node:path';
import type { TerrainElevationProvider } from './index.js';

const SRTM1_SAMPLES = 3601;
const SRTM3_SAMPLES = 1201;
const SRTM_VOID = -32768;

export function formatSrtmTileName(latDeg: number, lonDeg: number): string {
  const latFloor = Math.floor(latDeg);
  const lonFloor = Math.floor(lonDeg);
  const ns = latFloor >= 0 ? 'N' : 'S';
  const ew = lonFloor >= 0 ? 'E' : 'W';
  const latStr = String(Math.abs(latFloor)).padStart(2, '0');
  const lonStr = String(Math.abs(lonFloor)).padStart(3, '0');
  return `${ns}${latStr}${ew}${lonStr}.hgt`;
}

/**
 * Clean-room SRTM1 (3601x3601) / SRTM3 (1201x1201) .hgt big-endian int16 elevation tile reader
 * with bilinear interpolation and void handling.
 */
export function sampleSrtmTileBuffer(tileBytes: Uint8Array, latDeg: number, lonDeg: number): number | null {
  let samplesPerSide = 0;
  if (tileBytes.byteLength === SRTM1_SAMPLES * SRTM1_SAMPLES * 2) {
    samplesPerSide = SRTM1_SAMPLES;
  } else if (tileBytes.byteLength === SRTM3_SAMPLES * SRTM3_SAMPLES * 2) {
    samplesPerSide = SRTM3_SAMPLES;
  } else {
    throw new Error(`Unsupported SRTM .hgt size: ${tileBytes.byteLength} bytes`);
  }

  const dv = new DataView(tileBytes.buffer, tileBytes.byteOffset, tileBytes.byteLength);
  const latFrac = latDeg - Math.floor(latDeg);
  const lonFrac = lonDeg - Math.floor(lonDeg);

  // Row 0 in SRTM .hgt is the northern edge (latFloor + 1)
  const rowExact = (1 - latFrac) * (samplesPerSide - 1);
  const colExact = lonFrac * (samplesPerSide - 1);

  const r0 = Math.min(samplesPerSide - 1, Math.max(0, Math.floor(rowExact)));
  const c0 = Math.min(samplesPerSide - 1, Math.max(0, Math.floor(colExact)));
  const r1 = Math.min(samplesPerSide - 1, r0 + 1);
  const c1 = Math.min(samplesPerSide - 1, c0 + 1);

  const getSample = (r: number, c: number): number | null => {
    const val = dv.getInt16((r * samplesPerSide + c) * 2, false);
    return val === SRTM_VOID ? null : val;
  };

  const z00 = getSample(r0, c0);
  const z01 = getSample(r0, c1);
  const z10 = getSample(r1, c0);
  const z11 = getSample(r1, c1);

  if (z00 === null || z01 === null || z10 === null || z11 === null) {
    return z00 ?? z01 ?? z10 ?? z11 ?? null;
  }

  const dr = rowExact - r0;
  const dc = colExact - c0;
  const top = z00 * (1 - dc) + z01 * dc;
  const bottom = z10 * (1 - dc) + z11 * dc;
  return top * (1 - dr) + bottom * dr;
}

export function createSrtmElevationProvider(
  tilesDir: string,
  options?: { fallbackElevationM?: number },
): TerrainElevationProvider {
  const tileCache = new Map<string, Uint8Array | null>();
  const fallback = options?.fallbackElevationM ?? Number.NaN;

  return (latDeg: number, lonDeg: number): number => {
    const tileName = formatSrtmTileName(latDeg, lonDeg);
    let buf = tileCache.get(tileName);
    if (buf === undefined) {
      const fullPath = path.join(tilesDir, tileName);
      buf = fs.existsSync(fullPath) ? new Uint8Array(fs.readFileSync(fullPath)) : null;
      if (tileCache.size >= 8) tileCache.delete(tileCache.keys().next().value!);
      tileCache.set(tileName, buf);
    }
    if (!buf) return fallback;
    return sampleSrtmTileBuffer(buf, latDeg, lonDeg) ?? fallback;
  };
}
