import type { FlightMap } from '../planning/quickCompass.ts';
import type { Fields } from '../contracts.ts';
import MapCanvas from './MapCanvas.tsx';
import {
  mapCentre,
  calibrationMap,
  northCalibration,
  validPosition,
  compassFix,
  installedCompasses,
} from '../planning/quickCompass.ts';
import React, { useState } from 'react';
import SetupFields from './SetupFields.tsx';
import { catalogFor, choicesFor } from '../planning/parameterChoices.ts';

interface CompassControlsProps {
  setup: Fields;
  blocked: string;
  receivers: any;
  flightMap: FlightMap;
  fastOnly?: any;
  gpsPage?: any;
  disabled: boolean;
  start: any;
  save?: any;
}

export function CompassControls({
  setup,
  blocked,
  receivers,
  flightMap,
  fastOnly = false,
  gpsPage = false,
  disabled,
  start,
  save,
}: CompassControlsProps) {
  const [view, setView] = useState<FlightMap | null>(null);
  const [fast, setFast] = useState(false);
  const [adjust, setAdjust] = useState(false);
  const [useMap, setUseMap] = useState(false);
  const [mask, setMask] = useState(0);
  const [point, setPoint] = useState<[string, string]>(['', '']);
  const dialog = React.useRef<HTMLDialogElement | null>(null);
  const gps = compassFix(receivers);
  const centre = view && mapCentre(calibrationMap(view));
  const quickAvailable = setup?.calibrations.some((c: any) => c.type === 'fixed_yaw_compass' && c.supported);
  const shortcut = gpsPage || fastOnly;
  const position = gps
    ? { latitude: gps.latDeg, longitude: gps.lonDeg }
    : useMap
      ? centre
      : validPosition(...point)
        ? { latitude: Number(point[0]), longitude: Number(point[1]) }
        : null;
  const options = northCalibration(position);
  function open() {
    setFast(shortcut);
    setUseMap(false);
    setAdjust(false);
    setPoint(['', '']);
    setView(calibrationMap(flightMap));
    setMask(0);
    dialog.current?.showModal();
  }
  function zoomTo(zoom: number) {
    if (!view || !centre) return;
    setView({ ...view, zoom, lat: centre.latitude, lon: centre.longitude, panOffset: { x: 0, y: 0 } });
  }
  if (!setup) return null;
  const px4 = setup.vehicle.identity.firmwareFamily === 'px4';
  const type = fast ? 'fixed_yaw_compass' : 'compass';
  const supported = setup.calibrations.some((c: any) => c.type === type && c.supported);
  const params = setup.parameters;
  const devices = installedCompasses(params);
  const catalog = catalogFor(setup.vehicle.identity);
  return (
    <div className="setup-form">
      {gpsPage && (
        <>
          <h2 className="cal-title">Vehicle GPS status</h2>
          {receivers.some(Boolean) ? (
            receivers.map(
              (r: any, i: number) =>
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
      {(!shortcut || quickAvailable) && (
        <button className={shortcut ? 'btn-ghost' : 'btn-primary'} onClick={open}>
          {shortcut ? 'Fast calibration…' : 'Calibrate Compass…'}
        </button>
      )}
      <dialog className="compass-dialog" ref={dialog} aria-label="Calibrate Compass" onClose={() => setView(null)}>
        {view && (
          <>
            <h2>Calibrate Compass</h2>
            <div className="compass-content">
              {!px4 &&
                devices.map((d) => (
                  <label className="compass-choice" key={d.id}>
                    <input
                      type="checkbox"
                      checked={d.enabled && (!mask || !!(mask & d.mask))}
                      disabled={!d.enabled || devices.filter((x) => x.enabled).length === 1}
                      onChange={() => {
                        const all = devices.reduce((bits, x) => (x.enabled ? bits | x.mask : bits), 0);
                        const next = (mask || all) ^ d.mask;
                        if (next) setMask(next === all ? 0 : next);
                      }}
                    />
                    Compass {d.number} {d.primary ? '· Primary' : ''} · {d.location} {!d.enabled && '· Disabled'}
                  </label>
                ))}
              {quickAvailable && (
                <label className="compass-choice">
                  <input type="checkbox" checked={fast} onChange={(e) => setFast(e.target.checked)} />
                  Fast Calibration
                </label>
              )}
              {fast ? (
                <>
                  <p>
                    Point the Cube’s arrow toward <strong>true north</strong>. Keep it level and still.
                  </p>
                  {gps ? (
                    <p>
                      Vehicle GPS · {gps.latDeg.toFixed(6)}, {gps.lonDeg.toFixed(6)}
                    </p>
                  ) : (
                    <>
                      <p>No GPS fix. Choose the vehicle’s location.</p>
                      <label className="compass-choice">
                        <input type="checkbox" checked={useMap} onChange={(e) => setUseMap(e.target.checked)} />
                        Use current map position
                      </label>
                      {useMap ? (
                        <>
                          <div className="compass-coordinates">
                            <span>
                              {centre?.latitude.toFixed(6)}°, {centre?.longitude.toFixed(6)}°
                            </span>
                            <button className="btn-ghost" onClick={() => setAdjust(!adjust)}>
                              {adjust ? 'Hide map' : 'Adjust map'}
                            </button>
                          </div>
                          {adjust && (
                            <div
                              style={{ position: 'relative', height: 170, overflow: 'hidden', borderRadius: 8 }}
                            >
                              <MapCanvas
                                centerLat={view.lat}
                                centerLon={view.lon}
                                zoom={view.zoom}
                                mapStyle={view.mapStyle}
                                pack={view.pack}
                                panOffset={view.panOffset}
                                onPanChange={(panOffset) => setView({ ...view, panOffset, defaultSite: false })}
                                onZoomChange={zoomTo}
                              />
                              <span
                                aria-hidden="true"
                                style={{
                                  position: 'absolute',
                                  top: '50%',
                                  left: '50%',
                                  transform: 'translate(-50%,-50%)',
                                  fontSize: 32,
                                  color: 'white',
                                  textShadow: '0 0 4px black',
                                  pointerEvents: 'none',
                                }}
                              >
                                ⊕
                              </span>
                            </div>
                          )}
                          {!options && (
                            <p role="alert">Position unset. Adjust the map to the vehicle’s location.</p>
                          )}
                        </>
                      ) : (
                        <div className="compass-coordinates">
                          {['Latitude', 'Longitude'].map((label, i) => (
                            <label key={label}>
                              {label}
                              <input
                                type="number"
                                step="any"
                                placeholder="0.00"
                                value={point[i]}
                                onChange={(e) =>
                                  setPoint(i === 0 ? [e.target.value, point[1]] : [point[0], e.target.value])
                                }
                              />
                            </label>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </>
              ) : (
                <p>Rotate the vehicle as prompted. Keep it away from metal and magnetic interference.</p>
              )}
              {blocked && <p role="status">{blocked}</p>}
            </div>
            <footer>
              <button className="btn-ghost" onClick={() => dialog.current?.close()}>
                Cancel
              </button>
              <button
                className="btn-primary"
                disabled={
                  disabled ||
                  !supported ||
                  (fast && !options) ||
                  (!px4 && devices.length > 0 && !devices.some((d) => d.enabled && (!mask || mask & d.mask)))
                }
                onClick={() => {
                  dialog.current?.close();
                  start(type, { ...(px4 ? {} : { compassMask: mask }), ...(fast ? options : {}) });
                }}
              >
                Start calibration
              </button>
            </footer>
          </>
        )}
      </dialog>
      {gpsPage && (
        <details>
          <summary>Receiver settings</summary>
          <SetupFields
            section="gps"
            parameters={params}
            choices={Object.fromEntries(
              Object.values<Fields>(params)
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

export function CompassGraph({ session }: { session: any }) {
  const scores = Object.entries<Fields>(session.compassReports ?? {}).filter(([, r]) =>
    Number.isFinite(r.fitness),
  );
  const max = Math.max(10, ...scores.map(([, r]) => r.fitness));
  return (
    <>
      {Object.entries<number>(session.compassProgress ?? {}).map(([id, pct]) => (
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
