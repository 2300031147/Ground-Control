import React, { useEffect, useState } from 'react';
import { auth, vehicle } from './Tools.tsx';
import { gcsApi } from '../api/gcsClient.ts';
import { gamepadSample, type Mapping, type Range } from '../planning/gamepad.ts';

export function GamepadInput({ id, mapping }: { id: string; mapping: Mapping }) {
  const [index, choose] = useState(0),
    [pads, list] = useState<Gamepad[]>([]);
  const [ranges, setRanges] = useState<Range[]>([]);
  const [capture, calibrate] = useState(false),
    [error, report] = useState('');
  const [live, enable] = useState<{ firstSeen: number; device: string } | null>(null);
  const pad = pads.find((p) => p.index === index);
  useEffect(() => {
    const timer = setInterval(
      () => list(Array.from(navigator.getGamepads?.() ?? []).filter((p): p is Gamepad => !!p?.connected)),
      100,
    );
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    enable(null);
    calibrate(false);
    setRanges([]);
  }, [id, index, pad?.id, mapping]);
  useEffect(() => {
    if (capture && pad)
      setRanges((prev) =>
        pad.axes.map((x, i) => ({
          min: Math.min(prev[i]?.min ?? x, x),
          max: Math.max(prev[i]?.max ?? x, x),
          center: x,
        })),
      );
  }, [capture, pad, pads]);
  useEffect(() => {
    if (!live) return;
    let stopped = false,
      busy = false;
    const stop = () => {
      stopped = true;
      enable(null);
    };
    const timer = setInterval(async () => {
      if (stopped) return;
      const device = navigator.getGamepads()[index];
      try {
        if (!device || device.id !== live.device || document.hidden || !document.hasFocus())
          throw Error('Gamepad unavailable');
        const axes = gamepadSample(device, mapping, ranges);
        if (busy) return;
        busy = true;
        await vehicle(id, 'joystick', {
          ...axes,
          deadman: true,
          sampleMs: Date.now(),
          firstSeenAtMs: live.firstSeen,
          auth,
        });
        busy = false;
      } catch (e) {
        stop();
        report(String(e));
      }
    }, 50);
    window.addEventListener('blur', stop);
    window.addEventListener('gamepaddisconnected', stop);
    document.addEventListener('visibilitychange', stop);
    return () => {
      stopped = true;
      clearInterval(timer);
      window.removeEventListener('blur', stop);
      window.removeEventListener('gamepaddisconnected', stop);
      document.removeEventListener('visibilitychange', stop);
    };
  }, [live, id, mapping, index, ranges]);
  async function start() {
    try {
      if (!pad) return;
      const controller = (await gcsApi.vehicles()).vehicles.find((v) => v.identity.vehicleKey === id);
      if (
        !controller?.identity.trusted ||
        controller.connectionStatus !== 'connected' ||
        controller.armed !== false
      )
        throw Error('Select a trusted disarmed vehicle.');
      if (
        !confirm(
          'Enable live gamepad control? Verify the mapping and loss-of-input failsafe. Keep throttle low and hold the deadman button.',
        )
      )
        return;
      const current = navigator.getGamepads()[index];
      if (!current || current.id !== pad.id) throw Error('Gamepad changed');
      const a = gamepadSample(current, mapping, ranges);
      if (a.throttle > 0.05 || Math.max(Math.abs(a.roll), Math.abs(a.pitch), Math.abs(a.yaw)) > 0.1)
        throw Error('Center sticks and lower throttle');
      report('');
      enable({ firstSeen: controller.firstSeenAtMs, device: pad.id });
    } catch (e) {
      report(String(e));
    }
  }
  return (
    <fieldset>
      <legend>USB gamepad · Windows and Linux</legend>
      <p>Press a button to detect a gamepad. Set its axis numbers and deadman button above.</p>
      <select
        aria-label="Gamepad"
        disabled={!!live}
        value={index}
        onChange={(e) => choose(Number(e.target.value))}
      >
        <option value={-1}>Select device</option>
        {pads.map((p) => (
          <option key={p.index} value={p.index}>
            {p.index} · {p.id}
          </option>
        ))}
      </select>
      {pad && <p>Axes {pad.axes.map((v, i) => i + ' = ' + v.toFixed(2)).join(' · ')}</p>}
      <button
        disabled={!pad || !!live}
        onClick={() => {
          if (!capture) setRanges([]);
          calibrate(!capture);
        }}
      >
        {capture ? 'Save centered sticks' : 'Capture full stick travel'}
      </button>
      {capture && <p>Move every axis to both limits, center steering and lower throttle before saving.</p>}
      <button disabled={!pad || !ranges.length || capture || !!live} onClick={start}>
        Enable gamepad
      </button>
      <button disabled={!live} onClick={() => enable(null)}>
        Stop gamepad
      </button>
      <p role="status">{live ? 'Live · release deadman to stop input' : error || 'Stopped'}</p>
    </fieldset>
  );
}
