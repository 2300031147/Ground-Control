import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import type { ManagedService } from '../../core/index.js';
import { GcsError, type ServiceHealth } from '../../models/index.js';

export interface VideoProbeInfo {
  uri: string;
  formatName: string;
  codecName: string;
  width: number;
  height: number;
  fps: number | null;
}

export interface VideoStreamSession {
  streamSessionId: string;
  uri: string;
  outputPath: string;
  startedAtMs: number;
  active: boolean;
  vehicleKey?: string;
  componentId?: number;
  streamId?: number;
}

/**
 * Backend-only headless media probe and recording service wrapping ffprobe/ffmpeg.
 * Performs stream inspection and file capture without any GUI/video rendering components.
 */
export class VideoStreamService implements ManagedService {
  public readonly name = 'svc-video-stream';
  private readonly activeRecordings = new Map<string, { info: VideoStreamSession; proc: ChildProcess }>();

  constructor(private readonly folder='./recordings') {}
  listRecordings(){return [...this.activeRecordings.values()].map(({info})=>({...info}));}
  async record(
    uri: string,
    format: 'mp4' | 'mov' | 'mkv',
    meta?: { vehicleKey?: string; componentId?: number; streamId?: number },
  ) {
    await mkdir(this.folder, { recursive: true });
    if (this.activeRecordings.size >= 4) throw new GcsError('CONFLICT', 'Recording limit reached');
    return this.startStreamRecording(uri, join(this.folder, crypto.randomUUID() + '.' + format), meta);
  }
  async snapshot(uri:string){
    const {stdout}=await promisify(execFile)('ffmpeg',['-nostdin','-v','error',...this.protocolArgs(uri),
      '-i',uri,'-frames:v','1','-f','image2pipe','-vcodec','mjpeg','pipe:1'],
      {encoding:'buffer',timeout:8000,maxBuffer:8*1024*1024,killSignal:'SIGKILL'});
    if(!stdout.length)throw new GcsError('PROTOCOL_ERROR','No video frame received');
    return {mime:'image/jpeg',base64:stdout.toString('base64')};
  }

  async probeStream(uri: string, timeoutMs = 5000): Promise<VideoProbeInfo> {
    return new Promise<VideoProbeInfo>((resolve, reject) => {
      const proc = spawn(
        'ffprobe',
        ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', ...this.protocolArgs(uri), uri],
        { stdio: ['ignore', 'pipe', 'pipe'] },
      );

      let stdout = '';
      let stderr = '';
      let settled = false;

      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        proc.kill('SIGKILL');
        reject(new GcsError('TIMEOUT', `ffprobe timed out for ${uri}`));
      }, timeoutMs);
      timer.unref?.();

      proc.stdout.on('data', (d) => {
        stdout += String(d);
      });
      proc.stderr.on('data', (d) => {
        stderr += String(d);
      });
      proc.on('error', (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(new GcsError('TRANSPORT_ERROR', `ffprobe failed: ${err.message}`));
      });
      proc.on('close', (code) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (code !== 0) {
          reject(new GcsError('TRANSPORT_ERROR', `ffprobe exited with code ${code}: ${stderr}`));
          return;
        }
        try {
          const parsed = JSON.parse(stdout) as {
            format?: { format_name?: string };
            streams?: Array<{
              codec_type?: string;
              codec_name?: string;
              width?: number;
              height?: number;
              r_frame_rate?: string;
            }>;
          };
          const vStream = parsed.streams?.find((s) => s.codec_type === 'video') ?? parsed.streams?.[0];
          let fps: number | null = null;
          if (vStream?.r_frame_rate && vStream.r_frame_rate.includes('/')) {
            const [num, den] = vStream.r_frame_rate.split('/').map(Number);
            if (num && den) fps = Number((num / den).toFixed(2));
          }
          resolve({
            uri,
            formatName: parsed.format?.format_name ?? 'unknown',
            codecName: vStream?.codec_name ?? 'unknown',
            width: vStream?.width ?? 0,
            height: vStream?.height ?? 0,
            fps,
          });
        } catch (err) {
          reject(new GcsError('PROTOCOL_ERROR', `Failed to parse ffprobe output: ${String(err)}`));
        }
      });
    });
  }

  private previews=0;
  preview(uri:string){
    if(this.previews>=2)throw new GcsError('CONFLICT','Close an existing preview first');
    const proc=spawn('ffmpeg',['-nostdin','-loglevel','error',...this.protocolArgs(uri),'-i',uri,'-an','-vf','fps=10,scale=min(960\\,iw):-2','-c:v','mjpeg','-q:v','5','-f','image2pipe','pipe:1'],{stdio:['ignore','pipe','ignore']});
    this.previews++;
    proc.once('close',()=>{this.previews--});
    return proc;
  }

  /**
   * H.264 remux preview: copies the encoded stream into fragmented MP4 for
   * browser MSE playback (full frame rate, no transcoding CPU). Falls back to
   * the MJPEG preview pipeline when the input is not H.264.
   */
  remuxArgs(uri: string): string[] {
    return [
      '-nostdin', '-loglevel', 'error', ...this.protocolArgs(uri),
      '-i', uri, '-an', '-c:v', 'copy',
      '-movflags', 'frag_keyframe+empty_moov+default_base_moof',
      '-f', 'mp4', 'pipe:1',
    ];
  }

  remuxPreview(uri: string) {
    if (this.previews >= 2) throw new GcsError('CONFLICT', 'Close an existing preview first');
    const proc = spawn('ffmpeg', this.remuxArgs(uri), { stdio: ['ignore', 'pipe', 'ignore'] });
    this.previews++;
    proc.once('close', () => { this.previews--; });
    return proc;
  }

  private probeCache = new Map<string, { codecName: string; atMs: number }>();

  /** Resolves the input codec for the remux decision, with a short cache so reconnects stay fast. */
  async codecForRemux(uri: string, nowMs = Date.now()): Promise<'h264' | null> {
    const cached = this.probeCache.get(uri);
    if (!cached || nowMs - cached.atMs > 60_000) {
      const info = await this.probeStream(uri, 4000);
      this.probeCache.set(uri, { codecName: info.codecName, atMs: nowMs });
      return info.codecName === 'h264' ? 'h264' : null;
    }
    return cached.codecName === 'h264' ? 'h264' : null;
  }

  private protocolArgs(uri:string){
    return /^(udp|rtsp):/.test(uri)?['-protocol_whitelist','udp,rtp,tcp,rtsp']:[];
  }

  startStreamRecording(
    uri: string,
    outputPath: string,
    opts?: { extraInputArgs?: string[]; vehicleKey?: string; componentId?: number; streamId?: number },
  ): VideoStreamSession {
    const id = crypto.randomUUID();
    const args = [
      '-n', ...this.protocolArgs(uri),
      ...(opts?.extraInputArgs ?? []),
      '-i',
      uri,
      '-c',
      'copy',
      outputPath,
    ];
    const proc = spawn('ffmpeg', args, { stdio: ['pipe', 'ignore', 'pipe'] });
    const info: VideoStreamSession = {
      streamSessionId: id,
      uri,
      outputPath,
      startedAtMs: Date.now(),
      active: true,
      ...(opts?.vehicleKey ? { vehicleKey: opts.vehicleKey } : {}),
      ...(opts?.componentId !== undefined ? { componentId: opts.componentId } : {}),
      ...(opts?.streamId !== undefined ? { streamId: opts.streamId } : {}),
    };

    proc.stderr?.resume();
    proc.stdin?.on('error',()=>{});
    proc.on('error',()=>{info.active=false;this.activeRecordings.delete(id);});
    proc.on('close', () => {
      info.active = false;
      this.activeRecordings.delete(id);
    });

    this.activeRecordings.set(id, { info, proc });
    return { ...info };
  }

  async stopStreamRecording(streamSessionId: string): Promise<VideoStreamSession> {
    const entry = this.activeRecordings.get(streamSessionId);
    if (!entry) {
      throw new GcsError('VALIDATION_ERROR', `Video stream session '${streamSessionId}' not found`);
    }
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        entry.proc.kill('SIGKILL');
        resolve();
      }, 2000);
      entry.proc.once('close', () => {
        clearTimeout(timer);
        resolve();
      });
      entry.proc.stdin?.write('q\n');
    });
    entry.info.active = false;
    this.activeRecordings.delete(streamSessionId);
    return { ...entry.info };
  }

  async stop(): Promise<void> {
    await Promise.all([...this.activeRecordings.keys()].map((id) => this.stopStreamRecording(id).catch(() => {})));
  }

  getHealth(): ServiceHealth {
    return {
      name: this.name,
      healthy: true,
      status: `${this.activeRecordings.size} active stream recordings`,
      lastUpdatedAtMs: Date.now(),
    };
  }
}
