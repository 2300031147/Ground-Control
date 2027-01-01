import { regionalFormat } from '../api/locale.ts';
import { filterParameters, type ParameterRow } from '../planning/parameterFilter.ts';
import type { Fields, Setup } from '../contracts.ts';
import SetupFields from './SetupFields.tsx';
import AircraftSettings from './AircraftSettings.tsx';
import { base64 } from './Tools.tsx';
import { MotorMapper } from './Commissioning.tsx';
import { AutoTuneReview } from './AutoTuneReview.tsx';
import { catalogFor, choicesFor, displayValue, toggleFlag, optionFor } from '../planning/parameterChoices.ts';
import { TuningLab } from './TuningLab.tsx';
import { Geometry } from './VehicleLab.tsx';
import { FirmwareSetup } from './FirmwareSetup.tsx';
import { copter } from '../planning/firmware.ts';
import { FramePicker, Px4FramePicker } from './SetupTools.tsx';
import React, { memo, useEffect, useMemo, useState } from 'react';
import { Download, RefreshCw, Search, Database, History, ListFilter, FolderTree, Star } from 'lucide-react';
import { buildParameterTree, type ParamTreeNode } from '../planning/paramTree.ts';
import {
  addToCollection,
  collectionsForFamily,
  createCollection,
  deleteCollection,
  exportCollections,
  importCollections,
  moveInCollection,
  removeFromCollection,
  renameCollection,
  type FavouriteCollection,
} from '../planning/paramFavourites.ts';
import {
  buildMigrationPreview,
  summarizeMigrationPreview,
  type MigrationRules,
} from '../planning/paramMigrationPreview.ts';
import { saveBytes } from '../api/browserFiles.ts';
import { loadSetup, vehicleRequest } from '../api/gcsClient.ts';
import './parameters.css';

const types = ['', 'UINT8', 'INT8', 'UINT16', 'INT16', 'UINT32', 'INT32', 'UINT64', 'INT64', 'FLOAT32', 'FLOAT64'];
const stamp = (t: number) => new Date(t).toLocaleString(regionalFormat);
const exact = (n: unknown) => (n == null ? '—' : String(n));
const auth = { authorized: true, actor: 'operator' };
const views = [
  ['Parameter List', ListFilter],
  ['Change History', History],
  ['Backups', Database],
  ['Tree', FolderTree],
  ['Favourites', Star],
] as const;

const FAVOURITES_STORAGE_KEY = 'aerovhyn.paramFavourites.v1';
function loadFavouriteCollections(): FavouriteCollection[] {
  try {
    const raw = localStorage.getItem(FAVOURITES_STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as FavouriteCollection[]) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
function storeFavouriteCollections(collections: FavouriteCollection[]): void {
  try {
    localStorage.setItem(FAVOURITES_STORAGE_KEY, JSON.stringify(collections));
  } catch {
    // Storage unavailable (private mode/quota): favourites remain session-local.
  }
}
const pageSize = 75;

interface ParameterWorkspaceProps {
  vehicleKey: string | null;
  online: boolean;
  trusted: boolean;
  disarmed: boolean;
  onRefresh: () => void;
  category: any;
  openParameters: () => void;
}

function ParameterWorkspace({
  vehicleKey,
  online,
  trusted,
  disarmed,
  onRefresh,
  category,
  openParameters,
}: ParameterWorkspaceProps) {
  if (!online || !vehicleKey)
    return (
      <main className="view-panel">
        <h2>{category?.label || 'Parameter List'}</h2>
        <p>Connect a flight controller to read its parameters.</p>
      </main>
    );
  return (
    <Workspace
      openParameters={openParameters}
      key={vehicleKey}
      category={category}
      id={vehicleKey}
      trusted={trusted}
      disarmed={disarmed}
      onRefresh={onRefresh}
    />
  );
}

interface WorkspaceProps {
  openParameters: () => void;
  category: any;
  id: string;
  trusted: boolean;
  disarmed: boolean;
  onRefresh: () => void;
}


function renderParamTree(node: ParamTreeNode, onPick: (name: string) => void): React.ReactNode {
  return (
    <div key={node.prefix || 'root'}>
      {node.children.map((child) => (
        <details key={child.prefix}>
          <summary>
            {child.prefix} ({child.count})
          </summary>
          {child.rows.map((r) => (
            <button key={r.name} onClick={() => onPick(r.name)}>
              {r.name}
            </button>
          ))}
          {renderParamTree(child, onPick)}
        </details>
      ))}
      {node.prefix === '' &&
        node.rows.map((r) => (
          <button key={r.name} onClick={() => onPick(r.name)}>
            {r.name}
          </button>
        ))}
    </div>
  );
}

function Workspace({ openParameters, category, id, trusted, disarmed, onRefresh }: WorkspaceProps) {
  const [data, setData] = useState<Setup | null>(null);
  const [reference, setReference] = useState<Fields | null>(null);
  const [view, setView] = useState(0);
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState('');
  const [groupQuery, setGroupQuery] = useState('');
  const [page, setPage] = useState(0);
  const [selected, select] = useState('');
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState('Loading parameters…');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [resetOpen, setResetOpen] = useState(false);
  const [resetConfirm, setResetConfirm] = useState('');
  const [history, setHistory] = useState<Fields[]>([]);
  const [backups, setBackups] = useState<Fields[]>([]);
  const [comparison, setComparison] = useState<Fields | null>(null);
  const [restorePlan, setRestorePlan] = useState<Fields | null>(null);
  const [restoreSelected, setRestoreSelected] = useState<string[]>([]);
  const [restoreConfirmed, setRestoreConfirmed] = useState(false);
  const [restoreReport, setRestoreReport] = useState<Fields | null>(null);
  const [pending, stage] = useState<Fields>({});
  const [favouriteCollections, setFavouriteCollections] = useState<FavouriteCollection[]>(loadFavouriteCollections);
  const [newCollectionName, setNewCollectionName] = useState('');
  const [targetCollectionId, setTargetCollectionId] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [importNote, setImportNote] = useState('');
  const [migrationRulesText, setMigrationRulesText] = useState('');
  const [migrationRulesError, setMigrationRulesError] = useState('');
  const persistFavourites = (collections: FavouriteCollection[]) => {
    setFavouriteCollections(collections);
    storeFavouriteCollections(collections);
  };
  const [different, setDifferent] = useState(false);
  const [reboot, setReboot] = useState(false);
  const [review, setReview] = useState<Fields | null>(null);
  const request = <T extends string>(route: T, body?: unknown) =>
    vehicleRequest<T extends 'setup' ? Setup : Fields>(id, route, body);
  const params = useMemo(() => Object.values<ParameterRow & Fields>(data?.parameters ?? {}), [data]);
  const migrationRules = useMemo<MigrationRules>(() => {
    if (!migrationRulesText.trim()) {
      return {};
    }
    try {
      const parsed = JSON.parse(migrationRulesText) as MigrationRules;
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }, [migrationRulesText]);
  const migrationPreviewRows = useMemo(() => {
    if (!restorePlan) return [];
    const entries = (restorePlan.entries as Fields[]) ?? [];
    const backupNames = new Set(entries.map((e) => String(e.name)));
    const changed = entries
      .filter(
        (e) =>
          (e.status === 'restorable' || e.status === 'excluded') &&
          typeof e.backupValue === 'number' &&
          typeof e.currentValue === 'number' &&
          e.backupValue !== e.currentValue,
      )
      .map((e) => ({
        name: String(e.name),
        previousValue: Number(e.backupValue),
        currentValue: Number(e.currentValue),
        delta: Number(e.currentValue) - Number(e.backupValue),
        identitySensitive: ['identity', 'calibration', 'actuator', 'safety'].includes(String(e.category)),
      }));
    const missingInCurrent = entries
      .filter((e) => e.status === 'missing-in-current' && typeof e.backupValue === 'number')
      .map((e) => ({
        name: String(e.name),
        previousValue: Number(e.backupValue),
      }));
    const addedInCurrent = params
      .filter((p) => !backupNames.has(p.name) && Number.isFinite(p.value))
      .map((p) => ({ name: p.name, currentValue: p.value }));
    return buildMigrationPreview(
      {
        changed,
        missingInCurrent,
        addedInCurrent,
        unchangedCount: Number((restorePlan.counts as Fields)?.unchanged ?? 0),
      },
      migrationRules,
    );
  }, [restorePlan, params, migrationRules]);
  const migrationSummary = useMemo(
    () => summarizeMigrationPreview(migrationPreviewRows),
    [migrationPreviewRows],
  );
  const choices = useMemo(() => {
    const catalog = catalogFor(data?.vehicle.identity);
    return Object.fromEntries(params.map((p) => [p.name, choicesFor(p, catalog)]));
  }, [data, params]);
  const filtered = useMemo(() => {
    const names = group ? new Set<string>(data?.groups.find((g: Fields) => g.id === group)?.names) : undefined;
    return filterParameters(params, choices, { query, names, scope: category?.scope, different });
  }, [params, query, group, data, category, different, choices]);
  const rows = filtered.slice(page * pageSize, (page + 1) * pageSize);
  const param = rows.find((p) => p.name === selected) ?? rows[0];
  const meta = param?.metadata;
  const choice = param ? choices[param.name] : undefined;
  const options = choice?.options ?? [];
  const bits = choice?.bits ?? [];
  const [raw, setRaw] = useState(false);
  const selectedValue = draft || exact(param?.value);
  const matchedOption = optionFor(choice, selectedValue);
  const documentation = reference?.entries.find((p: any) => p.name === param?.name);
  const loadReference = () => {
    if (!data) return;
    const version = data.vehicle.identity.firmwareVersion;
    const release = prompt(
      'Download a display-only ArduPilot release catalog from autotest.ardupilot.org? Enter major.minor.patch.',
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
    trusted && disarmed && !!data?.indexed && !busy && !data.sessions.some((s) => s.endedAtMs === null);
  const editable =
    disarmed && !!data?.indexed && !busy && !data.sessions.some((s) => s.endedAtMs === null) && !choice?.readOnly;
  const preview = (plan: Fields) => {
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
          (review.resetsDefaults ? 'Reset PX4 defaults on restart? ' : '') +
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
        if (review.requiresRestart || review.changes.some((c: any) => c.rebootRequired)) setReboot(true);
        stage({});
        setDraft('');
        setNotice('Changes verified by readback');
      } finally {
        setData(await request('setup'));
        setComparison(null);
      }
    });
  const importFile = (e: any) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    run('Reading file…', async () => {
      if (file.size > 10 * 1024 * 1024) throw Error('Choose a file below 10 MB.');
      if (file.name.toLowerCase().endsWith('.xz')) {
        if (!confirm('Use matching PX4 parameter metadata from this compressed file?')) return;
        const r = await request('parameters/component-json', { base64: await base64(file), auth });
        setData(await request('setup'));
        setNotice(r.matched + ' parameters matched the compressed metadata');
        return;
      }
      const text = await file.text();
      if (file.name.toLowerCase().endsWith('.json')) {
        if (data?.vehicle.identity.firmwareFamily !== 'px4') throw Error('Component parameter JSON requires PX4.');
        if (!confirm('Use this PX4 parameter metadata for ' + id + '? Verify the firmware build first.')) return;
        const r = await request('parameters/component-json', { json: text, auth });
        setData(await request('setup'));
        setNotice(r.loaded + ' PX4 metadata entries loaded');
        return;
      }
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
    setRaw(false);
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
  const run = async (label: string, fn: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(label);
    setError('');
    setNotice('');
    try {
      await fn();
    } catch (cause) {
      const e = cause instanceof Error ? cause : new Error(String(cause));

      setError(e.message);
    } finally {
      setBusy('');
    }
  };
  const open = (i: number) =>
    run('Loading…', async () => {
      setComparison(null);
      setRestorePlan(null);
      setRestoreReport(null);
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
    param &&
    run('Reading ' + param.name + '…', async () => {
      const p = await request('parameters/refresh', { name: param.name });
      setData((d) => d && { ...d, parameters: { ...d.parameters, [p.name]: p } });
      setDraft('');
      setNotice('Controller returned ' + p.name + ' = ' + exact(p.value));
    });
  const save = () =>
    run('Checking change…', async () => {
      const input = draft.trim();
      if (!param || !editable || !/^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/i.test(input))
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
            (trusted ? 'Write to ' : 'Trust for this connection and write to ') + id + '?',
            param.name +
              '   ' +
              displayValue(choice, change.previous) +
              ' → ' +
              displayValue(choice, change.value),
            change.rebootRequired || choice?.reboot ? 'Requires reboot' : '',
            change.safetyCritical ? 'Safety-critical parameter' : '',
            !meta ? 'No controller-supplied limits. Check the firmware limits before writing.' : '',
          ]
            .filter(Boolean)
            .join('\n'),
        )
      )
        return;
      if (!trusted) {
        const latest = await request('setup');
        if (
          latest.vehicle.firstSeenAtMs !== data?.vehicle.firstSeenAtMs ||
          latest.vehicle.identity.vehicleKey !== id ||
          latest.vehicle.armed !== false ||
          latest.vehicle.connectionStatus !== 'connected' ||
          latest.vehicle.heartbeatAgeMs >= 3000
        )
          throw Error('Controller changed or unavailable. Refresh and review again.');
        await request('trust', { trusted: true });
        await onRefresh();
      }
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
          {!category && (
            <small>
              {id} · {data?.vehicle.identity.firmwareFamily} · {params.length} parameters ·{' '}
              {data?.indexed ? 'Complete snapshot' : 'Not synced'}
            </small>
          )}
        </div>
        <div className="param-actions">
          {!category && (
            <details className="param-tools">
              <summary className="btn-ghost">Tools ▾</summary>
              <div>
                {!category && data?.vehicle.identity.firmwareFamily === 'px4' && (
                  <button
                    disabled={!canApply || !!review || !!Object.keys(pending).length}
                    className="btn-ghost"
                    onClick={() =>
                      run('Reading PX4 metadata via MAVFTP…', async () => {
                        const r = await request('parameters/component-json', {
                          auth,
                          onboard: true,
                          firstSeenAtMs: data.vehicle.firstSeenAtMs,
                        });
                        setData(await request('setup'));
                        setNotice(r.matched + ' matching PX4 parameters. Metadata loaded from this controller.');
                      })
                    }
                  >
                    Read onboard metadata
                  </button>
                )}
                {!category && data?.vehicle.identity.firmwareFamily === 'ardupilot' && (
                  <button
                    className="btn-ghost"
                    disabled={
                      !canApply ||
                      data.vehicle.identity.firmwareVersion?.releaseType !== 'official' ||
                      !!review ||
                      !!Object.keys(pending).length
                    }
                    onClick={() =>
                      run('Checking firmware catalog…', async () => {
                        if (
                          !confirm(
                            'Load exact release metadata from autotest.ardupilot.org for ' +
                              id +
                              '? This updates parameter choices and validation for this session.',
                          )
                        )
                          return;
                        const r = await request('parameters/matching-catalog', {
                          auth,
                          firstSeenAtMs: data.vehicle.firstSeenAtMs,
                        });
                        setData(await request('setup'));
                        setReference(null);
                        setNotice(r.family + ' ' + r.release + ' · ' + r.loaded + ' catalog entries loaded');
                      })
                    }
                  >
                    Load matching metadata
                  </button>
                )}
                {!category && data?.vehicle.identity.firmwareFamily === 'ardupilot' && (
                  <button className="btn-ghost" disabled={!!busy} onClick={loadReference}>
                    Release reference{reference ? ' ' + reference.release : ''}
                  </button>
                )}
                {!category && (
                  <label className="btn-ghost" style={{ cursor: 'pointer' }}>
                    Import .param / XML / JSON / XZ
                    <input
                      hidden
                      type="file"
                      disabled={!!busy || !data?.indexed}
                      accept=".param,.params,.txt,.xml,.json,.xz"
                      onChange={importFile}
                    />
                  </label>
                )}
              </div>
            </details>
          )}
          {category && (
            <button className="btn-ghost" onClick={openParameters}>
              Parameters
            </button>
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
          {!category && (
            <button className="btn-ghost" disabled={!!busy || !data?.indexed} onClick={download}>
              <Download size={14} />
              Export
            </button>
          )}
          {!category && (
            <button
              className="btn-ghost"
              disabled={!!busy || !trusted || !disarmed}
              onClick={() => {
                setResetOpen((o) => !o);
                setResetConfirm('');
              }}
            >
              Reset to defaults
            </button>
          )}
          {(!category || !data?.indexed) && (
            <button className="btn-primary" disabled={!!busy} onClick={sync}>
              <RefreshCw size={14} />
              Sync Parameters
            </button>
          )}
        </div>
      </header>
      {resetOpen && !category && (
        <section className="param-reset" aria-label="Reset parameters to defaults">
          <p>
            Sends MAV_CMD_PREFLIGHT_STORAGE with reset-to-factory-defaults. ArduPilot erases all parameters, including
            calibration; PX4 resets configuration parameters to their defaults. The controller must stay disarmed and
            rebooted afterwards.
          </p>
          <label>
            Type RESET to confirm{' '}
            <input value={resetConfirm} onChange={(e) => setResetConfirm(e.target.value)} disabled={!!busy} />
          </label>
          <div className="param-actions">
            <button
              className="btn-primary"
              disabled={!!busy || resetConfirm !== 'RESET' || !trusted || !disarmed}
              onClick={() =>
                run('Resetting parameters…', async () => {
                  const result = await request('parameters/reset-defaults', { auth, confirm: resetConfirm });
                  setNotice(String(result.note ?? 'Parameters reset to firmware defaults. Reboot the controller.'));
                  setResetOpen(false);
                  setResetConfirm('');
                })
              }
            >
              Reset to firmware defaults
            </button>
            <button
              className="btn-ghost"
              disabled={!!busy}
              onClick={() => {
                setResetOpen(false);
                setResetConfirm('');
              }}
            >
              Cancel
            </button>
          </div>
        </section>
      )}
      {!category && (
        <nav aria-label="Parameter views">
          {views.map(([label, Icon], i) => (
            <button key={label} disabled={!!busy} aria-pressed={view === i} onClick={() => open(i)}>
              <Icon size={15} />
              {label}
            </button>
          ))}
        </nav>
      )}
      <div role="status" className={error ? 'param-error' : ''}>
        {busy || error || notice || (category && !trusted ? 'Trust is required for batch changes.' : '')}
      </div>
      {data && category && !review && (
        <>
          {category?.id === 'airframe' && data?.vehicle.identity.firmwareFamily === 'px4' && (
            <Px4FramePicker
              key={id + data.vehicle.firstSeenAtMs}
              id={id}
              parameters={data.parameters}
              enabled={canApply && !review}
              apply={(body: unknown) =>
                run('Reviewing PX4 settings…', async () => preview(await request('setup/preview', body)))
              }
            />
          )}
          {category?.id === 'airframe' && copter(data?.vehicle.identity) && (
            <FramePicker
              parameters={data.parameters}
              enabled={canApply}
              apply={(body?: unknown) =>
                run('Previewing…', async () => preview(await request('setup/preview', body)))
              }
            />
          )}
          <SetupFields
            section={category.id}
            parameters={data.parameters}
            choices={choices}
            enabled={canApply}
            review={(values: Fields) =>
              run('Checking settings…', async () => preview(await request('settings/preview', { values })))
            }
          />
        </>
      )}
      {data && view === 0 && !review && category?.id === 'airframe' && (
        <AircraftSettings
          key={id + ':' + data.vehicle.firstSeenAtMs + ':' + data.total}
          id={id}
          session={data.vehicle.firstSeenAtMs}
          enabled={canApply}
          preview={preview}
        />
      )}
      {data && view === 0 && !review && ['motors', 'outputs'].includes(category?.id) && (
        <MotorMapper id={id} data={data} enabled={canApply} review={preview} />
      )}
      {data && view === 0 && !review && category?.id === 'autotune' && (
        <AutoTuneReview
          data={data}
          canApply={canApply}
          review={async (values: Fields) => preview(await request('settings/preview', { values }))}
          key={id + ':' + data.vehicle.firstSeenAtMs}
          id={id}
          run={run}
          disabled={!!busy || !disarmed || data.sessions.some((s) => s.endedAtMs === null)}
          setData={setData}
        />
      )}
      {data && view === 0 && !review && category?.id === 'pid' && (
        <TuningLab
          key={id}
          id={id}
          params={params}
          busy={!!busy}
          review={(values: Fields) =>
            run('Checking gains…', async () => preview(await request('settings/preview', { values })))
          }
        />
      )}
      {data && view === 0 && !review && category?.id === 'firmwareSetup' && (
        <FirmwareSetup
          data={data}
          busy={!!busy}
          review={(values: () => Fields) =>
            run('Checking firmware settings…', async () =>
              preview(await request('settings/preview', { values: values() })),
            )
          }
        />
      )}
      {data &&
        view === 0 &&
        !review &&
        data.vehicle.identity.firmwareFamily === 'px4' &&
        ['motors', 'outputs', 'airframe', 'firmwareSetup'].includes(category?.id) && (
          <Geometry
            data={data}
            review={(make: any, geometry: any) =>
              run('Checking actuator settings…', async () =>
                preview(
                  await request(
                    geometry ? 'setup/preview' : 'settings/preview',
                    geometry ? make() : { values: make() },
                  ),
                ),
              )
            }
          />
        )}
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
          {review.resetsDefaults && (
            <p role="alert">
              PX4 will reset configuration defaults on restart. Verify airframe, motor mapping and calibration
              before use.
            </p>
          )}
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
              {review.changes.map((c: any) => (
                <tr key={c.name}>
                  <td>{c.name}</td>
                  <td>{displayValue(choices[c.name], c.previous)}</td>
                  <td>{displayValue(choices[c.name], c.value)}</td>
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
        !category &&
        view === 0 && (
          <>
            <div className="param-actions">
              <label className="search-box">
                <Search size={15} />
                <input
                  aria-label="Search parameters"
                  placeholder="Search names, labels, units or descriptions"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setPage(0);
                    select('');
                  }}
                />
              </label>
              <button
                className="btn-ghost"
                onClick={() => {
                  setQuery('');
                  setGroup('');
                  setGroupQuery('');
                  setDifferent(false);
                  setPage(0);
                  select('');
                }}
              >
                Clear
              </button>
              <select
                className="site-select group-picker"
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
              <div className="group-rail" aria-label="Parameter groups">
                <input
                  className="site-select"
                  type="search"
                  placeholder="Filter groups"
                  aria-label="Filter parameter groups"
                  value={groupQuery}
                  onChange={(e) => setGroupQuery(e.target.value)}
                />
                {[
                  { id: '', names: params },
                  ...(data?.groups ?? []).filter(
                    (g) =>
                      g.names.length &&
                      (g.id === group || g.id.toLowerCase().includes(groupQuery.trim().toLowerCase())),
                  ),
                ].map((g) => (
                  <button
                    key={g.id}
                    aria-pressed={group === g.id}
                    onClick={() => {
                      setGroup(g.id);
                      setPage(0);
                      select('');
                    }}
                  >
                    {g.id.toUpperCase() || 'All'} <small>{g.names.length}</small>
                  </button>
                ))}
              </div>
              <section className="param-list">
                <div className="param-scroll" key={page + group + query}>
                  <table>
                    <thead>
                      <tr>
                        <th>Name</th>
                        <th>Value</th>
                        <th>Unit</th>
                        <th>Description</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((p) => (
                        <tr key={p.name} aria-selected={p.name === param?.name} onClick={() => select(p.name)}>
                          <td>
                            <button onClick={() => select(p.name)}>{p.name}</button>
                          </td>
                          <td>
                            {displayValue(choices[p.name], p.value)}
                            {Object.hasOwn(pending, p.name) && (
                              <small> → {displayValue(choices[p.name], pending[p.name])}</small>
                            )}
                          </td>
                          <td>{p.metadata?.units || '—'}</td>
                          <td className="param-description" title={p.metadata?.description}>
                            {choices[p.name]?.title || p.metadata?.description || '—'}
                          </td>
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
                    {displayValue(choice, param.value)} {meta?.units}
                  </output>
                  <p>
                    {choice?.title && <strong>{choice.title} </strong>}
                    {meta?.description || (choice?.title ? '' : 'No description supplied by the backend.')}
                  </p>
                  {reference && (
                    <div className="tools">
                      <strong>
                        Reference only · {reference.family} {reference.release}
                      </strong>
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
                      ? 'Confirm trust with your first write'
                      : !disarmed
                        ? 'Waiting for disarmed telemetry'
                        : choice?.readOnly
                          ? 'Read only'
                          : data?.indexed
                            ? 'Review changes before writing'
                            : 'Complete a full sync to edit'}
                  </small>
                  {!!options.length && (
                    <label className="param-choice">
                      {bits.length ? 'Preset' : 'Choose value'}
                      <select
                        aria-label="Choose value"
                        disabled={!editable}
                        value={matchedOption?.[0] ?? selectedValue}
                        onChange={(e) => setDraft(e.target.value)}
                      >
                        {!matchedOption && (
                          <option disabled value={selectedValue}>
                            {bits.length ? 'Custom mask' : 'Unlisted value'} ({selectedValue})
                          </option>
                        )}
                        {options.map(([code, label]: any[]) => (
                          <option key={code} disabled={/\bremoved\b/i.test(label)} value={code}>
                            {label} ({code})
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  {!!bits.length && (
                    <fieldset className="param-flags" disabled={!editable}>
                      <legend>Enabled options · {selectedValue}</legend>
                      {bits.map(([index, label]: any[]) => (
                        <label key={index}>
                          <input
                            type="checkbox"
                            checked={!!(Number(selectedValue) & (1 << Number(index)))}
                            onChange={() => setDraft(String(toggleFlag(selectedValue, +index, param.wireType)))}
                          />
                          {label}
                        </label>
                      ))}
                    </fieldset>
                  )}
                  {!!(bits.length || options.length) && (
                    <button className="btn-ghost" aria-expanded={raw} onClick={() => setRaw(!raw)}>
                      {raw ? 'Hide numeric input' : 'Advanced numeric input'}
                    </button>
                  )}
                  {meta?.defaultValue != null && (
                    <button
                      className="btn-ghost"
                      disabled={!editable}
                      onClick={() => setDraft(String(meta.defaultValue))}
                    >
                      Use default
                    </button>
                  )}
                  {(raw || (!options.length && !bits.length)) && (
                    <input
                      aria-label="New parameter value"
                      disabled={!editable}
                      value={draft}
                      placeholder={exact(param.value)}
                      onChange={(e) => setDraft(e.target.value)}
                    />
                  )}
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
      {!review && view === 3 && (
        <section className="param-scroll">
          <p>
            Hierarchical tree generated from parameter name prefixes. Selecting a parameter opens it in
            the list editor with its current value, choices and history intact.
          </p>
          {renderParamTree(buildParameterTree(params), (name) => {
            setQuery(name);
            setPage(0);
            select(name);
            setView(0);
          })}
        </section>
      )}
      {!review && view === 4 && (() => {
        const family = data?.vehicle.identity.firmwareFamily ?? 'unknown';
        const familyCollections = collectionsForFamily(favouriteCollections, family);
        const activeCollection =
          familyCollections.find((c) => c.id === targetCollectionId) ?? familyCollections[0];
        return (
          <section className="param-scroll">
            <p>
              Favourite collections are scoped to the connected firmware family ({family}); collections
              for other families are quarantined on import and never mixed in.
            </p>
            <div className="param-actions">
              <input
                aria-label="New collection name"
                placeholder="New collection name"
                value={newCollectionName}
                onChange={(e) => setNewCollectionName(e.target.value)}
              />
              <button
                className="btn-ghost"
                disabled={!!busy || !newCollectionName.trim()}
                onClick={() => {
                  const idVal = 'fav-' + family + '-' + Date.now();
                  const next = [
                    ...favouriteCollections,
                    createCollection({ id: idVal, name: newCollectionName.trim(), family, paramNames: [] }),
                  ];
                  persistFavourites(next);
                  setTargetCollectionId(idVal);
                  setNewCollectionName('');
                  setNotice('Created collection.');
                }}
              >
                Create collection
              </button>
              {familyCollections.length > 0 && (
                <select
                  aria-label="Target favourite collection"
                  value={activeCollection?.id ?? ''}
                  onChange={(e) => setTargetCollectionId(e.target.value)}
                >
                  {familyCollections.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              )}
              <button
                className="btn-primary"
                disabled={!!busy || !param}
                onClick={() => {
                  let collections = favouriteCollections;
                  let target = activeCollection;
                  if (!target) {
                    const idVal = 'fav-' + family + '-' + Date.now();
                    target = createCollection({ id: idVal, name: 'Favourites', family, paramNames: [] });
                    collections = [...collections, target];
                    setTargetCollectionId(idVal);
                  }
                  persistFavourites(addToCollection(collections, target.id, param!.name));
                  setNotice(param!.name + ' added to ' + target.name + '.');
                }}
              >
                Add {param?.name ?? 'selected parameter'} to {activeCollection?.name ?? 'favourites'}
              </button>
              {familyCollections.length > 0 && (
                <button
                  className="btn-ghost"
                  onClick={() =>
                    saveBytes(
                      'favourites-' + family + '.json',
                      new TextEncoder().encode(exportCollections(familyCollections)),
                    )
                  }
                >
                  Export all ({family})
                </button>
              )}
              <label className="btn-ghost" style={{ cursor: 'pointer' }}>
                Import JSON
                <input
                  hidden
                  type="file"
                  accept=".json"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (!file) return;
                    const result = importCollections(await file.text(), { expectedFamily: family });
                    if (result.imported.length) {
                      const existingIds = new Set(favouriteCollections.map((c) => c.id));
                      const merged = [
                        ...favouriteCollections,
                        ...result.imported.map((c) =>
                          existingIds.has(c.id) ? { ...c, id: c.id + '-' + Date.now() } : c,
                        ),
                      ];
                      persistFavourites(merged);
                    }
                    setImportNote(
                      `Imported ${result.imported.length}, quarantined ${result.quarantined.length} (different firmware family), rejected ${result.rejected.length}.`,
                    );
                  }}
                />
              </label>
            </div>
            {importNote && <p role="status">{importNote}</p>}
            {familyCollections.map((c) => (
              <div key={c.id} className="tools" style={{ marginTop: 12 }}>
                <div className="param-actions">
                  {renamingId === c.id ? (
                    <>
                      <input
                        aria-label={'Rename ' + c.name}
                        value={renameDraft}
                        onChange={(e) => setRenameDraft(e.target.value)}
                      />
                      <button
                        className="btn-primary"
                        disabled={!renameDraft.trim()}
                        onClick={() => {
                          persistFavourites(renameCollection(favouriteCollections, c.id, renameDraft));
                          setRenamingId(null);
                          setRenameDraft('');
                        }}
                      >
                        Save name
                      </button>
                      <button className="btn-ghost" onClick={() => setRenamingId(null)}>
                        Cancel
                      </button>
                    </>
                  ) : (
                    <>
                      <h3>
                        {c.name} ({c.paramNames.length})
                      </h3>
                      <button
                        className="btn-ghost"
                        onClick={() => {
                          setRenamingId(c.id);
                          setRenameDraft(c.name);
                        }}
                      >
                        Rename
                      </button>
                    </>
                  )}
                  <button
                    className="btn-ghost"
                    onClick={() =>
                      saveBytes(
                        c.name.replaceAll(' ', '_') + '.json',
                        new TextEncoder().encode(exportCollections([c])),
                      )
                    }
                  >
                    Export
                  </button>
                  <button
                    className="btn-ghost"
                    onClick={() => {
                      if (!confirm('Delete favourite collection "' + c.name + '"?')) return;
                      persistFavourites(deleteCollection(favouriteCollections, c.id));
                      if (targetCollectionId === c.id) setTargetCollectionId('');
                    }}
                  >
                    Delete
                  </button>
                </div>
                {c.paramNames.length === 0 ? (
                  <p>No parameters in this collection yet.</p>
                ) : (
                  <ol>
                    {c.paramNames.map((name, idx) => (
                      <li key={name} className="param-actions">
                        <button
                          onClick={() => {
                            setQuery(name);
                            setPage(0);
                            select(name);
                            setView(0);
                          }}
                        >
                          {name}
                        </button>
                        <button
                          className="btn-ghost"
                          aria-label={'Move ' + name + ' up'}
                          disabled={idx === 0}
                          onClick={() =>
                            persistFavourites(moveInCollection(favouriteCollections, c.id, name, idx - 1))
                          }
                        >
                          ↑
                        </button>
                        <button
                          className="btn-ghost"
                          aria-label={'Move ' + name + ' down'}
                          disabled={idx === c.paramNames.length - 1}
                          onClick={() =>
                            persistFavourites(moveInCollection(favouriteCollections, c.id, name, idx + 1))
                          }
                        >
                          ↓
                        </button>
                        <button
                          className="btn-ghost"
                          aria-label={'Remove ' + name}
                          onClick={() =>
                            persistFavourites(removeFromCollection(favouriteCollections, c.id, name))
                          }
                        >
                          ×
                        </button>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            ))}
          </section>
        );
      })()}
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
                      changes.filter((c: any) => c.status === 'changed').map((c: any) => [c.name, c.valueA]),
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
              <button
                className="btn-primary"
                disabled={!!busy || !data?.indexed}
                onClick={() =>
                  run('Previewing guided restore…', async () => {
                    const plan = await request('parameters/restore-preview', { backupId: b.backupId, ...(b.installSessionId ? { installSessionId: b.installSessionId } : {}) });
                    setRestorePlan(plan);
                    setRestoreReport(null);
                    setRestoreConfirmed(false);
                    setRestoreSelected(
                      (plan.entries as Fields[]).filter((e) => e.status === 'restorable').map((e) => String(e.name)),
                    );
                  })
                }
              >
                Guided restore
              </button>
            </footer>
          ))}
          {!backups.length && !busy && <p>No backups yet.</p>}
          {restorePlan && (
            <>
              <p>
                Guided restore preview · Backup firmware: {exact(restorePlan.backupFirmwareVersion)} (
                {exact(restorePlan.backupFamily)}) · Current firmware: {exact(restorePlan.currentFirmwareVersion)} (
                {exact(restorePlan.currentFamily)})
              </p>
              <p role={restorePlan.compatible && restorePlan.boardIdentityStatus !== 'unverified' ? 'status' : 'alert'}>
                {restorePlan.compatible ? 'Backup is compatible with current firmware.' : 'Backup is not fully compatible.'}{' '}
                {exact(restorePlan.note)}
              </p>
              {restorePlan.boardIdentityStatus === 'unverified' && (
                <p role="alert">
                  Hardware board identity unverified:{' '}
                  {((restorePlan.boardIdentityWarnings as string[]) ?? []).join('; ') ||
                    'Live telemetry did not report the board ID recorded in this backup.'}
                </p>
              )}
              <details className="tools">
                <summary>
                  Migration review ({migrationSummary.total} rows · rename {migrationSummary.rename} · removed{' '}
                  {migrationSummary.removed} · unit-changed {migrationSummary['unit-changed']} · uncertain{' '}
                  {migrationSummary.uncertain})
                </summary>
                <p>
                  Uncertain, removed, renamed, unit-changed, and identity-sensitive rows require manual review and
                  are never auto-applied.
                </p>
                <label>
                  Optional rename / unit-change rules (JSON)
                  <textarea
                    rows={3}
                    placeholder='{"renames":{"OLD_PARAM":"NEW_PARAM"},"unitChanges":{"PARAM":{"fromUnit":"deg","toUnit":"rad","conversionFactor":0.017453}}}'
                    value={migrationRulesText}
                    onChange={(ev) => {
                      const text = ev.target.value;
                      setMigrationRulesText(text);
                      if (!text.trim()) {
                        setMigrationRulesError('');
                        return;
                      }
                      try {
                        JSON.parse(text);
                        setMigrationRulesError('');
                      } catch {
                        setMigrationRulesError('Invalid JSON rules.');
                      }
                    }}
                  />
                </label>
                {migrationRulesError && <p role="alert">{migrationRulesError}</p>}
                {migrationPreviewRows.some((r) => r.requiresApproval) ? (
                  <table>
                    <thead>
                      <tr>
                        <th>Parameter</th>
                        <th>Action</th>
                        <th>Backup</th>
                        <th>Current</th>
                        <th>Target</th>
                        <th>Detail</th>
                      </tr>
                    </thead>
                    <tbody>
                      {migrationPreviewRows
                        .filter((r) => r.requiresApproval)
                        .map((r) => (
                          <tr key={r.name + ':' + r.action}>
                            <td>{r.name}</td>
                            <td>{r.action}</td>
                            <td>{exact(r.previousValue)}</td>
                            <td>{exact(r.currentValue)}</td>
                            <td>{exact(r.targetName)}</td>
                            <td>{r.detail}</td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                ) : (
                  <p>No migration rows requiring extra approval.</p>
                )}
              </details>
              <p>
                Restorable: {exact((restorePlan.counts as Fields)?.restorable)} · Unchanged:{' '}
                {exact((restorePlan.counts as Fields)?.unchanged)} · Excluded:{' '}
                {exact((restorePlan.counts as Fields)?.excluded)} · Missing in current firmware:{' '}
                {exact((restorePlan.counts as Fields)?.['missing-in-current'])}
              </p>
              {((restorePlan.excluded as Fields[]) ?? []).length > 0 && (
                <p>
                  Excluded (never written):{' '}
                  {((restorePlan.excluded as Fields[]) ?? [])
                    .map((e) => `${e.name} (${e.category}${e.reason ? ': ' + e.reason : ''})`)
                    .join('; ')}
                </p>
              )}
              <table>
                <thead>
                  <tr>
                    <th>Restore</th>
                    <th>Parameter</th>
                    <th>Category</th>
                    <th>Backup value</th>
                    <th>Current value</th>
                  </tr>
                </thead>
                <tbody>
                  {((restorePlan.entries as Fields[]) ?? [])
                    .filter((e) => e.status === 'restorable')
                    .map((e) => (
                      <tr key={String(e.name)}>
                        <td>
                          <input
                            type="checkbox"
                            checked={restoreSelected.includes(String(e.name))}
                            onChange={(ev) =>
                              setRestoreSelected((sel) =>
                                ev.target.checked
                                  ? [...sel, String(e.name)]
                                  : sel.filter((n) => n !== String(e.name)),
                              )
                            }
                          />
                        </td>
                        <td>{exact(e.name)}</td>
                        <td>{exact(e.category)}</td>
                        <td>{exact(e.backupValue)}</td>
                        <td>{exact(e.currentValue)}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
              <label className="fw-check">
                <input
                  type="checkbox"
                  checked={restoreConfirmed}
                  onChange={(ev) => setRestoreConfirmed(ev.target.checked)}
                />
                I reviewed the selected parameters. A safety backup is created first and every written value is
                read-back verified. Calibration, actuator, safety, identity and incompatible parameters are excluded.
              </label>
              <button
                className="btn-primary"
                disabled={!canApply || !!busy || !restoreConfirmed || !restoreSelected.length}
                onClick={() =>
                  run('Restoring parameters…', async () => {
                    const report = await request('parameters/restore-apply', {
                      backupId: restorePlan.backupId,
                      selectedNames: restoreSelected,
                      revision: restorePlan.revision,
                      auth,
                    });
                    setRestoreReport(report);
                    setData(await request('setup'));
                    setNotice(
                      report.complete
                        ? `Restored ${report.counts.restored} parameters, each read-back verified.`
                        : `Restore finished with ${report.counts.failed} failure(s). See the report below.`,
                    );
                  })
                }
              >
                Apply guided restore ({restoreSelected.length} selected)
              </button>
            </>
          )}
          {restoreReport && (
            <>
              <p role={restoreReport.complete ? 'status' : 'alert'}>
                Restoration report: {restoreReport.complete ? 'complete' : 'incomplete'} · Restored{' '}
                {exact((restoreReport.counts as Fields)?.restored)} · Failed {exact((restoreReport.counts as Fields)?.failed)}{' '}
                · Excluded {exact((restoreReport.counts as Fields)?.skippedExcluded)} · Missing{' '}
                {exact((restoreReport.counts as Fields)?.skippedMissing)} · Safety backup {exact(restoreReport.safetyBackupId)}
              </p>
              {(((restoreReport.entries as Fields[]) ?? []).filter((e) => e.status === 'failed')).map((e) => (
                <p key={String(e.name)} role="alert">
                  Failed: {exact(e.name)} — {exact(e.error)}
                </p>
              ))}
            </>
          )}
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
                  {comparison.changes.map((c: any) => (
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
