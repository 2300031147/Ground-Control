import type { Fields } from '../contracts.ts';
import React, { useState } from 'react';
export { auth, station, vehicle, endpoint } from '../api/operations.ts';
export { base64, download } from '../api/browserFiles.ts';
export { useRead } from '../api/useRead.ts';
export const fmt = (v: unknown, d = 2) => (typeof v === 'number' && Number.isFinite(v) ? v.toFixed(d) : '—');

import './tools.css';
export function useTask() {
  const [busy, setBusy] = useState(false),
    [result, setResult] = useState<unknown>(),
    [error, setError] = useState('');
  const run = async (fn: () => unknown) => {
    if (busy) return;
    setBusy(true);
    setError('');
    setResult(undefined);
    try {
      const data = await fn();
      if (data && typeof data === 'object' && 'accepted' in data && data.accepted === false)
        throw Error(
          ('message' in data && String(data.message)) ||
            ('resultName' in data && String(data.resultName)) ||
            'Controller rejected request',
        );
      setResult(data);
    } catch (cause) {
      const e = cause instanceof Error ? cause : new Error(String(cause));

      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const feedback = (
    <>
      {busy && <p role="status">Working…</p>}
      {error && <p role="alert">{error}</p>}
      {result != null && <pre>{typeof result === 'string' ? result : JSON.stringify(result, null, 2)}</pre>}
    </>
  );
  return { run, busy, feedback, result };
}
interface FieldsProps {
  values: Fields;
  change: any;
  options?: Fields;
  titles?: any;
}

export function Fields({ values, change, options = {}, titles = {} }: FieldsProps) {
  return (
    <div className="tool-grid">
      {Object.entries(values).map(([k, v]) => {
        const set = (x: number | string | boolean) => change({ ...values, [k]: x });
        return (
          <label key={k}>
            {titles[k] || k.replace(/([A-Z])/g, ' $1')}
            {options[k] ? (
              <select
                value={v}
                onChange={(e) => set(typeof v === 'number' ? Number(e.target.value) : e.target.value)}
              >
                {options[k].map((x: number) => (
                  <option key={x} value={x}>
                    {x}
                  </option>
                ))}
              </select>
            ) : typeof v === 'boolean' ? (
              <input type="checkbox" checked={v} onChange={(e) => set(e.target.checked)} />
            ) : (
              <input
                type={typeof v === 'number' ? 'number' : k === 'password' ? 'password' : 'text'}
                step="any"
                value={Number.isNaN(v) ? '' : v}
                onChange={(e) => set(typeof v === 'number' ? e.target.valueAsNumber : e.target.value)}
              />
            )}
          </label>
        );
      })}
    </div>
  );
}
export function Section({ title, children }: { title?: string; children: React.ReactNode }) {
  return (
    <section className="tool-card">
      {title && <h3>{title}</h3>}
      {children}
    </section>
  );
}
export function ToolPage({
  title,
  tabs,
  children,
}: {
  title: string;
  tabs: Record<string, string>;
  children: (tab: string) => React.ReactNode;
}) {
  const [tab, set] = useState(Object.keys(tabs)[0]);
  return (
    <div className="cal-dashboard">
      <aside className="cal-sidebar">
        <h1>{title}</h1>
        <div className="cal-nav-list">
          {Object.entries(tabs).map(([id, label]) => (
            <button key={id} className={'cal-nav-item ' + (tab === id ? 'active' : '')} onClick={() => set(id)}>
              {label}
            </button>
          ))}
        </div>
      </aside>
      <main className="cal-workspace tools" key={tab}>
        <h2>{tabs[tab!]}</h2>
        {children(tab!)}
      </main>
    </div>
  );
}
