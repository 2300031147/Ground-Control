import { regionalFormat } from '../api/locale.ts';
import React from 'react';
import { LinkedReplay } from './StationExtras.tsx';
import { Section, fmt, station, useRead, useTask } from './Tools.tsx';

export default function ReplayPage({ records = [] }: { records?: Record<string, any>[] }) {
  const { run, feedback } = useTask();
  const { data: s, error } = useRead('playback/status', 500);
  const action = (name: string, b = {}) =>
    run(async () => {
      await station('playback/' + name, b);
    });

  return (
    <div className="cal-dashboard">
      <main className="cal-workspace tools" style={{ maxWidth: 1080 }}>
        <h2>Replay flight data</h2>
        <Section title="Offline replay">
          <p>
            {error || 'Playback runs in an isolated engine session. Live controls remain linked to the aircraft.'}
          </p>
          {records
            .filter((r) => r.endedAtMs)
            .map((r) => (
              <button key={r.recordingId} onClick={() => action('open', { recordingId: r.recordingId })}>
                {new Date(r.startedAtMs).toLocaleString(regionalFormat)} · {r.packetCount} packets
              </button>
            ))}
          {!records.length && <p>No recorded sessions available.</p>}
          {s?.recordingId && (
            <>
              <div>
                {s.recordingId} · {fmt(s.currentOffsetMs / 1000, 1)} / {fmt(s.durationMs / 1000, 1)} s · packet{' '}
                {s.cursorIndex} of {s.totalPackets}
              </div>
              <input
                aria-label="Replay position"
                type="range"
                min={0}
                max={s.durationMs}
                defaultValue={s.currentOffsetMs}
                key={s.recordingId}
                onPointerUp={(e) => action('seek', { offsetMs: Number(e.currentTarget.value) })}
                onKeyUp={(e) => action('seek', { offsetMs: Number(e.currentTarget.value) })}
              />
              <LinkedReplay key={s.recordingId} status={s} />
              <progress max={s.durationMs || 1} value={s.currentOffsetMs} />
              <div className="tool-row">
                <button onClick={() => action(s.playing ? 'pause' : 'play')}>
                  {s.playing ? 'Pause' : 'Play'}
                </button>
                {[0.5, 1, 2, 4].map((rate) => (
                  <button key={rate} aria-pressed={rate === s.speed} onClick={() => action('speed', { rate })}>
                    {rate}×
                  </button>
                ))}
              </div>
            </>
          )}
          {feedback}
        </Section>
      </main>
    </div>
  );
}
