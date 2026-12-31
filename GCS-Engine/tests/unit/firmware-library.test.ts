import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtemp, readFile, rm, stat, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import {
  FirmwareLibraryService,
  compareFirmwareVersions,
  libraryImportBase64Schema,
  libraryImportSchema,
  type FirmwareLibraryListFilter,
  type FirmwareLibraryPackageRecord,
  type FirmwareLibraryRepository,
} from '../../src/services/firmware-library.js';
import { GcsError } from '../../src/models/index.js';

class FakeRepo implements FirmwareLibraryRepository {
  readonly byId = new Map<string, FirmwareLibraryPackageRecord>();
  async savePackage(rec: FirmwareLibraryPackageRecord): Promise<void> {
    this.byId.set(rec.packageId, { ...rec });
  }
  async getPackage(packageId: string): Promise<FirmwareLibraryPackageRecord | null> {
    const rec = this.byId.get(packageId);
    return rec ? { ...rec } : null;
  }
  async listPackages(filter?: FirmwareLibraryListFilter): Promise<FirmwareLibraryPackageRecord[]> {
    return [...this.byId.values()]
      .filter((p) => (filter?.stack === undefined || p.stack === filter.stack) && (filter?.target === undefined || p.target === filter.target))
      .map((p) => ({ ...p }));
  }
  async deletePackage(packageId: string): Promise<boolean> {
    return this.byId.delete(packageId);
  }
  async touchPackage(packageId: string, atMs: number): Promise<void> {
    const rec = this.byId.get(packageId);
    if (rec) rec.lastUsedAtMs = atMs;
  }
}

const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');

let dir: string;
let repo: FakeRepo;
let svc: FirmwareLibraryService;
let clock: number;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'fw-lib-'));
  repo = new FakeRepo();
  clock = 1_000_000;
  svc = new FirmwareLibraryService(repo, dir, { now: () => clock });
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const base = { stack: 'ardupilot' as const, target: 'CubeOrange', version: '4.7.1', fileName: 'arducopter.apj' };

describe('import + list + usage', () => {
  it('imports bytes, stores at layout path, lists and reports usage', async () => {
    const bytes = Buffer.from('firmware-bytes-ap');
    const rec = await svc.importBytes({ ...base, bytes, sourceUrl: 'https://firmware.ardupilot.org/Copter/stable/CubeOrange/arducopter.apj' });
    expect(rec.sha256).toBe(sha(bytes));
    expect(rec.byteCount).toBe(bytes.length);
    expect(rec.storedPath).toBe(`ardupilot/CubeOrange/4.7.1/${sha(bytes)}-arducopter.apj`);
    expect(await readFile(path.join(dir, rec.storedPath))).toEqual(bytes);

    const listed = await svc.list();
    expect(listed.count).toBe(1);
    expect(listed.totalBytes).toBe(bytes.length);
    expect(listed.packages[0]?.packageId).toBe(rec.packageId);
    expect((await svc.list({ stack: 'px4' })).count).toBe(0);

    const usage = await svc.usage();
    expect(usage.totalBytes).toBe(bytes.length);
    expect(usage.count).toBe(1);
    expect(usage.byStack.ardupilot).toEqual({ count: 1, bytes: bytes.length });
    expect(usage.byStack.px4).toEqual({ count: 0, bytes: 0 });
  });

  it('imports via base64 convenience', async () => {
    const bytes = Buffer.from('px4-bytes');
    const rec = await svc.importBase64({ stack: 'px4', target: 'px4_fmu-v6c', version: '1.17.0', fileName: 'px4_fmu-v6c.px4', base64: bytes.toString('base64'), sha256: sha(bytes) });
    expect(rec.stack).toBe('px4');
    expect(await svc.getVerifiedBytes(rec.packageId)).toEqual(bytes);
  });

  it('rejects hash mismatch storing nothing', async () => {
    await expect(svc.importBytes({ ...base, bytes: Buffer.from('x'), sha256: '0'.repeat(64) })).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(repo.byId.size).toBe(0);
    expect((await svc.scan()).filesOnDisk).toBe(0);
  });

  it('dedupes identical metadata+sha256 and preserves conflicting metadata separately (Task 010)', async () => {
    const bytes = Buffer.from('dedupe-me');
    const first = await svc.importBytes({ ...base, bytes });
    clock += 5000;
    const duplicate = await svc.importBytes({ ...base, bytes });
    expect(duplicate.packageId).toBe(first.packageId);
    expect(duplicate.lastUsedAtMs).toBe(clock);
    expect((await svc.list()).count).toBe(1);
    expect((await repo.getPackage(first.packageId))?.lastUsedAtMs).toBe(clock);
    // Different version metadata with identical bytes must be preserved separately.
    const conflicting = await svc.importBytes({ ...base, version: '4.7.0', bytes });
    expect(conflicting.packageId).not.toBe(first.packageId);
    expect((await svc.list()).count).toBe(2);
  });

  it('rejects empty and oversize packages', async () => {
    await expect(svc.importBytes({ ...base, bytes: Buffer.alloc(0) })).rejects.toBeInstanceOf(GcsError);
    const tiny = new FirmwareLibraryService(repo, dir, { maxPackageBytes: 4 });
    await expect(tiny.importBytes({ ...base, bytes: Buffer.from('12345') })).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });
});

describe('verify + getVerifiedBytes', () => {
  it('verify ok, then corrupt (same size), size-mismatch (truncated), missing', async () => {
    const bytes = Buffer.from('verify-me-1234');
    const rec = await svc.importBytes({ ...base, bytes });
    expect(await svc.verify(rec.packageId)).toMatchObject({ status: 'ok', expectedSha256: sha(bytes), actualBytes: bytes.length });

    const abs = path.join(dir, rec.storedPath);
    await writeFile(abs, Buffer.from('verify-me-9999')); // same length, corrupt
    expect((await svc.verify(rec.packageId)).status).toBe('corrupt');

    await writeFile(abs, bytes.subarray(0, 5));
    const truncated = await svc.verify(rec.packageId);
    expect(truncated.status).toBe('size-mismatch');
    expect(truncated.actualBytes).toBe(5);

    await rm(abs);
    expect((await svc.verify(rec.packageId)).status).toBe('missing');
  });

  it('getVerifiedBytes refuses corrupt/missing and touches on success', async () => {
    const bytes = Buffer.from('flash-me');
    const rec = await svc.importBytes({ ...base, bytes });
    clock += 100;
    expect(await svc.getVerifiedBytes(rec.packageId)).toEqual(bytes);
    expect((await repo.getPackage(rec.packageId))?.lastUsedAtMs).toBe(clock);

    await writeFile(path.join(dir, rec.storedPath), Buffer.from('flash-XX'));
    await expect(svc.getVerifiedBytes(rec.packageId)).rejects.toMatchObject({ code: 'CONFLICT' });

    await rm(path.join(dir, rec.storedPath));
    await expect(svc.getVerifiedBytes(rec.packageId)).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('verify unknown id throws VALIDATION_ERROR', async () => {
    await expect(svc.verify('nope')).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });
});

describe('remove', () => {
  it('deletes file + record and frees bytes; tolerates already-missing file', async () => {
    const bytes = Buffer.from('remove-me');
    const rec = await svc.importBytes({ ...base, bytes });
    const abs = path.join(dir, rec.storedPath);
    expect((await svc.remove(rec.packageId))).toEqual({ removed: true, packageId: rec.packageId, bytesFreed: bytes.length });
    await expect(stat(abs)).rejects.toThrow();
    expect(repo.byId.size).toBe(0);

    const rec2 = await svc.importBytes({ ...base, bytes: Buffer.from('remove-two') });
    await rm(path.join(dir, rec2.storedPath));
    const res = await svc.remove(rec2.packageId);
    expect(res.removed).toBe(true);
    expect(repo.byId.size).toBe(0);
  });
});

describe('traversal + quota', () => {
  it('rejects traversal in target, version, fileName and stack', async () => {
    const bytes = Buffer.from('x');
    await expect(svc.importBytes({ ...base, target: '../evil', bytes })).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    await expect(svc.importBytes({ ...base, target: 'a/b', bytes })).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    await expect(svc.importBytes({ ...base, fileName: '../../evil.apj', bytes })).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    await expect(svc.importBytes({ ...base, fileName: 'a\\b.apj', bytes })).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    await expect(svc.importBytes({ ...base, version: '../1.0.0', bytes })).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    await expect(svc.importBytes({ ...base, stack: 'evil' as never, bytes })).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(repo.byId.size).toBe(0);
  });

  it('rejects when total quota would be exceeded, storing nothing', async () => {
    const limited = new FirmwareLibraryService(repo, dir, { maxTotalBytes: 10 });
    await limited.importBytes({ ...base, bytes: Buffer.from('123456') });
    await expect(limited.importBytes({ ...base, version: '4.7.2', bytes: Buffer.from('78901') })).rejects.toMatchObject({ code: 'CONFLICT' });
    expect((await limited.list()).count).toBe(1);
    expect((await limited.scan()).filesOnDisk).toBe(1);
  });
});

describe('findCompatible + groupedByTarget', () => {
  it('orders newest version first numerically (4.10 > 4.9)', async () => {
    for (const v of ['4.7.1', '4.10.0', '4.9.3']) {
      await svc.importBytes({ ...base, version: v, bytes: Buffer.from(`fw-${v}`) });
    }
    await svc.importBytes({ stack: 'px4', target: 'CubeOrange', version: '9.9.9', fileName: 'x.px4', bytes: Buffer.from('other-stack') });
    const found = await svc.findCompatible({ stack: 'ardupilot', target: 'CubeOrange' });
    expect(found.map((p) => p.version)).toEqual(['4.10.0', '4.9.3', '4.7.1']);
    expect(compareFirmwareVersions('4.10.0', '4.9.3')).toBeGreaterThan(0);

    const groups = await svc.groupedByTarget();
    expect(groups).toHaveLength(2);
    const ap = groups.find((g) => g.stack === 'ardupilot')!;
    expect(ap.versions).toEqual(['4.10.0', '4.9.3', '4.7.1']);
    expect(ap.latestVersion).toBe('4.10.0');
    expect(ap.count).toBe(3);
  });

  it('manufacturer filter narrows findCompatible', async () => {
    await svc.importBytes({ ...base, manufacturer: 'CubePilot', bytes: Buffer.from('a') });
    await svc.importBytes({ ...base, manufacturer: 'Other', version: '4.7.2', bytes: Buffer.from('b') });
    expect((await svc.findCompatible({ stack: 'ardupilot', target: 'CubeOrange', manufacturer: 'CubePilot' })).map((p) => p.manufacturer)).toEqual(['CubePilot']);
  });

  it('stores hardware metadata and ranks exact board/revision matches first', async () => {
    const exact = await svc.importBytes({
      ...base, version: '4.7.0', bytes: Buffer.from('exact'),
      boardId: 50, hardwareRevision: 'rev3', vehicleType: 'Copter', mcu: 'STM32H743',
    });
    expect(exact).toMatchObject({ boardId: 50, hardwareRevision: 'rev3', vehicleType: 'Copter', mcu: 'STM32H743' });
    await svc.importBytes({ ...base, version: '4.9.0', bytes: Buffer.from('legacy-no-meta') });
    await svc.importBytes({
      ...base, version: '4.10.0', bytes: Buffer.from('wrong-board'),
      boardId: 51, hardwareRevision: 'rev3', vehicleType: 'Copter', mcu: 'STM32H743',
    });
    const found = await svc.findCompatible({
      stack: 'ardupilot', target: 'CubeOrange',
      boardId: 50, hardwareRevision: 'rev3', vehicleType: 'Copter', mcu: 'STM32H743',
    });
    // Wrong recorded board excluded; exact metadata outranks newer legacy package.
    expect(found.map((p) => p.version)).toEqual(['4.7.0', '4.9.0']);
    expect(found[0]?.packageId).toBe(exact.packageId);
  });

  it('findCompatible matches PX4 file-derived targets to catalog variants', async () => {
    await svc.importBytes({
      stack: 'px4', target: 'px4_fmu-v6', version: '1.16.0', fileName: 'px4_fmu-v6_default.px4',
      bytes: Buffer.from('px4fw'), boardId: 9,
    });
    const byVariant = await svc.findCompatible({ stack: 'px4', target: 'FMUv6' });
    expect(byVariant.map((p) => p.target)).toEqual(['px4_fmu-v6']);
    // A conflicting recorded target never qualifies on board ID alone.
    const byBoard = await svc.findCompatible({ stack: 'px4', target: 'SomethingElse', boardId: 9 });
    expect(byBoard).toEqual([]);
    const wrongBoard = await svc.findCompatible({ stack: 'px4', target: 'SomethingElse', boardId: 8 });
    expect(wrongBoard).toEqual([]);
  });

  it('shared board IDs never qualify a conflicting target (RadioLink board 3)', async () => {
    await svc.importBytes({
      stack: 'radiolink', target: 'CrossFlight', version: '4.7.3', fileName: 'CrossFlight.apj',
      bytes: Buffer.from('crossflight-fw'), boardId: 3, vehicleType: 'Copter',
    });
    await svc.importBytes({
      stack: 'radiolink', target: 'CrossRace', version: '4.7.3', fileName: 'CrossRace.apj',
      bytes: Buffer.from('crossrace-fw'), boardId: 3, vehicleType: 'Copter',
    });
    const flightOnly = await svc.findCompatible({ stack: 'radiolink', target: 'CrossFlight', boardId: 3, vehicleType: 'Copter' });
    expect(flightOnly.map((p) => p.target)).toEqual(['CrossFlight']);
    expect(flightOnly[0]!.matchClass).toBe('verified');
    const raceOnly = await svc.findCompatible({ stack: 'radiolink', target: 'CrossRace', boardId: 3, vehicleType: 'Copter' });
    expect(raceOnly.map((p) => p.target)).toEqual(['CrossRace']);
    expect(raceOnly[0]!.matchClass).toBe('verified');
    // Target-less board-ID query (guided picker before model selection)
    // still lists both as merely potential; the operator must confirm the
    // exact printed model before using either.
    const boardOnly = await svc.findCompatible({ stack: 'radiolink', target: 'unknown', boardId: 3 });
    expect(boardOnly.map((p) => p.target).sort()).toEqual(['CrossFlight', 'CrossRace']);
    expect(boardOnly.every((p) => p.matchClass === 'potential')).toBe(true);
    // Vehicle type still filters conflicting packages.
    const wrongVehicle = await svc.findCompatible({ stack: 'radiolink', target: 'CrossFlight', boardId: 3, vehicleType: 'Plane' });
    expect(wrongVehicle).toEqual([]);
  });

  it('rejects invalid hardware metadata on import', async () => {
    await expect(svc.importBytes({
      ...base, bytes: Buffer.from('x'), boardId: -3,
    })).rejects.toThrowError(expect.objectContaining({ code: 'VALIDATION_ERROR' }));
    await expect(svc.importBytes({
      ...base, bytes: Buffer.from('y'), hardwareRevision: '',
    })).rejects.toThrowError(expect.objectContaining({ code: 'VALIDATION_ERROR' }));
  });
});

describe('scan', () => {
  it('removes *.tmp-* remnants and counts remaining files', async () => {
    const rec = await svc.importBytes({ ...base, bytes: Buffer.from('kept') });
    const nested = path.join(dir, 'ardupilot', 'CubeOrange', '4.7.1');
    await writeFile(path.join(nested, `${sha(Buffer.from('kept'))}-arducopter.apj.tmp-1-deadbeef`), 'partial');
    await writeFile(path.join(dir, 'stray.tmp-999'), 'partial');
    const result = await svc.scan();
    expect(result.tempRemoved).toBe(2);
    expect(result.filesOnDisk).toBe(1);
    expect((await svc.verify(rec.packageId)).status).toBe('ok');
    await mkdir(path.join(dir, 'empty-dir'), { recursive: true });
    expect((await svc.scan()).tempRemoved).toBe(0);
  });

  it('scan on missing library dir returns zeros', async () => {
    const ghost = new FirmwareLibraryService(repo, path.join(dir, 'does-not-exist'));
    expect(await ghost.scan()).toEqual({ tempRemoved: 0, filesOnDisk: 0 });
  });
});

describe('schemas', () => {
  it('libraryImportSchema parses base64 input and rejects unknown keys', () => {
    const parsed = libraryImportBase64Schema.parse({
      stack: 'inav', target: 'OMNIBUSF4', version: '7.0.0', fileName: 'inav.hex', base64: Buffer.from('hex').toString('base64'),
    });
    expect(parsed.stack).toBe('inav');
    expect(libraryImportSchema).toBe(libraryImportBase64Schema);
    expect(() => libraryImportBase64Schema.parse({ stack: 'inav', target: 'x/y', version: '7.0.0', fileName: 'inav.hex', base64: 'aGk=' })).toThrow();
    expect(() => libraryImportBase64Schema.parse({ stack: 'inav', target: 'OMNIBUSF4', version: '7.0', fileName: 'inav.hex', base64: 'aGk=' })).toThrow();
  });
});
