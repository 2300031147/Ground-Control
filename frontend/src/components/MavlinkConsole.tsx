import React, { useState, useEffect, useRef } from 'react';
import { auth, vehicle, download } from './Tools.tsx';

export type ConsoleFamily = 'px4' | 'ardupilot';

const LABELS: Record<ConsoleFamily, { title: string; intro: string; waiting: string; receiving: string; file: string }> = {
  px4: {
    title: 'PX4 MAVLink shell (NSH)',
    intro:
      'NSH can change configuration, start motors or reboot the aircraft. Use only on a secured bench with propulsion disconnected. Commands bypass parameter review.',
    waiting: 'Waiting for PX4 shell…',
    receiving: 'Receiving PX4 output',
    file: 'px4-shell.txt',
  },
  ardupilot: {
    title: 'ArduPilot MAVLink shell',
    intro:
      'The ArduPilot console runs the firmware shell over SERIAL_CONTROL and can change configuration, start motors or reboot the aircraft. Use only on a secured bench with propulsion disconnected. Commands bypass parameter review.',
    waiting: 'Waiting for ArduPilot shell…',
    receiving: 'Receiving ArduPilot output',
    file: 'ardupilot-shell.txt',
  },
};

export function MavlinkConsole({ id, ready, family }: { id: string; ready: boolean; family: ConsoleFamily }) {
  const [active, toggle] = useState(false),
    [status, setStatus] = useState('Closed'),
    [text, print] = useState('');
  const [line, edit] = useState(''),
    queue = useRef<string[]>([]),
    screen = useRef<HTMLPreElement | null>(null),
    history = useRef<string[]>([]),
    cursor = useRef(0);
  const labels = LABELS[family];
  function keyboard(e: any) {
    if (!active || !ready || e.metaKey || e.altKey) return;
    const keys: Record<string, string> = {
      Enter: '\n',
      Tab: '\t',
      Backspace: '\x7f',
      Escape: '\x1b',
      ArrowUp: '\x1b[A',
      ArrowDown: '\x1b[B',
      ArrowRight: '\x1b[C',
      ArrowLeft: '\x1b[D',
      Home: '\x01',
      End: '\x05',
      Delete: '\x1b[3~',
    };
    const value =
      e.ctrlKey && /^[a-z]$/i.test(e.key)
        ? String.fromCharCode(e.key.toUpperCase().charCodeAt(0) - 64)
        : (keys[e.key] ?? (e.key.length === 1 ? e.key : ''));
    if (!value || (e.shiftKey && e.key === 'Tab')) return;
    e.preventDefault();
    if (value === '\x03') queue.current = [];
    queue.current.push(value);
  }
  useEffect(() => {
    if (!ready) {
      toggle(false);
      setStatus('Bench access unavailable');
    }
  }, [ready]);
  useEffect(() => {
    if (!active) return;
    let cancelled = false,
      token: string | null,
      timer: ReturnType<typeof setTimeout>;
    queue.current = [];
    const call = (action: any, extra = {}) => vehicle(id, 'console/session', { action, auth, token, ...extra });
    function release() {
      if (token) {
        void call('close').catch(() => {});
        token = null;
      }
    }
    async function pump() {
      try {
        const reply = token
          ? await call('exchange', { input: queue.current.shift() ?? '' })
          : await call('open', { confirmed: true });
        token = reply.token ?? token;
        if (cancelled) {
          release();
          return;
        }
        if (reply.output) {
          setStatus(labels.receiving);
          print((old) =>
            (old + reply.output)
              .replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, '')
              .replace(/[^\n]\x08/g, '')
              .slice(-65536),
          );
        }
        timer = setTimeout(pump, queue.current.length ? 0 : 180);
      } catch (cause) {
        const e = cause instanceof Error ? cause : new Error(String(cause));

        if (!cancelled) {
          setStatus(e.message);
          toggle(false);
        }
      }
    }
    setStatus(labels.waiting);
    pump();
    return () => {
      cancelled = true;
      clearTimeout(timer);
      release();
    };
  }, [active, id]);
  useEffect(() => {
    if (screen.current) screen.current.scrollTop = screen.current.scrollHeight;
  }, [text]);
  function send(key: string) {
    if (!active || !ready) return;
    if (line && key === '\n') {
      history.current = [...history.current.slice(-99), line];
      cursor.current = history.current.length;
    }
    if (key === '\x03') queue.current = [];
    queue.current.push((key === '\x03' ? '' : line) + key);
    edit('');
  }
  return (
    <section className="lab-panel">
      <h3>{labels.title}</h3>
      <p>{labels.intro}</p>
      <button
        disabled={!active && !ready}
        onClick={() => {
          if (active) {
            toggle(false);
            setStatus('Closed');
            return;
          }
          if (
            confirm(
              'Open unrestricted vehicle shell? Confirm propulsion is disconnected and this is a dedicated bench link.',
            )
          ) {
            print('');
            toggle(true);
          }
        }}
      >
        {active ? 'Disconnect shell' : 'Connect shell'}
      </button>{' '}
      <small role="status">{status}</small>
      <p>
        Click the transcript for direct keystrokes. Shift+Tab leaves it. The command field below supports local
        history.
      </p>
      <pre
        tabIndex={active ? 0 : -1}
        onKeyDown={keyboard}
        aria-label="MAVLink terminal"
        ref={screen}
        aria-live="off"
        style={{
          height: 240,
          overflow: 'auto',
          background: '#09111b',
          color: '#a3f6ce',
          whiteSpace: 'pre-wrap',
          padding: 12,
        }}
      >
        {text}
      </pre>
      <fieldset disabled={!active || !ready}>
        <input
          aria-label="Shell command"
          placeholder="Enter shell command"
          style={{ width: '60%' }}
          value={line}
          maxLength={2047}
          onChange={(e) => edit(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              send('\n');
            } else if (e.ctrlKey && /^[a-z]$/i.test(e.key)) {
              e.preventDefault();
              send(String.fromCharCode(e.key.toUpperCase().charCodeAt(0) - 64));
            } else if (['ArrowUp', 'ArrowDown'].includes(e.key)) {
              e.preventDefault();
              cursor.current = Math.max(
                0,
                Math.min(history.current.length, cursor.current + (e.key === 'ArrowUp' ? -1 : 1)),
              );
              edit(history.current[cursor.current] ?? '');
            }
          }}
        />
        <button onClick={() => send('\n')}>Send</button>
        {Object.entries({
          Interrupt: '\x03',
          Tab: '\t',
          Backspace: '\x7f',
          Esc: '\x1b',
          '↑': '\x1b[A',
          '↓': '\x1b[B',
          '←': '\x1b[D',
          '→': '\x1b[C',
        }).map(([label, key]) => (
          <button key={label} onClick={() => send(key)}>
            {label}
          </button>
        ))}
      </fieldset>
      <button onClick={() => print('')}>Clear</button>
      <button onClick={() => download(labels.file, text)}>Save transcript</button>
    </section>
  );
}
