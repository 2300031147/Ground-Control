import type { Snapshot } from '../../contracts.ts';
import React, { useState } from 'react';
import { current } from '../../api/useFlightData.ts';
import { auth, vehicle, Fields as FieldEditor } from '../Tools.tsx';
import { apiFetch } from '../../api/gcsClient.ts';
import { computeGeoPointing } from '../../planning/geoPointing.ts';
import {
  buildControlDescriptors,
  capabilitiesFromDefinition,
  parseCameraDefinitionXml,
  parseCameraInfoSnapshot,
  validateZoomPercent,
  type CameraXmlDefinition,
} from '../../planning/cameraDefinition.ts';

export interface CameraPoiPanelProps {
  id: string | undefined;
  sessionKey: string | null;
  snap: Snapshot | null;
  online: boolean;
  busy: boolean;
  cameraTarget: number;
  onSelectCamera: (targetCompId: number) => void;
  manager: number;
  onSelectManager: (targetCompId: number) => void;
  aircraftPos: { latDeg: number; lonDeg: number; altMslM: number } | null | undefined;
  freshGotoPick: { latDeg: number; lonDeg: number; atMs: number } | null;
  action: (label: string, path: string, body?: object, valid?: boolean) => React.ReactNode;
  run: (fn: () => unknown) => Promise<void>;
  children?: React.ReactNode;
}

export default function CameraPoiPanel({
  id,
  sessionKey,
  snap,
  online,
  busy,
  cameraTarget,
  onSelectCamera,
  manager,
  onSelectManager,
  aircraftPos,
  freshGotoPick,
  action,
  run,
  children,
}: CameraPoiPanelProps) {
  const [camera, setCamera] = useState({ intervalS: 2, totalImages: 5 });
  const [lens, setLens] = useState<Record<string, number>>({ zoom: 50, focus: 50 });
  const [cameraXmlText, setCameraXmlText] = useState('');
  const [cameraXmlUrl, setCameraXmlUrl] = useState('');
  const [allowPrivateCamHost, setAllowPrivateCamHost] = useState(false);
  const [cameraXmlDef, setCameraXmlDef] = useState<CameraXmlDefinition | null>(null);
  const [cameraXmlErrors, setCameraXmlErrors] = useState<string[]>([]);
  const [cameraXmlValues, setCameraXmlValues] = useState<Record<string, string>>({});
  const [liveCamParams, setLiveCamParams] = useState<Array<{ paramId: string; paramValue: string; paramType: number }>>([]);
  const [showAllCameraControls, setShowAllCameraControls] = useState(false);
  const [streamId, setStreamId] = useState(0);
  const [angles, setAngles] = useState({ pitchDeg: 0, yawDeg: 0 });
  const [poi, setPoi] = useState({ latDeg: NaN, lonDeg: NaN, altM: NaN });

  const prevSessionKeyRef = React.useRef<string | null>(sessionKey);
  React.useEffect(() => {
    if (prevSessionKeyRef.current !== sessionKey) {
      prevSessionKeyRef.current = sessionKey;
      setCamera({ intervalS: 2, totalImages: 5 });
      setLens({ zoom: 50, focus: 50 });
      setCameraXmlText('');
      setCameraXmlUrl('');
      setAllowPrivateCamHost(false);
      setCameraXmlDef(null);
      setCameraXmlErrors([]);
      setCameraXmlValues({});
      setLiveCamParams([]);
      setShowAllCameraControls(false);
      setStreamId(0);
      setAngles({ pitchDeg: 0, yawDeg: 0 });
      setPoi({ latDeg: NaN, lonDeg: NaN, altM: NaN });
    }
  }, [sessionKey]);

  const pickByComp = (byComp: Record<string, any> | undefined, scalar: any) => {
    if (byComp && Object.keys(byComp).length > 0) {
      return current(byComp[String(cameraTarget)]) ?? (cameraTarget === 1 ? current(scalar) : null);
    }
    return cameraTarget === 1 ? current(scalar) : null;
  };
  const camInfoRaw = pickByComp(snap?.cameraInformationByComp, snap?.cameraInformation);
  const camSettingsRaw = pickByComp(snap?.cameraSettingsByComp, snap?.cameraSettings);
  const camCaptureRaw = pickByComp(snap?.cameraCaptureStatusByComp, snap?.cameraCaptureStatus);
  const componentStreams = Object.values(snap?.videoStreams ?? {})
    .map((m: any) => current(m))
    .filter((v: any) => v && (v.compId === undefined || v.compId === cameraTarget || cameraTarget === 1));
  const parsedCam = camInfoRaw ? parseCameraInfoSnapshot(camInfoRaw) : null;
  const camDef = parsedCam?.definition ?? null;
  const camCaps = camDef ? capabilitiesFromDefinition(camDef) : null;
  const descriptors = camDef ? buildControlDescriptors(camDef) : [];
  const hasKind = (kind: string) => descriptors.some((d) => d.kind === kind);
  const showAll = !camDef || showAllCameraControls;
  const canZoom = showAll || hasKind('set-zoom');
  const canFocus = showAll || hasKind('set-focus');
  const canPhoto = showAll || hasKind('start-image-capture');
  const canVideo = showAll || hasKind('start-video-capture');
  const zoomErrors = validateZoomPercent(lens.zoom ?? 0);
  const focusErrors = validateZoomPercent(lens.focus ?? 0);
  const loadXml = (text: string) => {
    setCameraXmlText(text);
    if (!text.trim()) {
      setCameraXmlDef(null);
      setCameraXmlErrors([]);
      setCameraXmlValues({});
      return;
    }
    const res = parseCameraDefinitionXml(text);
    setCameraXmlDef(res.definition);
    setCameraXmlErrors(res.errors);
    if (res.definition) {
      const init: Record<string, string> = {};
      for (const p of res.definition.parameters) {
        init[p.name] = p.defaultValue ?? p.options[0]?.value ?? '';
      }
      setCameraXmlValues(init);
    }
  };
  const poiResult = computeGeoPointing({
    aircraft: aircraftPos
      ? { latDeg: aircraftPos.latDeg, lonDeg: aircraftPos.lonDeg, altM: aircraftPos.altMslM }
      : { latDeg: NaN, lonDeg: NaN, altM: NaN },
    target: { latDeg: poi.latDeg, lonDeg: poi.lonDeg, altM: poi.altM },
    payloadKnown: !!current(snap?.gimbalDeviceInfo),
  });

  return (
    <details>
      <summary>Camera &amp; gimbal</summary>
      <label>
        Camera component
        <select value={cameraTarget} onChange={(e) => onSelectCamera(+e.target.value)}>
          <option value={1}>Autopilot · attached cameras</option>
          {[100, 101, 102, 103, 104, 105].map((v, i) => (
            <option key={v} value={v}>
              Camera {i + 1} · {v}
            </option>
          ))}
        </select>
      </label>
      <label>
        Gimbal manager
        <select value={manager} onChange={(e) => onSelectManager(+e.target.value)}>
          <option value={1}>Autopilot</option>
          {[154, 171, 172, 173, 174, 175].map((v) => (
            <option key={v} value={v}>
              Component {v}
            </option>
          ))}
        </select>
      </label>
      <p>
        Choose the assigned components. Unsupported targets may time out. Autopilot lens commands can affect all
        attached cameras.
      </p>
      <p>
        {camDef && camCaps ? (
          <>
            Camera: {camDef.vendorName} {camDef.modelName}
            {camDef.resolutionH > 0 && camDef.resolutionV > 0 ? ` · ${camDef.resolutionH}×${camDef.resolutionV}` : ''}
            {camDef.focalLengthMm > 0 ? ` · ${camDef.focalLengthMm} mm` : ''}
            {' · Capabilities: '}
            {camCaps.captureModes.length ? camCaps.captureModes.join(', ') : 'none advertised'}
            {camCaps.hasBasicZoom ? ', zoom' : ''}
            {camCaps.hasBasicFocus ? ', focus' : ''}
          </>
        ) : (
          <>
            Camera definition not reported yet (click “Read camera” to request CAMERA_INFORMATION).
            {parsedCam?.errors.length ? ` (${parsedCam.errors.join(' ')})` : ''}
          </>
        )}
      </p>
      {camDef && (
        <label>
          <span>
            <input
              type="checkbox"
              checked={showAllCameraControls}
              onChange={(e) => setShowAllCameraControls(e.target.checked)}
            />{' '}
            Show all camera controls (override advertised flags)
          </span>
        </label>
      )}
      {(['zoom', 'focus'] as const).map((setting) => {
        const enabled = setting === 'zoom' ? canZoom : canFocus;
        if (!enabled) return null;
        const errs = setting === 'zoom' ? zoomErrors : focusErrors;
        return (
          <div key={setting}>
            <label>
              {setting} · {lens[setting]}%{' '}
              <input
                type="range"
                min={0}
                max={100}
                value={lens[setting]}
                onChange={(e) => setLens({ ...lens, [setting]: +e.target.value })}
              />
            </label>
            {action('Set ' + setting, 'camera/lens', { setting, percent: lens[setting] }, errs.length === 0)}
            {errs.length > 0 && <small>{errs.join(' ')}</small>}
          </div>
        );
      })}
      {canFocus && action('Autofocus', 'camera/lens', { setting: 'autofocus', percent: 0 })}
      <div className="tool-row">
        {canPhoto && action('Photo', 'camera/capture', { totalImages: 1 })}
        {canVideo && (
          <label>
            Stream ID{' '}
            <select value={streamId} onChange={(e) => setStreamId(+e.target.value)}>
              <option value={0}>All / default (0)</option>
              {componentStreams.map((vs: any) => (
                <option key={`${vs.compId ?? cameraTarget}:${vs.streamId}`} value={vs.streamId}>
                  {vs.name || `Stream ${vs.streamId}`} ({vs.compId ?? cameraTarget}:{vs.streamId})
                </option>
              ))}
            </select>
          </label>
        )}
        {canVideo && action('Record', 'camera/video/start', { streamId })}
        {canVideo && action('Stop', 'camera/video/stop', { streamId })}
      </div>
      {canPhoto && (
        <>
          <FieldEditor values={camera} change={setCamera} />
          {action(
            'Image sequence',
            'camera/capture',
            camera,
            Number.isInteger(camera.totalImages) &&
              camera.totalImages > 0 &&
              camera.totalImages <= 1000 &&
              camera.intervalS > 0,
          )}
          {action('Stop photos', 'camera/stop')}
        </>
      )}
      <details>
        <summary>Camera definition XML &amp; live PARAM_EXT settings</summary>
        <p>
          Fetch a MAVLink camera definition XML URL or load a local file, then inspect or apply live
          camera parameters via MAVLink <code>PARAM_EXT</code> on component {cameraTarget}.
        </p>
        <div className="tool-row">
          <input
            type="url"
            placeholder="https://camera.local/definition.xml"
            aria-label="Camera definition XML URL"
            value={cameraXmlUrl}
            onChange={(e) => setCameraXmlUrl(e.target.value)}
          />
          <label>
            <input
              type="checkbox"
              checked={allowPrivateCamHost}
              onChange={(e) => setAllowPrivateCamHost(e.target.checked)}
            />{' '}
            Allow LAN host
          </label>
          <button
            disabled={busy || !cameraXmlUrl.trim()}
            onClick={() =>
              run(async () => {
                const res = await apiFetch<{ xml: string }>('/api/video/camera-definition/fetch', {
                  method: 'POST',
                  body: JSON.stringify({ uri: cameraXmlUrl.trim(), allowPrivateHosts: allowPrivateCamHost }),
                });
                loadXml(res.xml);
                return 'Loaded camera definition XML from URL.';
              })
            }
          >
            Fetch XML
          </button>
          <button
            disabled={busy || !online || !id}
            onClick={() =>
              run(async () => {
                const res = await apiFetch<{
                  complete: boolean;
                  totalExpected: number;
                  receivedCount: number;
                  params: Array<{ paramId: string; paramValue: string; paramType: number }>;
                }>('/api/camera/params/list', {
                  method: 'POST',
                  body: JSON.stringify({ vehicleKey: id, targetCompId: cameraTarget }),
                });
                setLiveCamParams(res.params);
                setCameraXmlValues((old) => {
                  const next = { ...old };
                  for (const p of res.params) next[p.paramId] = p.paramValue;
                  return next;
                });
                return `Read ${res.receivedCount}/${res.totalExpected} camera params${res.complete ? '' : ' (partial)'}.`;
              })
            }
          >
            Read live camera params
          </button>
        </div>
        <label>
          Camera XML file
          <input
            type="file"
            accept=".xml,text/xml,application/xml"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              void file.text().then(loadXml);
            }}
          />
        </label>
        <label>
          Or paste XML
          <textarea
            aria-label="Camera definition XML"
            rows={3}
            placeholder="<mavlinkcamera>...</mavlinkcamera>"
            value={cameraXmlText}
            onChange={(e) => loadXml(e.target.value)}
          />
        </label>
        {cameraXmlErrors.map((err) => (
          <p key={err} className="warning">
            {err}
          </p>
        ))}
        {cameraXmlDef && (
          <>
            <p>
              Loaded XML: {[cameraXmlDef.vendor, cameraXmlDef.model, cameraXmlDef.version].filter(Boolean).join(' ') || 'camera definition'} ·{' '}
              {cameraXmlDef.parameters.length} parameter(s)
            </p>
            <div className="tool-grid">
              {cameraXmlDef.parameters.map((p) => (
                <label key={p.name}>
                  {p.description} ({p.name})
                  {p.options.length > 0 ? (
                    <select
                      value={cameraXmlValues[p.name] ?? ''}
                      onChange={(e) =>
                        setCameraXmlValues((old) => ({ ...old, [p.name]: e.target.value }))
                      }
                    >
                      {p.options.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.name}
                        </option>
                      ))}
                    </select>
                  ) : p.type === 'uint8' || p.type === 'uint16' || p.type === 'uint32' || p.type === 'int8' || p.type === 'int16' || p.type === 'int32' || p.type === 'float' ? (
                    <input
                      type="number"
                      min={p.min ?? undefined}
                      max={p.max ?? undefined}
                      step={p.step ?? (p.type === 'float' ? 'any' : 1)}
                      value={cameraXmlValues[p.name] ?? ''}
                      onChange={(e) =>
                        setCameraXmlValues((old) => ({ ...old, [p.name]: e.target.value }))
                      }
                    />
                  ) : (
                    <input
                      type="text"
                      value={cameraXmlValues[p.name] ?? ''}
                      onChange={(e) =>
                        setCameraXmlValues((old) => ({ ...old, [p.name]: e.target.value }))
                      }
                    />
                  )}
                  <button
                    type="button"
                    disabled={busy || !online || !id}
                    onClick={() =>
                      run(async () => {
                        const res = await apiFetch<{ paramId: string; paramValue: string; paramType: number }>(
                          '/api/camera/params/read',
                          {
                            method: 'POST',
                            body: JSON.stringify({
                              vehicleKey: id,
                              targetCompId: cameraTarget,
                              paramId: p.name,
                            }),
                          },
                        );
                        setLiveCamParams((prev) => {
                          const exists = prev.some((lp) => lp.paramId === res.paramId);
                          return exists
                            ? prev.map((lp) => (lp.paramId === res.paramId ? res : lp))
                            : [...prev, res];
                        });
                        setCameraXmlValues((old) => ({ ...old, [res.paramId]: res.paramValue }));
                        return `Read ${res.paramId}=${res.paramValue}.`;
                      })
                    }
                  >
                    Read
                  </button>
                  <button
                    type="button"
                    disabled={busy || !online || !id}
                    onClick={() =>
                      run(async () => {
                        const val = cameraXmlValues[p.name] ?? '';
                        if (!confirm(`Write camera param ${p.name}=${val} to component ${cameraTarget} on ${id}?`))
                          return;
                        const match = liveCamParams.find((lp) => lp.paramId === p.name);
                        const xmlTypeToMav: Record<string, number> = {
                          uint8: 1, int8: 2, uint16: 3, int16: 4, uint32: 5, int32: 6,
                          uint64: 7, int64: 8, float: 9, double: 10, string: 11,
                        };
                        const paramType = match?.paramType ?? xmlTypeToMav[String(p.type).toLowerCase()];
                        const res = await apiFetch<{ accepted: boolean; status: string; readbackValue?: string }>(
                          '/api/camera/params/set',
                          {
                            method: 'POST',
                            body: JSON.stringify({
                              vehicleKey: id,
                              targetCompId: cameraTarget,
                              paramId: p.name,
                              paramValue: val,
                              ...(paramType !== undefined ? { paramType } : {}),
                              verifyReadback: true,
                              auth,
                            }),
                          },
                        );
                        if (!res.accepted) {
                          throw Error(`Camera rejected ${p.name}: ${res.status}`);
                        }
                        return `Camera accepted ${p.name}=${res.readbackValue ?? val}.`;
                      })
                    }
                  >
                    Apply
                  </button>
                </label>
              ))}
            </div>
          </>
        )}
        {liveCamParams.length > 0 && (
          <small>
            Live PARAM_EXT values loaded: {liveCamParams.length} (component {cameraTarget}).
          </small>
        )}
      </details>
      <div className="tool-row">
        {['camera', 'gimbal', 'storage', 'video'].map((info) => (
          <button
            key={info}
            disabled={busy || !online}
            onClick={() =>
              run(() =>
                vehicle(id, 'camera/request', {
                  info,
                  targetCompId: info === 'gimbal' ? manager : cameraTarget,
                }),
              )
            }
          >
            Read {info}
          </button>
        ))}
      </div>
      <pre>
        {JSON.stringify(
          {
            targetCompId: cameraTarget,
            camera: camInfoRaw,
            settings: camSettingsRaw,
            capture: camCaptureRaw,
            streams: componentStreams,
            gimbal: current(snap?.gimbalDeviceInfo),
          },
          null,
          2,
        )}
      </pre>
      <FieldEditor values={angles} change={setAngles} />
      {action(
        'Aim gimbal',
        'gimbal/pitch-yaw',
        angles,
        Math.abs(angles.pitchDeg) <= 90 && Math.abs(angles.yawDeg) <= 180,
      )}
      <details>
        <summary>Geographic pointing, orbit, Follow Me</summary>
        <div className="tool-row">
          <button
            disabled={!freshGotoPick}
            onClick={() => {
              if (!freshGotoPick) return;
              setPoi((prev) => ({ ...prev, latDeg: freshGotoPick.latDeg, lonDeg: freshGotoPick.lonDeg }));
            }}
          >
            Use map pick for POI
          </button>
          <button
            disabled={!Number.isFinite(poi.latDeg) && !Number.isFinite(poi.lonDeg) && !Number.isFinite(poi.altM)}
            onClick={() => setPoi({ latDeg: NaN, lonDeg: NaN, altM: NaN })}
          >
            Clear POI
          </button>
        </div>
        {!freshGotoPick && (
          <small>Click the map (without dragging) to pick coordinates for POI or orbit centre.</small>
        )}
        <FieldEditor values={poi} change={setPoi} />
        {poiResult.supported ? (
          <p>
            Point of interest: {poiResult.distanceM?.toFixed(0)} m away, bearing{' '}
            {poiResult.bearingDeg?.toFixed(1) ?? '—'}°. Computed pitch {poiResult.pitchDeg?.toFixed(1)}°, yaw{' '}
            {poiResult.yawDeg?.toFixed(1) ?? '—'}° (gimbal manager {manager}).
          </p>
        ) : (
          <p>{poiResult.reasons.join(' ')}</p>
        )}
        {action(
          'Aim at point',
          'gimbal/pitch-yaw',
          { pitchDeg: poiResult.pitchDeg ?? NaN, yawDeg: poiResult.yawDeg ?? NaN },
          poiResult.supported && poiResult.pitchDeg !== null && poiResult.yawDeg !== null,
        )}
        {children}
      </details>
    </details>
  );
}
