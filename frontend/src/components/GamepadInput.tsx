import React, { useEffect, useState } from 'react';
import { auth } from './Tools.tsx';
import { gcsApi } from '../api/gcsClient.ts';
import { joystickService } from '../api/joystickService.ts';
import type { Mapping, Range } from '../planning/gamepad.ts';

export function GamepadInput({ id, mapping }: { id: string; mapping: Mapping }) {
  const [index, choose] = useState(0),
    [pads, list] = useState<Gamepad[]>([]);
  const [ranges, setRanges] = useState<Range[]>([]);
  const [capture, calibrate] = useState(false),
    [error, report] = useState('');
  const [jsState, setJsState] = useState(joystickService.getState());
  const live = jsState.running && jsState.vehicleKey === id ? jsState : null;
  useEffect(() => joystickService.subscribe(setJsState), []);
  const pad = pads.find((p) => p.index === index);
  useEffect(() => {
    const timer = setInterval(
      () => list(Array.from(navigator.getGamepads?.() ?? []).filter((p): p is Gamepad => !!p?.connected)),
      100,
    );
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    joystickService.setTarget(id);
  }, [id]);
  useEffect(() => {
    if (joystickService.getState().running) joystickService.stop('configuration-changed');
  }, [index, pad?.id, mapping]);
  useEffect(() => {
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
      report('');
      joystickService.start({
        vehicleKey: id,
        firstSeenAtMs: controller.firstSeenAtMs,
        deviceIndex: index,
        deviceId: pad.id,
        mapping,
        ranges,
        auth,
      });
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
      <button disabled={!live} onClick={() => joystickService.stop('operator')}>
        Stop gamepad
      </button>
      <p role="status">
        {live
          ? 'Live · release deadman to stop input'
          : error || (jsState.stopReason === 'error' && jsState.lastError ? jsState.lastError : 'Stopped')}
      </p>
    </fieldset>
  );
}
