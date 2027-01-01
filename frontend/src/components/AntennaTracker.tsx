import React, { useEffect, useState } from 'react';
import { vehicleRequest } from '../api/gcsClient.ts';
import { current } from '../api/useFlightData.ts';
import { useRead } from '../api/useRead.ts';
import { endpoint, auth } from './Tools.tsx';
import { cardinalPoint, panServoUs, tiltServoUs, trackerAim, validLatLon } from '../planning/trackerAim.ts';

interface TrackerSite {
  lat: number;
  lon: number;
  alt: number;
  headingDeg: number;
}

function positionOf(snap: unknown): { lat: number; lon: number; altMslM: number; headingDeg: number | null } | null {
  const pos = current((snap as any)?.flight?.globalPosition);
  if (!pos || !validLatLon({ lat: pos.latDeg, lon: pos.lonDeg })) return null;
  const hud = current((snap as any)?.flight?.vfrHud);
  return {
    lat: pos.latDeg,
    lon: pos.lonDeg,
    altMslM: Number.isFinite(pos.altMslM) ? pos.altMslM : 0,
    headingDeg: pos.headingDeg ?? hud?.heading ?? null,
  };
}

function SiteFields({
  site,
  onSite,
}: {
  site: { lat: string; lon: string; alt: string };
  onSite: (next: { lat: string; lon: string; alt: string }) => void;
}) {
  return (
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
      {(
        [
          ['lat', 'Latitude', 'required'],
          ['lon', 'Longitude', 'required'],
          ['alt', 'Altitude (m MSL)', '0'],
        ] as const
      ).map(([field, label, placeholder]) => (
        <label key={field} style={{ display: 'grid', gap: 4, fontSize: 12 }}>
          {label}
          <input
            value={site[field]}
            inputMode="decimal"
            style={{ width: 170 }}
            placeholder={placeholder}
            onChange={(e) => onSite({ ...site, [field]: e.target.value })}
          />
        </label>
      ))}
    </div>
  );
}

// One target: polls its own telemetry and renders the live aim. A component so
// the per-target useRead hook is legal.
function TrackerTarget({
  id,
  site,
  servoLink,
  panChannel,
  tiltChannel,
  onServoResult,
}: {
  id: string;
  site: TrackerSite | null;
  servoLink: string | null;
  panChannel: number;
  tiltChannel: number;
  onServoResult: (message: string) => void;
}) {
  const { data } = useRead(endpoint(id, 'telemetry'), 1000);
  const pos = positionOf(data);
  const [fired, setFired] = useState<string | null>(null);

  const aim = pos && site ? trackerAim(site, { lat: pos.lat, lon: pos.lon, alt: pos.altMslM }) : null;

  // Drive the tracker's pan/tilt servos at 4 Hz while armed. Commands go over
  // the tracker vehicle's own link - the servos are attached to it.
  useEffect(() => {
    if (!servoLink || !aim || !pos) return;
    let stop = false;
    const tick = async () => {
      const pan = panServoUs(aim.azimuthDeg, { heading: site?.headingDeg ?? 0 });
      const tilt = tiltServoUs(aim.elevationDeg);
      try {
        await vehicleRequest(servoLink, 'actuators/servo', { auth, instance: panChannel, pwm: pan.us });
        await vehicleRequest(servoLink, 'actuators/servo', { auth, instance: tiltChannel, pwm: tilt.us });
        if (!stop) setFired(`pan ${pan.us} µs · tilt ${tilt.us} µs`);
      } catch (e) {
        if (!stop) {
          onServoResult(e instanceof Error ? e.message : String(e));
          setFired(null);
        }
      }
    };
    const timer = setInterval(tick, 250);
    void tick();
    return () => {
      stop = true;
      clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [servoLink, aim?.azimuthDeg === undefined, pos?.lat, panChannel, tiltChannel]);

  return (
    <div className="strip-card" style={{ padding: 12, display: 'grid', gap: 6 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
        <strong style={{ fontSize: 13 }}>{id}</strong>
        {aim && (
          <small style={{ color: '#9CA3AF' }}>
            {aim.slantRangeM >= 1000 ? `${(aim.slantRangeM / 1000).toFixed(2)} km` : `${aim.slantRangeM.toFixed(0)} m`}{' '}
            slant
          </small>
        )}
      </div>
      {aim ? (
        <div className="drone-specs-grid tabular" style={{ gap: 10 }}>
          <div>
            <div className="spec-label">PAN</div>
            <div className="spec-val">
              {aim.azimuthDeg.toFixed(1)}° {aim.cardinal}
            </div>
          </div>
          <div>
            <div className="spec-label">TILT</div>
            <div className="spec-val">{aim.elevationDeg.toFixed(1)}°</div>
          </div>
          <div>
            <div className="spec-label">GROUND</div>
            <div className="spec-val">{aim.groundDistanceM.toFixed(0)} m</div>
          </div>
        </div>
      ) : (
        <small style={{ color: '#9CA3AF' }}>Waiting for a position fix…</small>
      )}
      {servoLink && aim && <small role="status">{fired ?? 'Sending pan/tilt…'}</small>}
    </div>
  );
}

export default function AntennaTracker({ vehicles }: { vehicles: any[] }) {
  const keys = vehicles.map((v) => v?.identity?.vehicleKey).filter(Boolean);
  const [trackerKey, setTrackerKey] = useState('');
  const [site, editSite] = useState({ lat: '', lon: '', alt: '' });
  const [servo, setServo] = useState(false);
  const [panChannel, setPanChannel] = useState(9);
  const [tiltChannel, setTiltChannel] = useState(10);
  const [servoNote, setServoNote] = useState<string | null>(null);

  // Tracker position: a live vehicle or a manual site.
  const trackerTelemetry = useRead(trackerKey ? endpoint(trackerKey, 'telemetry') : null, 1000);
  const trackerLive = trackerKey ? positionOf(trackerTelemetry?.data) : null;
  const manualLat = Number(site.lat),
    manualLon = Number(site.lon),
    manualAlt = Number(site.alt || 0);
  const manualOk = validLatLon({ lat: manualLat, lon: manualLon });

  const site_: TrackerSite | null = trackerLive
    ? { lat: trackerLive.lat, lon: trackerLive.lon, alt: trackerLive.altMslM, headingDeg: trackerLive.headingDeg ?? 0 }
    : manualOk
      ? { lat: manualLat, lon: manualLon, alt: manualAlt, headingDeg: 0 }
      : null;

  const targets = keys.filter((k) => k !== trackerKey);
  // Servo output needs a tracker autopilot to drive the servos; a manual site
  // has no MAVLink link.
  const servoArmed = servo && Boolean(trackerKey);

  return (
    <div className="view-panel" style={{ display: 'grid', gap: 14 }}>
      <div>
        <h2 style={{ fontSize: 18, fontWeight: 600 }}>Antenna Tracker</h2>
        <p style={{ color: '#9CA3AF', fontSize: 12, marginTop: 2 }}>
          Aim a directional antenna at each flying vehicle: live pan/tilt from great-circle bearing and elevation,
          with optional ArduPilot servo output, like Mission Planner's Antenna window.
        </p>
      </div>

      <section className="glass-panel" style={{ padding: 14, display: 'grid', gap: 10 }}>
        <h3 style={{ fontSize: 14, fontWeight: 600 }}>Tracker position</h3>
        <label style={{ display: 'grid', gap: 4, fontSize: 12 }}>
          Use a connected vehicle as the tracker
          <select value={trackerKey} onChange={(e) => setTrackerKey(e.target.value)}>
            <option value="">— stationary site: enter coordinates —</option>
            {keys.map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
        </label>
        {!trackerKey && <SiteFields site={site} onSite={editSite} />}
        {trackerKey && trackerLive && (
          <small style={{ color: '#4ADE80' }}>
            Tracker live: {trackerLive.lat.toFixed(6)}, {trackerLive.lon.toFixed(6)}, {trackerLive.altMslM.toFixed(0)} m
            {trackerLive.headingDeg !== null ? `, facing ${cardinalPoint(trackerLive.headingDeg)}` : ''}
          </small>
        )}
        {trackerKey && !trackerLive && (
          <small style={{ color: '#F87171' }}>Tracker vehicle has no position fix yet.</small>
        )}
        {!site_ && !trackerKey && (
          <small style={{ color: '#9CA3AF' }}>Enter the tracker site latitude and longitude to compute aims.</small>
        )}
      </section>

      <section className="glass-panel" style={{ padding: 14, display: 'grid', gap: 10 }}>
        <h3 style={{ fontSize: 14, fontWeight: 600 }}>Live aims</h3>
        {targets.length === 0 && <small style={{ color: '#9CA3AF' }}>No other connected controllers.</small>}
        <div style={{ display: 'grid', gap: 10 }}>
          {targets.map((k) => (
            <TrackerTarget
              key={k}
              id={k}
              site={site_}
              servoLink={servoArmed ? trackerKey : null}
              panChannel={panChannel}
              tiltChannel={tiltChannel}
              onServoResult={setServoNote}
            />
          ))}
        </div>
      </section>

      <section className="glass-panel" style={{ padding: 14, display: 'grid', gap: 10 }}>
        <h3 style={{ fontSize: 14, fontWeight: 600 }}>Tracker servo output (ArduPilot)</h3>
        <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12 }}>
          <input type="checkbox" checked={servo} onChange={(e) => setServo(e.target.checked)} disabled={!trackerKey} />
          Drive pan/tilt servos with DO_SET_SERVO at 4 Hz
        </label>
        {servo && !trackerKey && (
          <small style={{ color: '#F87171' }}>Select a tracker vehicle first: the servos are driven over its link.</small>
        )}
        {servoArmed && (
          <>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {(
                [
                  [panChannel, setPanChannel, 'Pan channel'],
                  [tiltChannel, setTiltChannel, 'Tilt channel'],
                ] as const
              ).map(([value, set, label]) => (
                <label key={label} style={{ display: 'grid', gap: 4, fontSize: 12 }}>
                  {label}
                  <select value={value} onChange={(e) => set(Number(e.target.value))}>
                    {Array.from({ length: 16 }, (_, i) => i + 1).map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
            <small style={{ color: '#9CA3AF' }}>
              1000–2000 µs from ±180° pan and −90…+90° tilt. Confirm the servos are wired and the props are off
              before enabling.
            </small>
          </>
        )}
        {servoNote && <small role="status" style={{ color: '#F87171' }}>{servoNote}</small>}
      </section>
    </div>
  );
}
