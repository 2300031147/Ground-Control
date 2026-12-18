import type { ManagedService } from '../../core/index.js';
import { GcsError, type ServiceHealth, type VehicleKey } from '../../models/index.js';
import type { MavlinkRouter } from '../../protocol/index.js';
import type { TransportManager } from '../../transport/index.js';
import type { VehicleRegistry } from '../../vehicle/index.js';

export type TerrainElevationProvider = (latDeg: number, lonDeg: number) => number | Promise<number>;

/**
 * RTK GPS RTCM3 fragmentation & injection + Terrain grid responder.
 */
export class RtkTerrainService implements ManagedService {
  public readonly name = 'svc-rtk-terrain';
  private rtcmSeq = 0;
  private elevationProvider: TerrainElevationProvider | null = null;
  private unsubPacket: (() => void) | null = null;
  private rtcmInjectedCount = 0;
  private terrainRequestsServed = 0;
  private failedTiles = 0;
  private readonly serving = new Set<string>();

  constructor(
    private readonly router: MavlinkRouter,
    private readonly transport: TransportManager,
    private readonly vehicles: VehicleRegistry,
  ) {}

  start(): void {
    if (this.unsubPacket) return;
    this.unsubPacket = this.router.onPacket(({ linkId, packet }) => {
      if (packet.msgName === 'TERRAIN_REQUEST' && this.elevationProvider && !this.serving.has(linkId)) {
        // The first field is uint64, too large for a JS number when high and low bits are both set.
        const mask = Buffer.alloc(8);
        mask.set(packet.payload.subarray(0,8));
        this.serving.add(linkId);
        void this.handleTerrainRequest(
          linkId,
          Number(packet.fields.lat ?? 0),
          Number(packet.fields.lon ?? 0),
          Number(packet.fields.grid_spacing ?? 100),
          mask.readBigUInt64LE(),
        ).catch(() => { this.failedTiles++; }).finally(() => this.serving.delete(linkId));
      }
    });
  }

  stop(): void {
    this.unsubPacket?.();
    this.unsubPacket = null;
  }

  setElevationProvider(provider: TerrainElevationProvider | null): void {
    this.elevationProvider = provider;
  }

  /**
   * Splits an RTCM3 correction packet (up to 720 bytes = 4x180B) into GPS_RTCM_DATA MAVLink frames
   * per official MAVLink GPS_RTCM_DATA fragmentation flags:
   *   bit 0: 1 if fragmented, bits 1..2: fragment ID (0..3), bits 3..7: 5-bit sequence ID.
   */
  async injectRtcm(rtcmBytes: Uint8Array, options?: { linkId?: string; vehicleKey?: VehicleKey }): Promise<number> {
    if (rtcmBytes.length === 0 || rtcmBytes.length > 720) {
      throw new GcsError('VALIDATION_ERROR', `RTCM payload length ${rtcmBytes.length} out of range (1..720 bytes)`);
    }

    const targetLinks: string[] = [];
    if (options?.vehicleKey) {
      targetLinks.push(this.vehicles.getSession(options.vehicleKey).identity.linkId);
    } else if (options?.linkId) {
      targetLinks.push(options.linkId);
    } else {
      for (const l of this.transport.listLinks()) {
        if (l.state === 'connected') targetLinks.push(l.linkId);
      }
    }

    const seq = (this.rtcmSeq++) & 0x1f;
    // Until the fourth fragment, a short fragment marks the end of a fragmented packet.
    const totalFrags = rtcmBytes.length <= 180 ? 1 : Math.min(4, Math.floor(rtcmBytes.length / 180) + 1);
    const isFragmented = totalFrags > 1 ? 1 : 0;
    let sentFrames = 0;

    for (let fragIdx = 0; fragIdx < totalFrags; fragIdx++) {
      const slice = rtcmBytes.subarray(fragIdx * 180, Math.min(rtcmBytes.length, (fragIdx + 1) * 180));
      const dataArr = new Array<number>(180).fill(0);
      for (let i = 0; i < slice.length; i++) dataArr[i] = slice[i]!;
      const flags = (seq << 3) | ((fragIdx & 0x03) << 1) | isFragmented;

      for (const linkId of targetLinks) {
        await this.router.sendMessage(linkId, 'GPS_RTCM_DATA', {
          flags,
          len: slice.length,
          data: dataArr,
        });
        sentFrames++;
      }
    }
    this.rtcmInjectedCount += sentFrames;
    return sentFrames;
  }

  private async handleTerrainRequest(
    linkId: string,
    latE7: number,
    lonE7: number,
    gridSpacingM: number,
    mask: bigint,
  ): Promise<void> {
    const provider = this.elevationProvider;
    if (!provider || gridSpacingM <= 0 || Math.abs(latE7) >= 900000000 || Math.abs(lonE7) > 1800000000) return;
    const baseLat = latE7 * 1e-7;
    const baseLon = lonE7 * 1e-7;
    const step = gridSpacingM / 111319.49;
    const stepLon = step / Math.cos(baseLat * Math.PI / 180);
    for (let gridbit = 0; gridbit < 56; gridbit++) {
      if ((mask & (1n << BigInt(gridbit))) === 0n) continue;
      const samples: number[] = [];
      try {
        for (let i = 0; i < 16; i++) {
          if (provider !== this.elevationProvider || !this.unsubPacket) return;
          const row = 4 * Math.floor(gridbit / 8) + Math.floor(i / 4);
          const col = 4 * (gridbit % 8) + i % 4;
          const lat = baseLat + row * step;
          const lon = baseLon + col * stepLon;
          if (lat > 90 || lon > 180) throw new Error('Invalid tile bounds');
          const elevation = await provider(lat, lon);
          if (!Number.isFinite(elevation) || elevation < -32767 || elevation > 32767) throw new Error('No elevation');
          samples.push(Math.round(elevation));
        }
        if (provider !== this.elevationProvider || !this.unsubPacket) return;
        await this.router.sendMessage(linkId, 'TERRAIN_DATA', {
          lat: latE7, lon: lonE7, grid_spacing: gridSpacingM, gridbit, data: samples,
        });
        this.terrainRequestsServed++;
      } catch {
        this.failedTiles++;
      }
    }
  }

  getHealth(): ServiceHealth {
    return {
      name: this.name,
      healthy: this.failedTiles === 0,
      status: `rtcmFrames=${this.rtcmInjectedCount}, terrainTiles=${this.terrainRequestsServed}, failedTiles=${this.failedTiles}`,
      lastUpdatedAtMs: Date.now(),
    };
  }
}
