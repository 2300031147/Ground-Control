import React, { useState, useEffect } from 'react';
import { apiFetch, vehicleRequest } from '../api/gcsClient.js';
import './tools.css';
export const auth = { authorized: true, actor: 'operator' };
export const station = (path, body) =>
  apiFetch('/api/' + path, body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) });
export const vehicle = (id, path, body) => vehicleRequest(id, path, body);
export const fmt = (v, d = 2) => (Number.isFinite(v) ? v.toFixed(d) : '—');
export function download(name, content, binary = false) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(
    new Blob([binary ? Uint8Array.from(atob(content), (c) => c.charCodeAt(0)) : content]),
  );
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
export function base64(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result.split(',')[1]);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}
export function useTask() {
  const [busy, setBusy] = useState(false),
    [result, setResult] = useState(),
    [error, setError] = useState('');
  const run = async (fn) => {
    if (busy) return;
    setBusy(true);
    setError('');
    setResult(undefined);
    try {
      const data = await fn();
      if (data?.accepted === false) throw Error(data.message || data.resultName || 'Controller rejected request');
      setResult(data);
    } catch (e) {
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
export function useRead(path, interval = 0) {
  const [state, set] = useState({});
  useEffect(() => {
    if (!path) return;
    let dead = false,
      timer;
    async function read() {
      try {
        const data = await station(path);
        if (!dead) set({ path, data });
      } catch (e) {
        if (!dead) set({ path, error: e.message });
      }
      if (!dead && interval) timer = setTimeout(read, interval);
    }
    read();
    return () => {
      dead = true;
      clearTimeout(timer);
    };
  }, [path, interval]);
  return state.path === path ? state : {};
}
export const endpoint = (id, p) => (id ? 'vehicles/' + encodeURIComponent(id) + '/' + p : null);
export function Fields({ values, change, options = {}, titles = {} }) {
  return (
    <div className="tool-grid">
      {Object.entries(values).map(([k, v]) => {
        const set = (x) => change({ ...values, [k]: x });
        return (
          <label key={k}>
            {titles[k] || k.replace(/([A-Z])/g, ' $1')}
            {options[k] ? (
              <select
                value={v}
                onChange={(e) => set(typeof v === 'number' ? Number(e.target.value) : e.target.value)}
              >
                {options[k].map((x) => (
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
export function Section({ title, children }) {
  return (
    <section className="tool-card">
      {title && <h3>{title}</h3>}
      {children}
    </section>
  );
}
export function ToolPage({ title, tabs, children }) {
  const [tab, set] = useState(Object.keys(tabs)[0]);
  return (
    <div className="cal-dashboard">
      <aside className="cal-sidebar">
        <h3>{title}</h3>
        <div className="cal-nav-list">
          {Object.entries(tabs).map(([id, label]) => (
            <button key={id} className={'cal-nav-item ' + (tab === id ? 'active' : '')} onClick={() => set(id)}>
              {label}
            </button>
          ))}
        </div>
      </aside>
      <main className="cal-workspace tools" key={tab}>
        <h2>{tabs[tab]}</h2>
        {children(tab)}
      </main>
    </div>
  );
}
