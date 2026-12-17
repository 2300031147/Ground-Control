import { spawn, type ChildProcess } from 'node:child_process';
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
}

/**
 * Backend-only headless media probe and recording service wrapping ffprobe/ffmpeg.
 * Performs stream inspection and file capture without any GUI/video rendering components.
 */
export class VideoStreamService implements ManagedService {
  public readonly name = 'svc-video-stream';
  private readonly activeRecordings = new Map<string, { info: VideoStreamSession; proc: ChildProcess }>();

  async probeStream(uri: string, timeoutMs = 5000): Promise<VideoProbeInfo> {
    return new Promise<VideoProbeInfo>((resolve, reject) => {
      const proc = spawn(
        'ffprobe',
        ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', uri],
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

  startStreamRecording(uri: string, outputPath: string, opts?: { extraInputArgs?: string[] }): VideoStreamSession {
    const id = crypto.randomUUID();
    const args = [
      '-y',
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
    };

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
