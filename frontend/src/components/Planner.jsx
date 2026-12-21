import {checkFinal,transition,fixedWingFinal} from '../planning/vtol.js';
import {checkBuildings} from '../planning/obstacles.js';
import {packProject,unpackProject} from '../planning/project.js';
import {
  survey,
  offsetPolygon,
  patternCommands,
  performance as estimate,
  transitProfile,
} from '../planning/advanced.js';
import { PatternTools } from './PatternTools.jsx';
import { Terrain } from './Terrain.jsx';
import { terrainProfile } from '../planning/terrain.js';
import React, { useState } from 'react';
import MapCanvas from './MapCanvas.jsx';
import { Fields, Section, download, endpoint, useRead, vehicle, station, useTask, fmt } from './Tools.jsx';
import { gcsApi } from '../api/gcsClient.js';

const commands = {
  16: 'Waypoint',
  31: 'Loiter to altitude',
  189: 'Land sequence start',
  17: 'Loiter',
  19: 'Timed loiter',
  20: 'Return',
  21: 'Land',
  84: 'VTOL takeoff',
  85: 'VTOL land',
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
  const [camera, setCamera] = useState({
    sensorWidthMm: NaN,
    sensorHeightMm: NaN,
    focalLengthMm: NaN,
    imageWidthPx: NaN,
    sideOverlapPct: 70,
    frontOverlapPct: 75,
  });
  const [editing,editSource]=useState(null);
  const items = editing ?? draft[type].items,
    point = items[index],
    id = controller?.identity.vehicleKey;
  const {data:landingConfig}=useRead((shape==='landing'||draft.mission.items.at(-1)?.command===85)&&id?endpoint(id,'landing/config'):null,3000);
  const [markerOverride, setMarker] = useState(null);
  const landMarker = markerOverride ?? [1, 2].includes(landingConfig?.rtlAutoland);
  React.useEffect(() => {
    setMarker(null);
    setVertical(null);
  }, [id]);
  const [vertical, setVertical] = useState(null);
  const vtol =
    vertical ?? (landingConfig?.quadPlane || [19, 20, 21, 22, 23, 24].includes(controller?.identity.mavType));
  const [offlineFamily, setFamily] = useState('px4');
  const family = controller?.identity.firmwareFamily ?? offlineFamily;
  const landing = type === 'mission' && items.some((p) => [189, 21, 85].includes(p.command));
  const [advanced, adjust] = useState({
    turnaroundM: 0,
    triggerM: 0,
    structureOffsetM: 10,
    radiusM: 20,
    glideDeg: 10,
    windMS: 0,
    windFromDeg: 0,
    bankDeg: 30,
    entryM: 0,
  });
  const flags=family==='ardupilot'?landingConfig?.limits?.Q_OPTIONS??0:0;
  const orbitRadiusM=flags&16?Math.abs(landingConfig.limits.Q_FW_LND_APR_RAD||landingConfig.limits.WP_LOITER_RAD):0;
  const [loiterM,setLoiter]=useState(40);
  const [placing, place] = useState(false);
  const performance = estimate(items, options.speedMps, advanced);
  const profile = React.useMemo(() => {
    try {
      const result=terrainProfile(draft.mission.items, terrain.tiles, {...terrain.config,orbitRadiusM}, options.speedMps);
      if(!terrain.buildings)return result;
      const hits=checkBuildings(result.samples,terrain.buildings,terrain.config.clearanceM,draft.mission.items.at(-1)?.command===85,terrain.config.obstacleBufferM);
      hits.sort((a,b)=>a.distance-b.distance);
      return {...result,hits,pass:result.pass&&!hits.length,error:hits.length?'Obstacle clearance conflict near '+Math.round(hits[0].distance)+' m along route. '+(hits[0].height===null?'Height unknown.':'Estimated roof clearance '+fmt(hits[0].clearance)+' m.'):null};
    } catch (e) {
      return { error: e.message };
    }
  }, [draft.mission.items, terrain, options.speedMps,orbitRadiusM]);
  const blocked = type === 'mission' && (terrain.enabled||terrain.buildings) && !profile.pass;
  const [undo, saveUndo] = useState(null);
  const replaceRoute = (next, source) => {
    if(source)editSource(null);
    saveUndo({items:draft[type].items,pattern:draft.pattern ?? null,type});
    pick(0);
    update(next,source);
    setTerrain((old) => ({ ...old, enabled: true }));
  };
  const length = items.reduce((d, p, i) => (i ? d + distance(items[i - 1], p) : 0), 0);
  const seconds = options.speedMps > 0 ? length / options.speedMps : null;
  const update = (next,source) => {
    if(editing&&!source){show(null);editSource(next.map((p,seq)=>({...p,seq})));return;}
    show(null);
    const polygon = type === 'fence' && next.every((p) => p.command === 5001 || p.command === 5002);
    setDraft({
      ...draft,
      pattern:source !== undefined ? source : (type==='mission'&&!next.length ? null : draft.pattern),
      [type]: { type, items: next.map((p, i) => ({ ...p, seq: i, ...(polygon ? { param1: next.length } : {}) })) },
    });
  };
  const edit = (i, values) => {
    if (placing && values) {
      place(false);
      setTerrain((old) => ({
        ...old,
        origin: [values.latDeg, values.lonDeg, 0],
        config: { ...old.config, homeM: NaN },
      }));
      return;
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
  const openPattern = () => {
    const p=draft.pattern;
    choose(p.shape);configure(p.options);adjust(p.advanced);setCamera(p.camera);
    setLoiter(draft.mission.items.at(-1)?.altM||40);setFamily(p.family);setVertical(p.vtol);setMarker(p.landMarker);
    editSource(p.points);pick(0);show(null);focus(p.points[0]);move({x:0,y:0});place(false);
  };
  const validate = async () => {
    if(editing)throw Error('Finish or cancel pattern editing before transfer.');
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
    if(landing){
      if(!id)throw Error('Connect an aircraft and sync parameters to validate landing limits.');
      const report=(await vehicle(id,'landing/preview',draft.mission)).report;
      if(items.at(-1)?.command===21&&controller?.identity.mavType===1){
        const cfg=await vehicle(id,'landing/config');
        const final=fixedWingFinal(items,family,cfg.limits,advanced);
        return report+' Wind-adjusted sink '+fmt(final.sink,2)+' m/s · crosswind '+fmt(final.cross)+' m/s · estimated flare height '+fmt(final.flare)+' m.';
      }
      if(items.at(-1)?.command!==85)return report;
      const cfg=await vehicle(id,'landing/config');
      const orbit=family==='ardupilot'&&(cfg.limits.Q_OPTIONS&16);
      if(family==='ardupilot'&&((flags ^ (cfg.limits.Q_OPTIONS??0)) & (16|65536) ||
          (orbit && orbitRadiusM!==Math.abs(cfg.limits.Q_FW_LND_APR_RAD||cfg.limits.WP_LOITER_RAD))))throw Error('Landing configuration changed. Retry the terrain check.');
      if((orbit||terrain.config.padHeightM!==0)&&(!terrain.enabled||!profile.pass||!Number.isFinite(controllerHome?.altM)||Math.abs(controllerHome.altM-terrain.config.homeM)>.5))throw Error('Confirm home elevation, load terrain and check the approach and landing pad before transfer.');
      const result=checkFinal(items,family,cfg.limits,advanced);
      return report+' Wind-adjusted distance margin '+fmt(result.margin)+' m.';
    }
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
    setDraft(t==='mission'?{...next,pattern:data.pattern??null}:next);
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
      if (shape === 'structure') spec.structure.perimeter = offsetPolygon(points, advanced.structureOffsetM);
      show(
        shape === 'survey'
          ? survey(spec.survey, advanced.turnaroundM)
          : await station('plans/pattern', { kind: shape, ...spec[shape] }),
      );
    });
  const upload = () =>
    run(async () => {
      const report=await validate();
      if(type==='mission'&&terrain.buildings&&(!Number.isFinite(controllerHome?.altM)||Math.abs(controllerHome.altM-terrain.config.homeM)>0.01))throw Error('Match planned home to the current controller elevation and recheck buildings.');
      if (
        type === 'mission' &&
        terrain.enabled &&
        controllerHome &&
        (!Number.isFinite(controllerHome.altM) ||
          (profile.landing?Math.abs(controllerHome.altM-terrain.config.homeM)>0.5:profile.min + controllerHome.altM - terrain.config.homeM < terrain.config.clearanceM - 1e-6))
      )
        throw Error(
          'Controller home elevation does not support the requested clearance. Reconcile the elevations and recheck.',
        );

      if (items.some((p) => !commands[p.command] || (![0, 3, 5, 6].includes(p.frame) && !(p.command===189&&p.frame===2))))
        throw Error('Unsupported command or terrain frame. Review in a compatible planner.');
      if (
        !confirm(
          (landing?report+'\n':'')+'Replace ' +
            type +
            ' on ' +
            id +
            ' with ' +
            items.length +
            ' items? Verify coordinates, frames, home and limits. This does not start flight.' +
            (type === 'mission'
              ? terrain.enabled||terrain.buildings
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
        if(file.name.toLowerCase().endsWith('.aero')){
          if(file.size>12*1024*1024)throw Error('Project exceeds 12 MB');
          receive(await unpackProject(await file.text(),station));return;
        }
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
              disabled={!!editing}
              aria-pressed={type === t}
              onClick={() => {
                place(false);
                switchType(t);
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
        {type === 'mission' && (
          <details>
            <summary>Home, transit and performance</summary>
            <button aria-pressed={placing} onClick={() => place(!placing)}>
              {placing ? 'Cancel home placement' : 'Place planned home on map'}
            </button>
            <p>{homeCoords.slice(0, 2).join(', ')} · Set altitude again after moving home.</p>
            <button
              onClick={() =>
                run(() => {
                  const [a, b] = transitProfile(
                    items,
                    homeCoords,
                    terrain.tiles,
                    terrain.config,
                    options.speedMps,
                  );
                  if(terrain.buildings&&[a,b].some(path=>checkBuildings(path.samples,terrain.buildings,terrain.config.clearanceM,false,terrain.config.obstacleBufferM).length))throw Error('Obstacle clearance conflict on outbound or return transit.');
                  return (
                    'Outbound / return at transit height. Minimum sampled clearance ' +
                    fmt(a.min) +
                    ' / ' +
                    fmt(b.min) +
                    ' m. Vertical-rate violations ' +
                    a.excess +
                    ' / ' +
                    b.excess
                  );
                })
              }
            >
              Check outbound and return legs
            </button>
            <Fields
              values={advanced}
              change={(v) => {
                adjust(v);
                show(null);
              }}
            />
            <p>
              Fixed-wing estimate using planned speed as airspeed.{' '}
              {performance?.blocked
                ? 'Wind exceeds track capability'
                : performance
                  ? 'Straight legs ' +
                    fmt(performance.seconds / 60) +
                    ' min · banked turn radius ' +
                    fmt(performance.radius) +
                    ' m' +
                    (performance.minLeg < 2 * performance.radius ? ' · Short leg below turn diameter' : '')
                  : ''}
            </p>
          </details>
        )}
        {type==='mission'&&draft.pattern&&<Section title={'Editable '+draft.pattern.shape}>
         {editing?<><p>Editing source points. Preview the pattern below, then regenerate to replace the route. Transfer is paused.</p>
           <button onClick={()=>{editSource(null);pick(0);show(null)}}>Cancel pattern edit</button></>:
          <><p>{draft.pattern.points.length} source points · The project saves both geometry and the current route. Regenerating replaces manual route edits.</p>
           <button onClick={openPattern}>Edit pattern</button>
           <button onClick={()=>run(async()=>{
             const {text}=await station('plans/export',{format:'plan',data:bundle()});
             download(draft.pattern.shape+'.aero',packProject(text,draft.pattern));
           })}>Save editable project</button></>}
        </Section>}
        {!editing&&<Section title="Transfer">
          <input type="file" accept=".aero,.plan,.json,.txt,.waypoints,.wpl" onChange={fileChange} />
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
        </Section>}
        {editing&&feedback}
        {!editing && type === 'mission' && (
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
            {undo?.type===type && !editing && (
              <button
                onClick={() => {
                  if (confirm('Restore the route from before generation and discard subsequent edits?')) {
                    update(undo.items,undo.pattern);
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
        {!editing && type === 'mission' && items.length > 1 && (
          <details>
            <summary>Split and merge route files</summary>
            <button
              disabled={index === 0}
              onClick={() =>
                run(async () => {
                  for (const [label, part] of [
                    ['before', items.slice(0, index)],
                    ['after', items.slice(index)],
                  ]) {
                    const r = await station('plans/export', {
                      format: 'json',
                      data: { type, items: part.map((p, seq) => ({ ...p, seq })) },
                    });
                    download(label + '.json', r.text);
                  }
                })
              }
            >
              Export two parts before selected point
            </button>
            <label>
              Append mission JSON
              <input
                type="file"
                accept=".json"
                onChange={(e) => {
                  const file = e.target.files[0];
                  if (file)
                    run(async () => {
                      const { data } = await station('plans/import', {
                        format: 'json',
                        text: await file.text(),
                        type,
                      });
                      if (data.type !== 'mission') throw Error('Choose a mission layer');
                      if (confirm('Append ' + data.items.length + ' points and connect the two routes?'))
                        replaceRoute([...items, ...data.items]);
                    });
                }}
              />
            </label>
          </details>
        )}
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
          {shape==='landing'&&<label><input type="checkbox" checked={vtol} onChange={e=>setVertical(e.target.checked)}/> VTOL landing · Firmware <select value={family} disabled={!!controller} onChange={e=>setFamily(e.target.value)}><option value="px4">PX4</option><option value="ardupilot">ArduPlane</option></select><p>Width sets final approach length. Set speed to expected ground speed. Check the entry turn and runway separately. {vtol?'The approach stays level until vertical descent at the pad. Select VTOL for an enabled QuadPlane.':'Landing terrain clearance tapers to zero on final.'}</p></label>}
          {shape==='landing'&&vtol&&<section>
           <p>{flags&16?'Fixed-wing orbit · '+orbitRadiusM+' m radius':flags&65536?'Early VTOL transition · review multicopter endurance':'Direct approach'}</p>
           {!!(flags&16)&&<label>Loiter height above home (m)<input type="number" value={loiterM} onChange={e=>{setLoiter(e.target.valueAsNumber);show(null)}}/></label>}
           <label>Staging leg before final (m, zero to omit)<input type="number" min="0" value={advanced.entryM??0} onChange={e=>{adjust({...advanced,entryM:e.target.valueAsNumber});show(null)}}/></label>
           <p>The extra waypoint extends the inbound centerline at approach height. Check turn space independently. Use wind from the advanced settings.</p>
           {id&&<p>{(()=>{try{
             const r=transition(family,landingConfig?.limits,options.headingDeg,options.widthM,advanced.windMS,advanced.windFromDeg);
             return 'Estimated minimum '+fmt(r.required)+' m · margin '+fmt(r.margin)+' m · crosswind '+fmt(r.cross)+' m/s '+(r.timeout?'· Check transition timeout':'');
           }catch(e){return e.message}})()}</p>}
          </section>}
          {shape==='landing'&&family==='ardupilot'&&<label><input type="checkbox" checked={landMarker} onChange={e=>setMarker(e.target.checked)}/> Include LAND_START if RTL_AUTOLAND permits it</label>}
          <PatternTools camera={camera} adjust={setCamera}
            shape={shape}
            options={options}
            load={(kind, values) => {
              configure(values);
              choose(kind);
              show(null);
              setTerrain((old) => ({ ...old, speed: values.speedMps }));
            }}
          />
          <button disabled={busy||!items.length} onClick={pattern}>Preview pattern</button>
          {preview && (
            <>
              <p>
                {preview.kind==='survey'&&(preview.extended?'Turn extensions leave the perimeter. ':'Connectors follow the perimeter. Check actual turn clearance. ')}
                {preview.vertices} vertices · {fmt(preview.horizontalLegDistanceM)} m · Preview excludes transit
                legs and clearance validation.
              </p>
              {type === 'mission' && (
                <button
                  onClick={() => {
                    if (
                      confirm(
                        preview.kind==='landing'?'Replace the last point with the landing approach and touchdown? Earlier mission items will be preserved.': 'Replace the draft with straight waypoint legs and connectors? Inspect all turns, boundaries and terrain. Review camera triggers and command support. Structure and landing drafts require independent validation.',
                      )
                    )
                      run(() => {
                        const next=patternCommands(preview,{...advanced,family,vtol,landMarker,loiterM:flags&16?loiterM:0});
                        replaceRoute(preview.kind==='landing'?[...items.slice(0,-1),...next]:next,
                          {shape:preview.kind,options,advanced,camera,points:items,family,vtol,landMarker});
                        setTerrain(old=>({...old,speed:options.speedMps}));
                      });
                  }}
                >
                  {editing?'Regenerate route':'Convert pattern to draft'}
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
          plannedHome={terrain.origin ?? draft.settings?.plannedHomePosition}
          points={items}
          selected={index}
          edit={edit}
          legs={preview?.legs.map((leg,i)=>[...(preview.connectors?.[i]??[]),...leg])}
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
