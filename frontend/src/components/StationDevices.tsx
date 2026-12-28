import React, { useState } from 'react';
import type { Fields } from '../contracts.ts';
import { Section, station, useRead, useTask } from './Tools.tsx';

interface SavedPosition {
  ecef: number[];
  accuracyM: number;
}
function readBase(): SavedPosition | undefined {
  try {
    return JSON.parse(localStorage.getItem('gnss.base.ecef') || 'null') ?? undefined;
  } catch {
    return undefined;
  }
}
export function StationDevices({ tab, settings, id }: { tab: string; settings: Fields; id?: string | null }) {
  const { data, error } = useRead('station-runtime', 1000),
    { run, busy, feedback } = useTask();
  const { data: ports } = useRead(tab === 'gnss' ? 'serial-devices' : null, 3000);
  const [position, setPosition] = useState(readBase);
  const control = (action: string, fields: Fields = {}, confirmation?: string) =>
    run(async () => {
      if (confirmation && !confirm(confirmation)) return;
      await station('station-runtime', { action, ...fields, confirm: !!confirmation });
      return 'Request sent';
    });
  if (!data) return <p>{error || 'Checking station devices…'}</p>;
  if (tab === 'telemetry')
    return (
      <Section title="Automatic recording">
        {data.logError ||
          (data.automaticRecording
            ? 'Recording · ' + data.automaticRecording
            : settings.record
              ? 'Waiting for a new controller session'
              : 'Disabled')}
      </Section>
    );
  if (tab === 'adsb')
    return (
      <Section title="External traffic · SBS port">
        <p>
          {data.trafficError ||
            (data.trafficConnected ? 'Connected · reports expire in 15 seconds' : 'Disconnected')}
        </p>
        <button
          disabled={busy || !settings.host || data.trafficConnected}
          onClick={() => control('traffic-start', { host: settings.host, port: settings.port })}
        >
          Connect saved feed
        </button>
        <button disabled={busy} onClick={() => control('traffic-stop')}>
          Disconnect
        </button>
        {data.traffic.map((a: Fields) => (
          <p key={a.icao}>
            {a.icao} · {a.latitude}, {a.longitude} · {a.altitudeFt ?? '—'} ft
          </p>
        ))}
        {feedback}
      </Section>
    );
  const s = data.survey;
  return (
    <Section title={tab === 'gnss' ? 'Serial receiver' : 'u-blox base · TMODE3'}>
      <p>{data.receiverError || data.serial || 'Open the receiver under GNSS receiver.'}</p>
      {tab === 'gnss' && (
        <>
          <p>{ports?.devices?.map((p: Fields) => p.path).join(' · ') || 'No serial devices'}</p>
          <button
            disabled={busy || !!data.serial}
            onClick={() => control('open', { path: settings.serialPath, baudRate: settings.baudRate })}
          >
            Open saved port
          </button>
          <button disabled={busy || !data.serial} onClick={() => control('close')}>
            Close receiver
          </button>
          {data.fix && (
            <p>
              {data.fix.latitude}, {data.fix.longitude} · {data.fix.satellites} satellites ·{' '}
              {Math.ceil((Date.now() - data.fix.updated) / 1000)} s ago
            </p>
          )}
        </>
      )}
      {tab === 'rtk' && data.serial && (
        <>
          <p>Use a dedicated u-blox base with RTCM output configured. Receiver settings are volatile.</p>
          <button
            disabled={busy}
            onClick={() => control('identify', {}, 'Query the u-blox receiver on ' + data.serial + '?')}
          >
            Identify base
          </button>
          {data.identified && (
            <>
              <p>{data.configuration}</p>
              <button
                disabled={busy}
                onClick={() =>
                  control(
                    'configure',
                    {
                      mode: {
                        mode: 'survey',
                        seconds: settings.surveySeconds,
                        accuracyM: settings.accuracyM,
                      },
                    },
                    'Start a new survey at this stationary base?',
                  )
                }
              >
                Start survey
              </button>
              <button
                disabled={busy}
                onClick={() =>
                  control('configure', { mode: { mode: 'disable' } }, 'Disable time mode at this base?')
                }
              >
                Disable base mode
              </button>
              {s && (
                <p>
                  {Date.now() - s.updated > 6000
                    ? 'Stale'
                    : s.active
                      ? 'Surveying'
                      : s.valid
                        ? 'Valid'
                        : 'Invalid'}{' '}
                  · {s.seconds} s · {s.accuracyM} m · {s.observations} observations
                </p>
              )}
              <button
                disabled={!s?.valid || s.active || Date.now() - s.updated > 6000}
                onClick={() => {
                  const saved = { ecef: s.ecef, accuracyM: s.accuracyM };
                  localStorage.setItem('gnss.base.ecef', JSON.stringify(saved));
                  setPosition(saved);
                }}
              >
                Save surveyed position
              </button>
              {position && (
                <button
                  disabled={busy}
                  onClick={() =>
                    control(
                      'configure',
                      { mode: { mode: 'fixed', position } },
                      'Confirm this antenna is at the saved ECEF position in metres · ' +
                        position.ecef.join(', '),
                    )
                  }
                >
                  Use saved position
                </button>
              )}
            </>
          )}
          <p>
            RTCM received {data.corrections} · sent {data.sent} · invalid packets {data.invalid}
          </p>
          {data.forwarding ? (
            <button onClick={() => control('stop-forward')}>Stop corrections to {data.forwarding}</button>
          ) : (
            <button
              disabled={!id || busy || !data.corrections}
              onClick={() =>
                control('forward', { key: id }, 'Forward this receiver’s RTCM corrections to ' + id + '?')
              }
            >
              Forward corrections
            </button>
          )}
        </>
      )}
      {feedback}
    </Section>
  );
}
