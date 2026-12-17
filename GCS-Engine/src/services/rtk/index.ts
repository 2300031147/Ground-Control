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

  constructor(
    private readonly router: MavlinkRouter,
    private readonly transport: TransportManager,
    private readonly vehicles: VehicleRegistry,
  ) {}

  start(): void {
    if (this.unsubPacket) return;
    this.unsubPacket = this.router.onPacket(({ linkId, packet }) => {
      if (packet.msgName === 'TERRAIN_REQUEST' && this.elevationProvider) {
        void this.handleTerrainRequest(
          linkId,
          Number(packet.fields.lat ?? 0),
          Number(packet.fields.lon ?? 0),
          Number(packet.fields.grid_spacing ?? 100),
          BigInt(Math.trunc(Number(packet.fields.mask ?? 0))),
        );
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
    const totalFrags = Math.ceil(rtcmBytes.length / 180);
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
    if (!this.elevationProvider) return;
    // Terrain grid uses 8x7 = 56 points split into 4x4 (16-point) blocks; respond for requested gridbit blocks
    const baseLat = latE7 * 1e-7;
    const baseLon = lonE7 * 1e-7;
    const degPerMeterLat = 1 / 111111;
    const degPerMeterLon = 1 / (111111 * Math.max(0.1, Math.cos((baseLat * Math.PI) / 180)));

    for (let gridbit = 0; gridbit < 56; gridbit++) {
      if ((mask & (1n << BigInt(gridbit))) === 0n) continue;
      // Send 16 samples starting from gridbit
      const samples = new Array<number>(16).fill(0);
      for (let i = 0; i < 16; i++) {
        const idx = gridbit + i;
        const row = Math.floor(idx / 8);
        const col = idx % 8;
        const lat = baseLat + row * gridSpacingM * degPerMeterLat;
        const lon = baseLon + col * gridSpacingM * degPerMeterLon;
        samples[i] = Math.round(await this.elevationProvider(lat, lon));
      }
      await this.router
        .sendMessage(linkId, 'TERRAIN_DATA', {
          lat: latE7,
          lon: lonE7,
          grid_spacing: gridSpacingM,
          gridbit,
          data: samples,
        })
        .catch(() => {});
      this.terrainRequestsServed++;
      break; // Serve requested gridbit tile per request
    }
  }

  getHealth(): ServiceHealth {
    return {
      name: this.name,
      healthy: true,
      status: `rtcmFrames=${this.rtcmInjectedCount}, terrainTiles=${this.terrainRequestsServed}`,
      lastUpdatedAtMs: Date.now(),
    };
  }
}
