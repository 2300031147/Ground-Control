import {survey,offsetPolygon,patternCommands,performance as estimate,transitProfile} from '../planning/advanced.js';
import { PatternTools } from './PatternTools.jsx';
import { Terrain } from './Terrain.jsx';
import { terrainProfile, patternRoute } from '../planning/terrain.js';
import React, { useState } from 'react';
import MapCanvas from './MapCanvas.jsx';
import { Fields, Section, download, station, useTask, fmt } from './Tools.jsx';
import { gcsApi } from '../api/gcsClient.js';

const commands = {
  16: 'Waypoint',31:'Loiter to altitude',189:'Land sequence start',
  17: 'Loiter',
  19: 'Timed loiter',
  20: 'Return',
  21: 'Land',
  22: 'Takeoff',
  201: 'ROI',
  206: 'Camera trigger distance',
  5001: 'Inclusion boundary',
  5002: 'Exclusion boundary',
  5003: 'Inclusion circle',
  5004: 'Exclusion circle',
  5100: 'Rally',
};
const types = ['mission', 'fence', 'rally'];
const empty = () => Object.fromEntries(types.map((type) => [type, { type, items: [] }]));
const radians = (d) => (d * Math.PI) / 180;
function distance(a, b) {
  const s =
    Math.sin(radians(a.latDeg - b.latDeg) / 2) ** 2 +
    Math.cos(radians(a.latDeg)) * Math.cos(radians(b.latDeg)) * Math.sin(radians(a.lonDeg - b.lonDeg) / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(Math.min(1, s)));
}
export default function Planner({
  controllerHome,
  site,
  location,
  controller,
  preferences,
  pack,
  draft,
  setDraft,
  terrain,
  setTerrain,
}) {
  const { run, busy, feedback } = useTask();
  const [type, switchType] = useState('mission'),
    [index, pick] = useState(0);
  const [zoom, scale] = useState(16),
    [pan, move] = useState({ x: 0, y: 0 });
  const [home] = useState(() => location || { latDeg: site.lat, lonDeg: site.lon });
  const [center, focus] = useState(() => draft.mission.items[0] || home);
  const [options, configure] = useState({
    altitudeM: preferences.plan?.altitudeM ?? 50,
    speedMps: terrain.speed ?? preferences.plan?.speedMps ?? 5,
    averageCurrentA: 0,
    spacingM: 20,
    headingDeg: 0,
    widthM: 60,
    bottomM: 5,
  });
  const [shape, choose] = useState('survey'),
    [preview, show] = useState(null);
  const items = draft[type].items,
    point = items[index],
    id = controller?.identity.vehicleKey;
  const [advanced,adjust]=useState({turnaroundM:0,triggerM:0,structureOffsetM:10,radiusM:20,glideDeg:10,windMS:0,windFromDeg:0,bankDeg:30});
  const [placing,place]=useState(false);
  const performance=estimate(items,options.speedMps,advanced);
  const profile = React.useMemo(() => {
    try {
      return terrainProfile(draft.mission.items, terrain.tiles, terrain.config, options.speedMps);
    } catch (e) {
      return { error: e.message };
    }
  }, [draft.mission.items, terrain, options.speedMps]);
  const blocked = type === 'mission' && terrain.enabled && !profile.pass;
  const [undo, saveUndo] = useState(null);
  const replaceRoute = (next) => {
    saveUndo(items);
    pick(0);
    update(next);
    setTerrain((old) => ({ ...old, enabled: true }));
  };
  const length = items.reduce((d, p, i) => (i ? d + distance(items[i - 1], p) : 0), 0);
  const seconds = options.speedMps > 0 ? length / options.speedMps : null;
  const update = (next) => {
    show(null);
    const polygon = type === 'fence' && next.every((p) => p.command === 5001 || p.command === 5002);
    setDraft({
      ...draft,
      [type]: { type, items: next.map((p, i) => ({ ...p, seq: i, ...(polygon ? { param1: next.length } : {}) })) },
    });
  };
  const edit = (i, values) => {
    if(placing&&values){
      place(false);setTerrain(old=>({...old,origin:[values.latDeg,values.lonDeg,0],config:{...old.config,homeM:NaN}}));return;
    }
    if (i < 0) {
      if (!values || Math.abs(values.latDeg) > 85) return;
      pick(items.length);
      update([
        ...items,
        {
          ...values,
          frame: type === 'fence' ? 0 : 3,
          command: type === 'fence' ? 5001 : type === 'rally' ? 5100 : 16,
          current: false,
          autocontinue: true,
          param1: 0,
          param2: 0,
          param3: 0,
          param4: type === 'mission' ? null : 0,
          altM: type === 'fence' ? 0 : options.altitudeM,
        },
      ]);
    } else {
      pick(i);
      if (values) update(items.map((p, j) => (i === j ? { ...p, ...values } : p)));
    }
  };
  const homeCoords = terrain.origin ??
    draft.settings?.plannedHomePosition ?? [home.latDeg, home.lonDeg, home.altMslM ?? 0];
  const bundle = () => ({
    ...draft,
    settings: {
      version: 2,

      firmwareType: controller?.identity.autopilotCode ?? 3,
      vehicleType: controller?.identity.mavType ?? 2,
      ...draft.settings,
      plannedHomePosition: [
        homeCoords[0],
        homeCoords[1],
        Number.isFinite(terrain.config.homeM) ? terrain.config.homeM : homeCoords[2],
      ],
    },
  });
  const validate = async () => {
    if (!items.length) throw Error('Add points first');
    if (
      items.some(
        (p) =>
          !Number.isFinite(p.latDeg) ||
          !Number.isFinite(p.lonDeg) ||
          !Number.isFinite(p.altM) ||
          Math.abs(p.latDeg) > 85 ||
          Math.abs(p.lonDeg) > 180,
      )
    )
      throw Error('Check coordinates and altitudes');
    if (blocked) throw Error(profile.error || 'Draft fails the sampled clearance or vertical-rate limits.');
    await station('plans/export', { format: 'plan', data: bundle() });
    return 'File structure and coordinates valid. Terrain, airspace, home and vehicle limits require separate review.';
  };
  const receive = (data) => {
    const next = data.mission ? data : { ...draft, [data.type]: data };
    const t = data.type ?? 'mission';
    if (
      types.some((k) =>
        next[k].items.some(
          (p) =>
            !Number.isFinite(p.latDeg) ||
            Math.abs(p.latDeg) > 85 ||
            !Number.isFinite(p.lonDeg) ||
            Math.abs(p.lonDeg) > 180,
        ),
      )
    )
      throw Error('Outside map projection');
    if (
      (data.mission ? types.some((k) => draft[k].items.length) : draft[t].items.length) &&
      !confirm('Replace draft points with imported data?')
    )
      return;
    if (t === 'mission') {
      saveUndo(null);
      setTerrain((old) => ({
        ...old,
        origin: null,
        config: { ...old.config, homeM: data.settings?.plannedHomePosition?.[2] ?? NaN },
      }));
    }
    setDraft(next);
    switchType(t);
    show(null);
    pick(0);
    if (next[t].items.length) focus(next[t].items[0]);
    move({ x: 0, y: 0 });
  };
  const pattern = () =>
    run(async () => {
      const points = items.map((p) => [p.latDeg, p.lonDeg]),
        { spacingM, headingDeg, altitudeM, widthM } = options;
      const spec = {
        survey: { polygon: points, spacingM, headingDeg, altitudeM },
        corridor: { centerline: points, widthM, spacingM, altitudeM },
        structure: { perimeter: points, bottomM: options.bottomM, topM: altitudeM, layerSpacingM: spacingM },
        landing: { touchdown: points.at(-1), headingDeg, approachDistanceM: widthM, approachHeightM: altitudeM },
      };
      if(shape==='structure')spec.structure.perimeter=offsetPolygon(points,advanced.structureOffsetM);
      show(shape==='survey'?survey(spec.survey,advanced.turnaroundM):await station('plans/pattern', { kind: shape, ...spec[shape] }));
    });
  const upload = () =>
    run(async () => {
      await validate();
      if (
        type === 'mission' &&
        terrain.enabled &&
        controllerHome &&
        (!Number.isFinite(controllerHome.altM) ||
          profile.min + controllerHome.altM - terrain.config.homeM < terrain.config.clearanceM - 1e-6)
      )
        throw Error(
          'Controller home elevation does not support the requested clearance. Reconcile the elevations and recheck.',
        );
      if(items.some(p=>[189,31].includes(p.command)))throw Error('Landing sequences are export-only pending aircraft-specific validation.');
      if (items.some((p) => !commands[p.command] || ![0, 3, 5, 6].includes(p.frame)))
        throw Error('Unsupported command or terrain frame. Review in a compatible planner.');
      if (
        !confirm(
          'Replace ' +
            type +
            ' on ' +
            id +
            ' with ' +
            items.length +
            ' items? Verify coordinates, frames, home and limits. This does not start flight.' +
            (type === 'mission'
              ? terrain.enabled
                ? ' Planned home ' +
                  terrain.config.homeM +
                  ' m AMSL. Minimum sampled clearance ' +
                  fmt(profile.min) +
                  ' m. Confirm actual home and speed.'
                : ' Terrain checks are off.'
              : ''),
        )
      )
        return;
      const v = (await gcsApi.vehicles()).vehicles.find((v) => v.identity.vehicleKey === id);
      if (
        !v?.identity.trusted ||
        v.connectionStatus !== 'connected' ||
        v.armed !== false ||
        !(v.heartbeatAgeMs < 3000)
      )
        throw Error('Fresh trusted disarmed controller required');
      await gcsApi.uploadMission(id, draft[type]);
      return 'Controller acknowledged transfer. Download to inspect.';
    });
  const fileChange = (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (file)
      run(async () => {
        const format = file.name.toLowerCase().endsWith('.plan')
          ? 'plan'
          : file.name.endsWith('.json')
            ? 'json'
            : 'wpl';
        const { data } = await station('plans/import', { format, text: await file.text(), type });
        receive(data);
      });
  };
  const altitudes = items.map((p) => p.altM),
    low = Math.min(...altitudes),
    high = Math.max(...altitudes);
  return (
    <div className="main-workspace tools">
      <aside className="cal-workspace" style={{ flex: '0 0 min(410px,48vw)', padding: 15 }}>
        <h2>Mission planner</h2>
        <div className="tool-row">
          {types.map((t) => (
            <button
              key={t}
              aria-pressed={type === t}
              onClick={() => {
                place(false);switchType(t);
                pick(0);
                show(null);
              }}
            >
              {t} · {draft[t].items.length}
            </button>
          ))}
        </div>
        <p>
          Click to add a point. Drag a marker to move it. Coordinates are degrees. New mission altitudes are
          relative to home. The initial map center is a planning reference.
        </p>
        {type==='mission'&&<details><summary>Home, transit and performance</summary>
        <button aria-pressed={placing} onClick={()=>place(!placing)}>{placing?'Cancel home placement':'Place planned home on map'}</button>
        <p>{homeCoords.slice(0,2).join(', ')} · Set altitude again after moving home.</p>
        <button onClick={()=>run(()=>{const [a,b]=transitProfile(items,homeCoords,terrain.tiles,terrain.config,options.speedMps);return 'Outbound / return at transit height. Minimum sampled clearance '+fmt(a.min)+' / '+fmt(b.min)+' m. Vertical-rate violations '+a.excess+' / '+b.excess})}>Check outbound and return legs</button>
        <Fields values={advanced} change={v=>{adjust(v);show(null)}}/>
        <p>Fixed-wing estimate using planned speed as airspeed. {performance?.blocked?'Wind exceeds track capability':performance?'Straight legs '+fmt(performance.seconds/60)+' min · banked turn radius '+fmt(performance.radius)+' m'+(performance.minLeg<2*performance.radius?' · Short leg below turn diameter':''):''}</p>
        </details>}
        <Section title="Transfer">
          <input type="file" accept=".plan,.json,.txt,.waypoints,.wpl" onChange={fileChange} />
          <div className="tool-row">
            {['plan', 'wpl', 'json'].map((format) => (
              <button
                key={format}
                onClick={() =>
                  run(async () => {
                    const r = await station('plans/export', {
                      format,
                      data: format === 'plan' ? bundle() : draft[type],
                    });
                    download(type + '.' + format, r.text);
                  })
                }
              >
                Save .{format}
              </button>
            ))}
            <button
              disabled={!id || busy}
              onClick={() => run(async () => receive((await gcsApi.downloadMission(id, type)).plan))}
            >
              Download {type}
            </button>
            <button onClick={() => run(validate)}>Validate</button>
            <button
              disabled={
                busy ||
                blocked ||
                !!preview ||
                !controller?.identity.trusted ||
                controller.armed !== false ||
                !items.length
              }
              onClick={upload}
            >
              Upload {type}
            </button>
          </div>
          {feedback}
        </Section>
        {type === 'mission' && (
          <>
            {blocked && (
              <p className="warning">
                Upload blocked · {profile.error || 'Terrain clearance or vertical rates outside limits'}
              </p>
            )}
            <details open={terrain.enabled}>
              <summary>Elevation &amp; terrain following</summary>
              <Terrain
                homeCoords={homeCoords}
                controllerHome={controllerHome}
                state={terrain}
                change={setTerrain}
                profile={profile}
                items={items}
                apply={replaceRoute}
                speed={options.speedMps}
              />
            </details>
            {undo && (
              <button
                onClick={() => {
                  if (confirm('Restore the route from before generation and discard subsequent edits?')) {
                    update(undo);
                    pick(0);
                    saveUndo(null);
                  }
                }}
              >
                Undo route generation
              </button>
            )}
          </>
        )}
        {type==='mission'&&items.length>1&&<details><summary>Split and merge route files</summary>
        <button disabled={index===0} onClick={()=>run(async()=>{for(const [label,part] of [['before',items.slice(0,index)],['after',items.slice(index)]]){
          const r=await station('plans/export',{format:'json',data:{type,items:part.map((p,seq)=>({...p,seq}))}});download(label+'.json',r.text);
        }})}>Export two parts before selected point</button>
        <label>Append mission JSON<input type="file" accept=".json" onChange={e=>{const file=e.target.files[0];if(file)run(async()=>{const {data}=await station('plans/import',{format:'json',text:await file.text(),type});if(data.type!=='mission')throw Error('Choose a mission layer');if(confirm('Append '+data.items.length+' points and connect the two routes?'))replaceRoute([...items,...data.items])})}}/></label>
        </details>}
        <Section title={point ? 'Point ' + (index + 1) : 'No points yet'}>
          <div className="tool-row">
            {items.map((p, i) => (
              <button
                aria-pressed={i === index}
                key={i}
                onClick={() => {
                  pick(i);
                  focus(p);
                  move({ x: 0, y: 0 });
                }}
              >
                {i + 1}
              </button>
            ))}
          </div>
          {point && (
            <>
              <select
                aria-label="Command"
                value={point.command}
                onChange={(e) => edit(index, { command: Number(e.target.value) })}
              >
                {Object.entries(commands)
                  .filter(([c]) =>
                    type === 'mission' ? +c < 5000 : type === 'rally' ? +c === 5100 : +c >= 5001 && +c <= 5004,
                  )
                  .map(([c, title]) => (
                    <option value={c} key={c}>
                      {c} · {title}
                    </option>
                  ))}
                {!commands[point.command] && <option value={point.command}>Command {point.command}</option>}
              </select>
              <Fields
                values={Object.fromEntries(
                  Object.entries(point).filter(([k, v]) => !['seq', 'command', 'param4'].includes(k) && v != null),
                )}
                change={(v) => edit(index, v)}
              />
              <label>
                Parameter 4 · empty for automatic yaw
                <input
                  type="number"
                  value={point.param4 ?? ''}
                  onChange={(e) => edit(index, { param4: e.target.value === '' ? null : Number(e.target.value) })}
                />
              </label>
              <div className="tool-row">
                <button
                  onClick={() => {
                    update(items.filter((_, i) => i !== index));
                    pick(Math.max(0, index - 1));
                  }}
                >
                  Remove point
                </button>
                <button
                  onClick={() => {
                    if (confirm('Clear this local draft layer?')) {
                      update([]);
                      pick(0);
                    }
                  }}
                >
                  Clear layer
                </button>
              </div>
            </>
          )}
        </Section>
        <Section title="Geometry preview">
          <Fields
            values={options}
            change={(x) => {
              configure(x);
              setTerrain((old) => ({ ...old, speed: x.speedMps }));
              show(null);
            }}
          />
          <select
            value={shape}
            onChange={(e) => {
              choose(e.target.value);
              show(null);
            }}
          >
            {['survey', 'corridor', 'structure', 'landing'].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
          <PatternTools
            shape={shape}
            options={options}
            load={(kind, values) => {
              configure(values);
              choose(kind);
              show(null);
              setTerrain((old) => ({ ...old, speed: values.speedMps }));
            }}
          />
          <button onClick={pattern}>Preview pattern</button>
          {preview && (
            <>
              <p>
                {preview.vertices} vertices · {fmt(preview.horizontalLegDistanceM)} m · Preview excludes transit
                legs and clearance validation.
              </p>
              {type === 'mission' && (
                <button
                  onClick={() => {
                    if (
                      confirm(
                        'Replace the draft with straight waypoint legs and connectors? Inspect all turns, boundaries and terrain. Review camera triggers and command support. Structure and landing drafts require independent validation.',
                      )
                    )
                      run(()=>replaceRoute(patternCommands(preview,advanced)));
                  }}
                >
                  Convert pattern to draft
                </button>
              )}
              <button onClick={() => show(null)}>Close preview</button>
            </>
          )}
        </Section>
      </aside>
      <div className="map-viewport">
        <MapCanvas
          centerLat={center.latDeg}
          centerLon={center.lonDeg}
          zoom={zoom}
          onZoomChange={scale}
          mapStyle={preferences.maps?.style ?? 'satellite'}
          pack={pack}
          panOffset={pan}
          onPanChange={move}
          points={items}
          selected={index}
          edit={edit}
          legs={preview?.legs}
          closed={type === 'fence' && point?.command < 5003}
        />
        <div
          className="glass-panel"
          style={{ position: 'absolute', top: 14, left: 14, padding: 12, maxWidth: '90%' }}
        >
          <div className="tool-row">
            <button onClick={() => scale(Math.min(19, zoom + 1))}>+</button>
            <button onClick={() => scale(Math.max(2, zoom - 1))}>−</button>
            {location && (
              <button
                onClick={() => {
                  focus(location);
                  move({ x: 0, y: 0 });
                }}
              >
                Center vehicle
              </button>
            )}
            {fmt(length, 0)} m · {seconds == null ? '—' : fmt(seconds / 60, 1)} min ·{' '}
            {options.averageCurrentA > 0 && seconds
              ? fmt((seconds * options.averageCurrentA) / 3.6, 0) + ' mAh'
              : 'No current estimate'}
          </div>
          <small>Horizontal estimate only · excludes climb, turns and holds</small>
          {items.length > 1 && (
            <>
              <div>
                Planned altitudes · {fmt(low, 1)} to {fmt(high, 1)} m
              </div>
              <svg width="260" height="46" viewBox="0 0 260 46">
                <polyline
                  fill="none"
                  stroke="#66baff"
                  strokeWidth="2"
                  points={altitudes
                    .map((a, i) =>
                      [(i * 258) / (items.length - 1), 42 - (38 * (a - low)) / (high - low || 1)].join(','),
                    )
                    .join(' ')}
                />
              </svg>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
export { empty as emptyPlan };
