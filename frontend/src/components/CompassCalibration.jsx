import React, { useState } from 'react';
import SetupFields from './SetupFields.jsx';
import { catalogFor, choicesFor } from '../planning/parameterChoices.js';

export function CompassControls({ setup, gps, receivers, gpsPage = false, disabled, start, save }) {
  const [fast, setFast] = useState(false);
  const quick = gpsPage || fast;
  const [positionError, setPositionError] = useState('');
  function useLaptop() {
    setPositionError('Locating this laptop…');
    setLat('');
    setLon('');
    if (!navigator.geolocation) return setPositionError('Location unavailable');
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setLat(String(coords.latitude));
        setLon(String(coords.longitude));
        setPositionError(
          'Laptop position · estimated accuracy ±' +
            Math.round(coords.accuracy) +
            ' m. Verify the vehicle is here.',
        );
      },
      () => setPositionError('Location unavailable. Enter the vehicle coordinates.'),
      { timeout: 10000, enableHighAccuracy: true },
    );
  }
  const [mask, setMask] = useState(0);
  const [heading, setHeading] = useState('');
  const [source, setSource] = useState('auto');
  const manual = source === 'manual' || (source === 'auto' && !(gps?.fixType >= 3));
  const [lat, setLat] = useState('');
  const [lon, setLon] = useState('');
  if (!setup) return null;
  const px4 = setup.vehicle.identity.firmwareFamily === 'px4';
  const type = quick ? 'fixed_yaw_compass' : 'compass';
  const supported = setup.calibrations.some((c) => c.type === type && c.supported);
  const params = setup.parameters;
  const devices = [1, 2, 3].map((n) => params['COMPASS_DEV_ID' + (n === 1 ? '' : n)]?.value);
  const latitude = manual ? Number(lat) : gps?.latDeg,
    longitude = manual ? Number(lon) : gps?.lonDeg;
  const location =
    (manual ? lat !== '' && lon !== '' : gps?.fixType >= 3) &&
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    Math.abs(latitude) <= 90 &&
    Math.abs(longitude) <= 180 &&
    (latitude !== 0 || longitude !== 0);
  const valid = heading !== '' && Number(heading) >= 0 && Number(heading) < 360 && location;
  const catalog = catalogFor(setup.vehicle.identity);
  return (
    <div className="setup-form">
      {gpsPage && (
        <>
          <h2 className="cal-title">Vehicle GPS status</h2>
          {receivers.some(Boolean) ? (
            receivers.map(
              (r, i) =>
                r && (
                  <div key={i} className="setup-form">
                    <div className="setup-line">
                      <strong>GPS {i + 1}</strong>
                      <span>
                        {[
                          'No receiver',
                          'No fix',
                          '2D fix',
                          '3D fix',
                          'Differential',
                          'RTK float',
                          'RTK fixed',
                          'Static',
                          'PPP',
                        ][r.fixType] ?? 'Unknown'}
                      </span>
                    </div>
                    <div className="setup-line">
                      <span>Satellites</span>
                      <span>{r.satellitesVisible ?? '—'}</span>
                    </div>
                    <div className="setup-line">
                      <span>HDOP / VDOP</span>
                      <span>
                        {r.hdop ?? '—'} / {r.vdop ?? '—'}
                      </span>
                    </div>
                    {r.fixType >= 3 && (
                      <div className="setup-line">
                        <span>Position</span>
                        <span>
                          {r.latDeg?.toFixed(6)}, {r.lonDeg?.toFixed(6)}
                        </span>
                      </div>
                    )}
                  </div>
                ),
            )
          ) : (
            <p className="cal-desc">No live GPS receiver data</p>
          )}
        </>
      )}
      {setup.calibrations.some((c) => c.type === 'fixed_yaw_compass' && c.supported) && (
        <button className="btn-ghost" aria-expanded={fast} onClick={() => setFast(!fast)}>
          {fast ? 'Back' : 'Fast compass calibration…'}
        </button>
      )}
      {(!gpsPage || fast) && (
        <>
          {supported ? (
            <>
              {quick && (
                <>
                  <h3>Fast compass calibration</h3>
                  <p className="cal-desc">
                    For vehicles that are difficult to rotate. Keep the vehicle level and still. Enter its known
                    heading relative to true north, measured independently of this compass. Facing true north is
                    0°.
                  </p>
                  <label className="setup-line">
                    True heading (°)
                    <input
                      className="site-select"
                      type="number"
                      min="0"
                      max="359.999"
                      step="any"
                      value={heading}
                      onChange={(e) => setHeading(e.target.value)}
                    />
                  </label>
                  <label className="setup-line">
                    Location
                    <select
                      className="site-select"
                      value={manual ? 'manual' : 'gps'}
                      onChange={(e) => setSource(e.target.value)}
                    >
                      <option disabled={!(gps?.fixType >= 3)} value="gps">
                        {gps?.fixType >= 3 ? 'Controller GPS' : 'Controller GPS · No 3D fix'}
                      </option>
                      <option value="manual">Enter known coordinates</option>
                    </select>
                  </label>
                  {manual ? (
                    <>
                      <button type="button" className="btn-ghost" onClick={useLaptop}>
                        Use laptop position
                      </button>
                      {positionError && <p role="status">{positionError}</p>}
                      {[
                        ['Latitude', lat, setLat],
                        ['Longitude', lon, setLon],
                      ].map(([label, value, set]) => (
                        <label key={label} className="setup-line">
                          {label} (°)
                          <input
                            type="number"
                            className="site-select"
                            step="any"
                            value={value}
                            onChange={(e) => set(e.target.value)}
                          />
                        </label>
                      ))}
                    </>
                  ) : (
                    location && (
                      <p>
                        {latitude.toFixed(6)}, {longitude.toFixed(6)}
                      </p>
                    )
                  )}
                  {!location && <p className="cal-desc">A 3D fix or valid known coordinates are required.</p>}
                </>
              )}
              {!px4 && (
                <label className="setup-line">
                  Compass
                  <select
                    className="site-select"
                    disabled={disabled}
                    value={mask}
                    onChange={(e) => setMask(Number(e.target.value))}
                  >
                    <option value={0}>All eligible compasses</option>
                    {devices.map((device, i) =>
                      device > 0 ? (
                        <option key={i} value={1 << i}>
                          Compass {i + 1} · Device {device}
                        </option>
                      ) : null,
                    )}
                  </select>
                </label>
              )}
              <button
                className="btn-primary"
                disabled={disabled || (quick && !valid)}
                onClick={() =>
                  start(type, {
                    ...(px4 ? {} : { compassMask: mask }),
                    ...(quick ? { headingDeg: Number(heading), latitude, longitude } : {}),
                  })
                }
              >
                {quick ? 'Start quick calibration' : 'Calibrate Compass'}
              </button>
            </>
          ) : (
            <p>{quick ? 'Fast compass calibration' : 'Compass calibration'} unavailable on this firmware.</p>
          )}
        </>
      )}
      {gpsPage && (
        <details>
          <summary>Receiver settings</summary>
          <SetupFields
            section="gps"
            parameters={params}
            choices={Object.fromEntries(
              Object.values(params)
                .filter((p) => p.name.startsWith('GPS'))
                .map((p) => [p.name, choicesFor(p, catalog)]),
            )}
            enabled={!disabled && setup.indexed}
            review={save}
          />
        </details>
      )}
    </div>
  );
}

export function CompassGraph({ session }) {
  const scores = Object.entries(session.compassReports ?? {}).filter(([, r]) => Number.isFinite(r.fitness));
  const max = Math.max(10, ...scores.map(([, r]) => r.fitness));
  return (
    <>
      {Object.entries(session.compassProgress ?? {}).map(([id, pct]) => (
        <label className="setup-line" key={id}>
          Compass {+id + 1}
          <progress style={{ width: '100%' }} max={100} value={pct} />
          {pct}%
        </label>
      ))}
      {scores.length > 0 && (
        <div className="setup-form">
          <strong>Calibration fitness · Lower is better</strong>
          {scores.map(([id, r]) => (
            <label className="setup-line" key={id}>
              Compass {+id + 1}
              <meter style={{ width: '100%' }} min={0} max={max} value={r.fitness} />
              {r.fitness.toFixed(2)}
            </label>
          ))}
          <small>Scale 0 – {max.toFixed(2)} · Relative comparison only</small>
        </div>
      )}
    </>
  );
}
