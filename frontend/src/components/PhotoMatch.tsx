import React, { useState } from 'react';
import { strToU8, zipSync } from 'fflate';
import { Section, station, useTask, base64 } from './Tools.tsx';
import { saveBytes } from '../api/browserFiles.ts';
import { photoTime, taggedCopy, trackFromTlog, xmpSidecar, type Fix } from '../planning/photoTrack.ts';

interface Match {
  name: string;
  matched: boolean;
  fix?: Fix;
  deltaMs?: number;
}
export function PhotoMatch() {
  const [log, setLog] = useState<File>(),
    [files, setFiles] = useState<File[]>([]),
    [offset, adjust] = useState(0);
  const [results, show] = useState<Match[]>([]),
    { run, busy, feedback } = useTask();
  return (
    <Section title="Tag JPEG copies from a flight log">
      <label>
        Telemetry log{' '}
        <input
          disabled={busy}
          type="file"
          accept=".tlog"
          onChange={(e) => {
            show([]);
            setLog(e.target.files?.[0]);
          }}
        />
      </label>
      <label>
        Photos{' '}
        <input
          disabled={busy}
          type="file"
          accept=".jpg,.jpeg"
          multiple
          onChange={(e) => {
            show([]);
            setFiles(Array.from(e.target.files ?? []));
          }}
        />
      </label>
      <label>
        Seconds to add to camera time{' '}
        <input
          disabled={busy}
          type="number"
          step="0.1"
          value={offset}
          onChange={(e) => {
            show([]);
            adjust(e.target.valueAsNumber);
          }}
        />
      </label>
      <p>Camera times without a timezone are treated as UTC. Match within one second.</p>
      <button
        disabled={!files.length || !log || busy}
        onClick={() =>
          run(async () => {
            if (
              !log ||
              !Number.isFinite(offset) ||
              files.reduce((n, f) => n + f.size, 0) > 120 * 1024 * 1024 ||
              log.size > 256 * 1024 * 1024
            )
              throw Error('Check offset. Select up to 120 MB of photos and a log up to 256 MB.');
            const fixes = trackFromTlog(await log.arrayBuffer());
            const photos: Array<{ name: string; utcMs: number }> = [];
            const missingTimestamp = new Set<string>();
            if (new Set(files.map((f) => f.name)).size !== files.length) throw Error('Duplicate photo names');
            for (const file of files) {
              try {
                photos.push({
                  name: file.name,
                  utcMs: photoTime(atob(await base64(file))) + Math.round(offset * 1000),
                });
              } catch {
                missingTimestamp.add(file.name);
              }
            }
            const matches: Match[] = [...missingTimestamp].map((name) => ({ name, matched: false }));
            for (let i = 0; i < photos.length; i += 200) {
              const group = photos.slice(i, i + 200),
                times = group.map((p) => p.utcMs);
              const nearby = fixes.filter((f) => times.some((t) => Math.abs(f.utcMs - t) <= 1000));
              if (!nearby.length) {
                matches.push(...group.map((p) => ({ name: p.name, matched: false })));
                continue;
              }
              const res = await station('analysis/geotag', {
                photos: group,
                fixes: nearby,
                maxDeltaMs: 1000,
              });
              matches.push(...res.photos);
            }
            show(matches);
            return matches.filter((p) => p.matched).length + ' of ' + files.length + ' matched';
          })
        }
      >
        Preview matches
      </button>
      {feedback}
      {results.some((m) => m.matched) && (
        <button
          disabled={busy}
          onClick={() =>
            run(async () => {
              const output: Record<string, Uint8Array> = Object.create(null);
              for (const [i, file] of files.entries()) {
                const fix = results.find((p) => p.name === file.name)?.fix;
                if (fix) {
                  const safeName = file.name.replace(/[^a-z0-9._-]/gi, '_');
                  output[i + 1 + '-' + safeName] = taggedCopy(atob(await base64(file)), fix);
                  output['xmp/' + safeName.replace(/\.[^.]+$/, '') + '.xmp'] = strToU8(xmpSidecar(file.name, fix));
                }
              }
              saveBytes('tagged-photos.zip', zipSync(output, { level: 0 }));
            })
          }
        >
          Download tagged copies
        </button>
      )}
      {results.map((p) => (
        <p key={p.name}>
          {p.name} ·{' '}
          {p.fix ? p.fix.latitude + ', ' + p.fix.longitude + ' · ' + p.deltaMs + ' ms' : 'Unmatched'}
        </p>
      ))}
    </Section>
  );
}
