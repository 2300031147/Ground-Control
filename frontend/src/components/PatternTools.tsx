import type { Fields } from '../contracts.ts';
import React, { useState } from 'react';
import { Fields as FieldEditor, fmt } from './Tools.tsx';

const storageKey = 'aerovhyn.patterns.v1';
function readPresets() {
  try {
    const list = JSON.parse(localStorage.getItem(storageKey) || '[]');
    return list.filter(
      (p: any) =>
        typeof p?.name === 'string' &&
        ['survey', 'corridor', 'structure', 'landing'].includes(p.shape) &&
        p.options &&
        p.camera,
    );
  } catch {
    return [];
  }
}
interface PatternToolsProps {
  shape: any;
  options: Fields;
  load: any;
  camera: any;
  adjust: any;
}

export function PatternTools({ shape, options, load, camera, adjust }: PatternToolsProps) {
  const [presets, set] = useState(readPresets);
  const [name, rename] = useState(''),
    [error, report] = useState('');
  function save(next: any) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
      set(next);
      report('');
    } catch {
      report('Could not save browser presets.');
    }
  }
  const {
    sensorWidthMm: w,
    sensorHeightMm: h,
    focalLengthMm: f,
    imageWidthPx: px,
    sideOverlapPct: side,
    frontOverlapPct: front,
  } = camera;
  const valid =
    [w, h, f, px, options.altitudeM, options.speedMps].every((v) => Number.isFinite(v) && v > 0) &&
    side >= 0 &&
    side < 100 &&
    front >= 0 &&
    front < 100;
  const scale = options.altitudeM / f;
  const spacing = w * scale * (1 - side / 100),
    trigger = h * scale * (1 - front / 100);
  return (
    <>
      {['survey', 'corridor'].includes(shape) && (
        <details>
          <summary>Camera footprint &amp; overlap</summary>
          <p>
            Estimate for a downward camera over flat ground. Altitude is assumed to be height above ground. Trigger
            intervals are estimates only.
          </p>
          <FieldEditor values={camera} change={adjust} />
          {valid && (
            <>
              <p>
                Ground resolution {fmt((100 * w * scale) / px)} cm/px · photo every {fmt(trigger)} m or{' '}
                {fmt(trigger / options.speedMps)} s
              </p>
              <button
                disabled={spacing < 0.1 || spacing > 10000}
                onClick={() => load(shape, { ...options, spacingM: spacing })}
              >
                Use {fmt(spacing)} m line spacing
              </button>
            </>
          )}
        </details>
      )}
      <details>
        <summary>Pattern presets · {presets.length}</summary>
        <p>Stores geometry, speed and camera settings locally on this browser. Coordinates are excluded.</p>
        <input placeholder="Preset name" maxLength={60} value={name} onChange={(e) => rename(e.target.value)} />
        <button
          disabled={!name.trim() || !Object.values(options).every(Number.isFinite)}
          onClick={() => {
            const key = name.trim();
            if (presets.some((p: any) => p.name === key) && !confirm('Replace ' + key + '?')) return;
            save([...presets.filter((p: any) => p.name !== key), { name: key, shape, options, camera }]);
          }}
        >
          Save preset
        </button>
        {presets.map((p: any) => (
          <div className="tool-row" key={p.name}>
            <button
              onClick={() => {
                rename(p.name);
                adjust(Object.fromEntries(Object.keys(camera).map((k) => [k, p.camera[k] ?? NaN])));
                load(p.shape, p.options);
              }}
            >
              {p.name} · {p.shape}
            </button>
            <button
              onClick={() => {
                if (confirm('Delete ' + p.name + '?')) save(presets.filter((x: any) => x !== p));
              }}
            >
              Delete
            </button>
          </div>
        ))}
        {error && <p role="alert">{error}</p>}
      </details>
    </>
  );
}
