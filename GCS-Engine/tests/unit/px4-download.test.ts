import { it, expect, vi } from 'vitest';
import { px4Catalog, px4Stable } from '../../src/api/downloads.js';
const image = { name: 'cubepilot_cubeorangeplus_default.px4', size: 1024, digest: 'sha256:' + '1'.repeat(64) };
const release = { tag_name: 'v1.18.0', draft: false, prerelease: false, assets: [image] };
it('lists only stable default images with pinned sha256', () => {
  const result = px4Catalog({
    ...release,
    assets: [
      image,
      { ...image, name: 'test_bootloader.bin' },
      { ...image, digest: null },
      { ...image, name: '../../path_default.px4' },
    ],
  });
  expect(result.images).toEqual([{ file: image.name, bytes: 1024, sha256: '1'.repeat(64) }]);
  expect(() => px4Catalog({ ...release, prerelease: true })).toThrow();
  expect(() => px4Catalog({ ...release, draft: true })).toThrow();
  expect(() => px4Catalog({ ...release, assets: [] })).toThrow();
});
it('rejects arbitrary upstreams and invalid board IDs before network access', async () => {
  await expect(px4Stable({ url: 'https://example.com/' })).rejects.toThrow();
  await expect(px4Stable({ file: image.name, release: 'v1.18.0', boardId: 0 })).rejects.toThrow();
});
import { buildingWays, stableImage } from '../../src/api/downloads.js';
it('restricts version and geographic inputs before fetching', async () => {
  await expect(px4Stable({ release: 'v1.2.3/other' })).rejects.toThrow();
  await expect(
    stableImage({ version: '../', family: 'Plane', board: 'CubeOrangePlus', boardId: 1063 }),
  ).rejects.toThrow();
  await expect(buildingWays({ south: 0, north: 1, west: 0, east: 1 })).rejects.toThrow();
});
it('converts Overpass lat/lon and rejects incomplete map responses', async () => {
  const fetchMock = vi.spyOn(globalThis, 'fetch');
  try {
    const area = { south: 2, west: 3, north: 2.01, east: 3.01 };
    fetchMock.mockResolvedValueOnce(
      Response.json({ elements: [{ tags: { height: '12' }, geometry: [{ lat: 2, lon: 3 }] }] }),
    );
    const doc = await buildingWays(area);
    expect(doc.features[0]?.geometry.coordinates).toEqual([[[3, 2]]]);
    expect(fetchMock.mock.calls[0]?.[1]?.method).toBe('POST');
    fetchMock.mockResolvedValueOnce(Response.json({ remark: 'timeout', elements: [] }));
    await expect(buildingWays(area)).rejects.toThrow();
    fetchMock.mockResolvedValueOnce(Response.json(release));
    expect((await px4Stable({ release: release.tag_name })).release).toBe(release.tag_name);
    expect(fetchMock.mock.calls[2]?.[0]).toBe(
      'https://api.github.com/repos/PX4/PX4-Autopilot/releases/tags/v1.18.0',
    );
  } finally {
    fetchMock.mockRestore();
  }
});
it('permits a pinned older release asset without replacing a published digest', () => {
  const pin = { file: image.name, sha256: '2'.repeat(64) };
  const legacy = { ...release, tag_name: 'v1.14.1', assets: [{ ...image, digest: null }] };
  expect(px4Catalog(legacy, pin).images[0]?.sha256).toBe(pin.sha256);
  expect(() => px4Catalog(release, pin)).toThrow(/differs/);
  expect(() => px4Catalog(legacy, { ...pin, file: 'other_default.px4' })).toThrow();
});
