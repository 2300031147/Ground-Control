import {Geometry} from './VehicleLab.jsx';
import { FirmwareSetup } from './FirmwareSetup.jsx';
import { copter } from '../planning/firmware.js';
import { FramePicker } from './SetupTools.jsx';
import React, { memo, useEffect, useMemo, useState } from 'react';
import { Download, RefreshCw, Search, Database, History, ListFilter } from 'lucide-react';
import { loadSetup, vehicleRequest } from '../api/gcsClient.js';
import './parameters.css';

const types = ['', 'UINT8', 'INT8', 'UINT16', 'INT16', 'UINT32', 'INT32', 'UINT64', 'INT64', 'FLOAT32', 'FLOAT64'];
const stamp = (t) => new Date(t).toLocaleString();
const exact = (n) => (n == null ? '—' : String(n));
const auth = { authorized: true, actor: 'operator' };
const views = [
  ['Parameter List', ListFilter],
  ['Change History', History],
  ['Backups', Database],
];
const pageSize = 75;

function ParameterWorkspace({ vehicleKey, online, trusted, disarmed, onRefresh, category }) {
  if (!online || !vehicleKey)
    return (
      <main className="view-panel">
        <h2>{category?.label || 'Parameter List'}</h2>
        <p>Connect a flight controller to read its parameters.</p>
      </main>
    );
  return (
    <Workspace category={category} id={vehicleKey} trusted={trusted} disarmed={disarmed} onRefresh={onRefresh} />
  );
}

function Workspace({ category, id, trusted, disarmed, onRefresh }) {
  const [data, setData] = useState(null);
  const [reference, setReference] = useState(null);
  const [view, setView] = useState(0);
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState('');
  const [page, setPage] = useState(0);
  const [selected, select] = useState('');
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState('Loading parameters…');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [history, setHistory] = useState([]);
  const [backups, setBackups] = useState([]);
  const [comparison, setComparison] = useState(null);
  const [pending, stage] = useState({});
  const [different, setDifferent] = useState(false);
  const [reboot, setReboot] = useState(false);
  const [review, setReview] = useState(null);
  const request = (route, body) => vehicleRequest(id, route, body);
  const params = useMemo(() => Object.values(data?.parameters ?? {}), [data]);
  const filtered = useMemo(() => {
    const names = group ? new Set(data?.groups.find((g) => g.id === group)?.names) : null;
    const term = query.trim().toLowerCase();
    return params.filter(
      (p) =>
        (!category || category.scope.test(p.name)) &&
        (!different ||
          (p.metadata?.defaultValue != null &&
            p.value !== (p.wireType === 9 ? Math.fround(p.metadata.defaultValue) : p.metadata.defaultValue))) &&
        (!names || names.has(p.name)) &&
        [p.name, p.metadata?.description, p.metadata?.units].some((v) => v?.toLowerCase().includes(term)),
    );
  }, [params, query, group, data, category, different]);
  const rows = filtered.slice(page * pageSize, (page + 1) * pageSize);
  const param = rows.find((p) => p.name === selected) ?? rows[0];
  const meta = param?.metadata;
  const documentation = reference?.entries.find((p) => p.name === param?.name);
  const loadReference = () => {
    const version = data.vehicle.identity.firmwareVersion;
    const release = prompt(
      'Download a display-only ArduCopter release catalog from autotest.ardupilot.org? Enter major.minor.patch.',
      version ? [version.major, version.minor, version.patch].join('.') : '',
    );
    if (release)
      run('Loading release catalog…', async () => {
        const result = await request('parameters/reference', { release: release.trim() });
        setReference(result);
        setNotice(result.matched + ' matching entries. Reference only. Active parameter limits remain unchanged.');
      });
  };

  const canApply =
    trusted && disarmed && data?.indexed && !busy && !data.sessions.some((s) => s.endedAtMs === null);
  const editable = canApply && !meta?.readOnly;
  const preview = (plan) => {
    if (plan.errors.length) throw Error(plan.errors.slice(0, 5).join(' · '));
    if (!plan.changes.length) return setNotice('No changes');
    setReview(plan);
  };
  const applyBatch = () =>
    run('Writing and verifying…', async () => {
      if (
        !canApply ||
        !review ||
        !window.confirm(
          'Write ' +
            review.changes.length +
            ' reviewed changes to ' +
            id +
            '? Partial writes are possible. A backup will be created.',
        )
      )
        return;
      setReview(null);
      try {
        await request('parameters/apply', { text: review.text, revision: review.revision, auth });
        if (review.requiresRestart || review.changes.some((c) => c.rebootRequired)) setReboot(true);
        stage({});
        setDraft('');
        setNotice('Changes verified by readback');
      } finally {
        setData(await request('setup'));
        setComparison(null);
      }
    });
  const importFile = (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    run('Reading file…', async () => {
      const text = await file.text();
      if (file.name.toLowerCase().endsWith('.xml')) {
        if (!confirm('Use this XML as the active metadata for ' + id + '? Only use a matching firmware catalog.'))
          return;
        const result = await request('parameters/catalog', { xml: text, auth });
        setData(await request('setup'));
        setNotice(result.loaded + ' catalog entries loaded');
        return;
      }
      preview(await request('parameters/preview', { text }));
    });
  };
  useEffect(() => {
    setDraft('');
  }, [param?.name, param?.value, view]);
  useEffect(() => {
    let disposed = false;
    loadSetup(id)
      .then((s) => {
        if (!disposed) setData(s);
      })
      .catch((e) => {
        if (!disposed) setError(e.message);
      })
      .finally(() => {
        if (!disposed) setBusy('');
      });
    return () => {
      disposed = true;
    };
  }, [id]);
  const run = async (label, fn) => {
    if (busy) return;
    setBusy(label);
    setError('');
    setNotice('');
    try {
      await fn();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy('');
    }
  };
  const open = (i) =>
    run('Loading…', async () => {
      setComparison(null);
      setView(i);
      if (i === 1) setHistory((await request('parameters/history')).history);
      if (i === 2) setBackups((await request('parameters/backups')).backups);
    });
  const sync = () =>
    run('Downloading from controller…', async () => {
      setDraft('');
      setComparison(null);
      setReview(null);
      const s = await loadSetup(id, true);
      setData(s);
      setPage(0);
      setNotice('Received ' + s.total + ' parameters');
    });
  const refresh = () =>
    run('Reading ' + param.name + '…', async () => {
      const p = await request('parameters/refresh', { name: param.name });
      setData((d) => ({ ...d, parameters: { ...d.parameters, [p.name]: p } }));
      setDraft('');
      setNotice('Controller returned ' + p.name + ' = ' + exact(p.value));
    });
  const save = () =>
    run('Checking change…', async () => {
      const input = draft.trim();
      if (!editable || !/^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/i.test(input))
        throw Error('Enter a numeric value.');
      const value = param.wireType === 9 ? Math.fround(Number(input)) : Number(input);
      if (!Number.isFinite(value)) throw Error('Value is out of range.');
      const plan = await request('settings/preview', { values: { [param.name]: value } });
      if (plan.errors.length) throw Error(plan.errors.join(' · '));
      const change = plan.changes[0];
      if (!change) return setNotice('The controller already has this value.');
      if (change.previous !== param.value || change.name !== param.name)
        throw Error('The value changed. Read it again before editing.');
      if (
        !window.confirm(
          [
            'Write to ' + id + '?',
            param.name + '   ' + exact(change.previous) + ' → ' + exact(change.value),
            change.rebootRequired ? 'Requires reboot' : '',
            change.safetyCritical ? 'Safety-critical parameter' : '',
            !meta ? 'No parameter metadata available. Check the firmware limits.' : '',
          ]
            .filter(Boolean)
            .join('\n'),
        )
      )
        return;
      setBusy('Writing and verifying…');
      try {
        await request('parameters/apply', { text: plan.text, revision: plan.revision, auth });
        if (change.rebootRequired) setReboot(true);
        setNotice(param.name + ' verified by controller readback');
        setDraft('');
      } finally {
        setData(await request('setup'));
      }
    });
  const download = () =>
    run('Preparing file…', async () => {
      const file = await request('parameters/export');
      const url = URL.createObjectURL(new Blob([file.text], { type: 'text/plain' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = id.replaceAll(':', '-') + '.param';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  return (
    <main className="param-page">
      <header>
        <div>
          <h2>{category?.label || 'Vehicle parameters'}</h2>
          <small>
            {id} · {data?.vehicle.identity.firmwareFamily} · {params.length} parameters ·{' '}
            {data?.indexed ? 'Complete snapshot' : 'Not synced'}
          </small>
        </div>
        <div className="param-actions">
          {!category && copter(data?.vehicle.identity) && (
            <button className="btn-ghost" disabled={!!busy} onClick={loadReference}>
              Copter reference{reference ? ' ' + reference.release : ''}
            </button>
          )}
          {!category && (
            <label className="btn-ghost" style={{ cursor: 'pointer' }}>
              Import .param / XML
              <input
                hidden
                type="file"
                disabled={!!busy || !data?.indexed}
                accept=".param,.params,.txt,.xml"
                onChange={importFile}
              />
            </label>
          )}
          {category?.id === 'airframe' && copter(data?.vehicle.identity) && (
            <FramePicker
              enabled={!busy}
              apply={(body) => run('Previewing…', async () => preview(await request('setup/preview', body)))}
            />
          )}
          {!!Object.keys(pending).length && (
            <>
              <button className="btn-ghost" disabled={!!busy} onClick={() => stage({})}>
                Clear pending
              </button>
              <button
                className="btn-primary"
                disabled={!!busy}
                onClick={() =>
                  run('Previewing…', async () => preview(await request('settings/preview', { values: pending })))
                }
              >
                Review {Object.keys(pending).length} pending
              </button>
            </>
          )}
          <button className="btn-ghost" disabled={!!busy || !data?.indexed} onClick={download}>
            <Download size={14} />
            Export
          </button>
          <button className="btn-primary" disabled={!!busy} onClick={sync}>
            <RefreshCw size={14} />
            Sync Parameters
          </button>
        </div>
      </header>
      <nav aria-label="Parameter views">
        {views.map(([label, Icon], i) => (
          <button key={label} disabled={!!busy} aria-pressed={view === i} onClick={() => open(i)}>
            <Icon size={15} />
            {label}
          </button>
        ))}
      </nav>
      <div role="status" className={error ? 'param-error' : ''}>
        {busy ||
          error ||
          notice ||
          'Values reflect the last controller read. Select a row to inspect or refresh it.'}
      </div>
      {data && view === 0 && !review && category?.id === 'firmwareSetup' && (
        <FirmwareSetup
          data={data}
          busy={!!busy}
          review={(values) =>
            run('Checking firmware settings…', async () =>
              preview(await request('settings/preview', { values: values() })),
            )
          }
        />
      )}
      {data&&view===0&&!review&&data.vehicle.identity.firmwareFamily==='px4'&&['motors','outputs','airframe','firmwareSetup'].includes(category?.id)&&<Geometry data={data} review={(make,geometry)=>run('Checking actuator settings…',async()=>preview(await request(geometry?'setup/preview':'settings/preview',geometry?make():{values:make()})))}/>}
      {reboot && (
        <strong style={{ color: 'var(--accent-amber)' }}>Reboot required for changes to take effect</strong>
      )}
      {review ? (
        <section className="param-scroll">
          <footer>
            <strong>
              Review {review.changes.length} changes · {id}
            </strong>
            <button className="btn-ghost" onClick={() => setReview(null)}>
              Cancel
            </button>
            <button className="btn-primary" disabled={!canApply} onClick={applyBatch}>
              Apply reviewed changes
            </button>
          </footer>
          {review.requiresRestart && <p>Restart required. Recheck configuration after restarting.</p>}
          <table>
            <thead>
              <tr>
                <th>Parameter</th>
                <th>Current</th>
                <th>Proposed</th>
                <th>Flags</th>
              </tr>
            </thead>
            <tbody>
              {review.changes.map((c) => (
                <tr key={c.name}>
                  <td>{c.name}</td>
                  <td>{c.previous}</td>
                  <td>{c.value}</td>
                  <td>
                    {c.rebootRequired ? 'Reboot ' : ''}
                    {c.safetyCritical ? 'Safety-critical' : ''}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : (
        view === 0 && (
          <>
            <div className="param-actions">
              <label className="search-box">
                <Search size={15} />
                <input
                  aria-label="Search parameters"
                  placeholder="Filter parameter name, unit or description"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setPage(0);
                    select('');
                  }}
                />
              </label>
              <select
                className="site-select"
                aria-label="Parameter group"
                value={group}
                onChange={(e) => {
                  setGroup(e.target.value);
                  setPage(0);
                  select('');
                }}
              >
                <option value="">All groups</option>
                {data?.groups
                  .filter((g) => g.names.length)
                  .map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.id.toUpperCase()} ({g.names.length})
                    </option>
                  ))}
              </select>
              <label>
                <input
                  type="checkbox"
                  checked={different}
                  onChange={(e) => {
                    setDifferent(e.target.checked);
                    setPage(0);
                  }}
                />{' '}
                Different from known defaults
              </label>
              <small>
                {filtered.length} of {params.length}
              </small>
            </div>
            <div className="param-layout">
              <section className="param-list">
                <div className="param-scroll" key={page + group + query}>
                  <table>
                    <thead>
                      <tr>
                        <th>Name</th>
                        <th>Controller value</th>
                        <th>Unit</th>
                        <th>Type</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((p) => (
                        <tr key={p.name} aria-selected={p.name === param?.name} onClick={() => select(p.name)}>
                          <td>
                            <button onClick={() => select(p.name)}>{p.name}</button>
                          </td>
                          <td>
                            {exact(p.value)}
                            {Object.hasOwn(pending, p.name) && <small> → {pending[p.name]}</small>}
                          </td>
                          <td>{p.metadata?.units || '—'}</td>
                          <td>{types[p.wireType] ?? p.wireType}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {!rows.length && !busy && <p>No matching parameters</p>}
                </div>
                <footer>
                  <button className="btn-ghost" disabled={!page} onClick={() => setPage(page - 1)}>
                    Previous
                  </button>
                  <small>
                    Page {page + 1} of {Math.max(1, Math.ceil(filtered.length / pageSize))}
                  </small>
                  <button
                    className="btn-ghost"
                    disabled={(page + 1) * pageSize >= filtered.length}
                    onClick={() => setPage(page + 1)}
                  >
                    Next
                  </button>
                </footer>
              </section>
              {param && (
                <aside>
                  <small>PARAMETER DETAILS</small>
                  <h3>{param.name}</h3>
                  <output>
                    {exact(param.value)} {meta?.units}
                  </output>
                  <p>
                    {meta?.enumValues?.[param.value]}{' '}
                    {meta?.description || 'No description supplied by the backend.'}
                  </p>
                  {reference && (
                    <div className="tools">
                      <strong>Reference only · Copter {reference.release}</strong>
                      <p>Connected release · {reference.connectedVersion || 'Unknown'}</p>
                      <p>{documentation?.description || 'No matching description in this release.'}</p>
                      {documentation && (
                        <p>
                          {documentation.enumValues?.[param.value]} {documentation.units} · Range{' '}
                          {exact(documentation.min)} to {exact(documentation.max)}
                        </p>
                      )}
                      <button onClick={() => setReference(null)}>Clear reference</button>
                    </div>
                  )}
                  <dl>
                    {[
                      ['Wire type', types[param.wireType]],
                      ['Default', meta?.defaultValue],
                      ['Minimum', meta?.min],
                      ['Maximum', meta?.max],
                      ['Last read', stamp(param.updatedAtMs)],
                    ].map(([label, v]) => (
                      <React.Fragment key={label}>
                        <dt>{label}</dt>
                        <dd>{exact(v)}</dd>
                      </React.Fragment>
                    ))}
                  </dl>
                  <button className="btn-ghost" disabled={!!busy} onClick={refresh}>
                    <RefreshCw size={13} />
                    Read from controller
                  </button>
                  <hr />
                  <small>
                    {!trusted
                      ? 'Read only · Trust the controller to edit'
                      : !disarmed
                        ? 'Waiting for disarmed telemetry'
                        : meta?.readOnly
                          ? 'Read only'
                          : data?.indexed
                            ? 'Review changes before writing'
                            : 'Complete a full sync to edit'}
                  </small>
                  {meta?.enumValues && (
                    <select
                      aria-label="Choose value"
                      disabled={!editable}
                      value={draft || String(param.value)}
                      onChange={(e) => setDraft(e.target.value)}
                    >
                      {Object.entries(meta.enumValues).map(([v, label]) => (
                        <option key={v} value={v}>
                          {v} · {label}
                        </option>
                      ))}
                    </select>
                  )}
                  {Object.entries(meta?.bitmaskFlags || {}).map(([i, label]) => (
                    <label key={i}>
                      <input
                        type="checkbox"
                        disabled={!editable}
                        checked={Boolean(Number(draft || param.value) & (1 << Number(i)))}
                        onChange={() => {
                          const v = Number(draft || param.value) ^ (1 << Number(i));
                          setDraft(String(param.wireType === 5 ? v >>> 0 : v));
                        }}
                      />{' '}
                      {label}
                    </label>
                  ))}
                  {meta?.defaultValue != null && (
                    <button
                      className="btn-ghost"
                      disabled={!editable}
                      onClick={() => setDraft(String(meta.defaultValue))}
                    >
                      Use default
                    </button>
                  )}
                  <input
                    aria-label="New parameter value"
                    disabled={!editable}
                    value={draft}
                    placeholder={exact(param.value)}
                    onChange={(e) => setDraft(e.target.value)}
                  />
                  <button
                    className="btn-ghost"
                    disabled={!editable || !draft.trim() || !Number.isFinite(Number(draft))}
                    onClick={() => {
                      stage({
                        ...pending,
                        [param.name]: param.wireType === 9 ? Math.fround(Number(draft)) : Number(draft),
                      });
                      setDraft('');
                    }}
                  >
                    Stage change
                  </button>
                  {Object.hasOwn(pending, param.name) && (
                    <button
                      className="btn-ghost"
                      disabled={!!busy}
                      onClick={() => {
                        const next = { ...pending };
                        delete next[param.name];
                        stage(next);
                        setReview(null);
                      }}
                    >
                      Remove staged change
                    </button>
                  )}
                  <div className="param-actions">
                    <button className="btn-primary" disabled={!editable || !draft.trim()} onClick={save}>
                      Review change
                    </button>
                    <button
                      className="btn-ghost"
                      disabled={!!busy}
                      onClick={() =>
                        run('Updating trust…', async () => {
                          if (!trusted && !window.confirm('Trust ' + id + ' for configuration changes?')) return;
                          await request('trust', { trusted: !trusted });
                          await onRefresh();
                        })
                      }
                    >
                      {trusted ? 'Revoke trust' : 'Trust controller'}
                    </button>
                  </div>
                </aside>
              )}
            </div>
          </>
        )
      )}
      {!review && view === 1 && (
        <section className="param-scroll">
          <table>
            <thead>
              <tr>
                <th>Time</th>
                <th>Parameter</th>
                <th>Before</th>
                <th>After</th>
                <th>Actor</th>
              </tr>
            </thead>
            <tbody>
              {history.map((r) => (
                <tr key={r.id}>
                  <td>{stamp(r.changedAtMs)}</td>
                  <td>{r.paramName}</td>
                  <td>{exact(r.oldValue)}</td>
                  <td>{exact(r.newValue)}</td>
                  <td>{r.actor}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!history.length && !busy && <p>No writes recorded for this controller in this database.</p>}
        </section>
      )}
      {!review && view === 2 && (
        <section className="param-scroll">
          <footer>
            <small>Backups use the last synced values. Sync first to include external changes.</small>
            <button
              className="btn-primary"
              disabled={!!busy || !data?.indexed}
              onClick={() =>
                run('Saving backup…', async () => {
                  await request('parameters/backup', { label: 'Manual snapshot' });
                  setBackups((await request('parameters/backups')).backups);
                })
              }
            >
              Create backup
            </button>
          </footer>
          {backups.map((b) => (
            <footer key={b.backupId}>
              <span>
                {b.label} · {stamp(b.createdAtMs)} · {b.paramCount} parameters
              </span>
              <button
                className="btn-ghost"
                disabled={!canApply}
                onClick={() =>
                  run('Preparing restore…', async () => {
                    const { changes } = await request(
                      'parameters/compare?backupId=' + encodeURIComponent(b.backupId),
                    );
                    const values = Object.fromEntries(
                      changes.filter((c) => c.status === 'changed').map((c) => [c.name, c.valueA]),
                    );
                    if (!Object.keys(values).length) return setNotice('No matching differences to restore');
                    preview(await request('settings/preview', { values }));
                  })
                }
              >
                Review restore
              </button>
              <button
                className="btn-ghost"
                disabled={!!busy || !data?.indexed}
                onClick={() =>
                  run('Comparing…', async () => {
                    const { changes } = await request(
                      'parameters/compare?backupId=' + encodeURIComponent(b.backupId),
                    );
                    setComparison({ changes, b });
                  })
                }
              >
                Compare
              </button>
            </footer>
          ))}
          {!backups.length && !busy && <p>No backups yet.</p>}
          {comparison && (
            <>
              <p>
                Compared with {stamp(comparison.b.createdAtMs)} · {comparison.changes.length} differences reported
                by the engine (tolerance 0.00001)
              </p>
              <table>
                <thead>
                  <tr>
                    <th>Parameter</th>
                    <th>Backup</th>
                    <th>Controller snapshot</th>
                  </tr>
                </thead>
                <tbody>
                  {comparison.changes.map((c) => (
                    <tr key={c.name}>
                      <td>{c.name}</td>
                      <td>{exact(c.valueA)}</td>
                      <td>{exact(c.valueB)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </section>
      )}
    </main>
  );
}
export default memo(ParameterWorkspace);
