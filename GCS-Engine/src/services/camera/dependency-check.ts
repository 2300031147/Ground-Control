import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

/**
 * FFmpeg/FFprobe dependency diagnostics (Task 096).
 *
 * Resolves the tools by bare name through PATH (no machine-specific
 * hardcoded paths), probes `-version` with a bounded timeout, and
 * reports exactly what was found. Missing tools are reported as a
 * capability gap with setup guidance — never as a successful probe.
 */
export interface MediaToolProbe {
  tool: 'ffmpeg' | 'ffprobe';
  found: boolean;
  version: string | null;
  error: string | null;
}

export type MediaToolRunner = (tool: string, args: string[]) => Promise<string>;

const defaultRunner: MediaToolRunner = async (tool, args) => {
  const { stdout } = await execFileAsync(tool, args, { timeout: 5000 });
  return stdout;
};

export async function probeMediaTool(
  tool: 'ffmpeg' | 'ffprobe',
  run: MediaToolRunner = defaultRunner,
): Promise<MediaToolProbe> {
  try {
    const out = await run(tool, ['-version']);
    const firstLine = out.split(/\r?\n/)[0]?.trim() ?? '';
    if (!firstLine) {
      return { tool, found: false, version: null, error: `${tool} returned empty version output` };
    }
    const versionMatch = firstLine.match(/^ff(?:mpeg|probe) version\s+(\S+)/i);
    return { tool, found: true, version: versionMatch?.[1] || firstLine || null, error: null };
  } catch (e) {
    const err = e as NodeJS.ErrnoException & { killed?: boolean };
    const code = err?.code;
    const message =
      code === 'ENOENT'
        ? `${tool} was not found on PATH`
        : code === 'EACCES'
          ? `${tool} was found but is not executable (permission denied)`
          : code === 'ETIMEDOUT' || err?.killed
            ? `${tool} version probe timed out`
            : `${tool} probe failed: ${e instanceof Error ? e.message : String(e)}`;
    return { tool, found: false, version: null, error: message };
  }
}

export interface MediaCapabilities {
  preview: boolean;
  snapshot: boolean;
  recording: boolean;
  probe: boolean;
}

export interface MediaDependencyReport {
  ffmpeg: MediaToolProbe;
  ffprobe: MediaToolProbe;
  videoCapable: boolean;
  capabilities: MediaCapabilities;
  checkedAtMs: number;
  guidance: string[];
}

export async function mediaDependencyReport(
  run: MediaToolRunner = defaultRunner,
  nowMs = Date.now(),
): Promise<MediaDependencyReport> {
  const [ffmpeg, ffprobe] = await Promise.all([probeMediaTool('ffmpeg', run), probeMediaTool('ffprobe', run)]);
  const guidance: string[] = [];
  if (!ffmpeg.found) guidance.push('Install FFmpeg (which provides ffmpeg and ffprobe) and ensure it is on PATH, then restart the backend. Video preview/recording stays unavailable until then.');
  if (!ffprobe.found && ffmpeg.found) guidance.push('ffprobe is missing while ffmpeg was found; reinstall FFmpeg or add ffprobe to PATH. Stream probing stays unavailable.');
  if (ffmpeg.found && ffprobe.found) guidance.push('FFmpeg and FFprobe found; video capabilities are available.');
  return {
    ffmpeg,
    ffprobe,
    videoCapable: ffmpeg.found && ffprobe.found,
    capabilities: {
      preview: ffmpeg.found,
      snapshot: ffmpeg.found,
      recording: ffmpeg.found,
      probe: ffprobe.found,
    },
    checkedAtMs: nowMs,
    guidance,
  };
}
