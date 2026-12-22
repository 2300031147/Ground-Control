import type { Fields, Vehicle, Snapshot } from '../contracts.ts';
import React from 'react';
import { ChevronRight } from 'lucide-react';
import { current } from '../api/useFlightData.ts';
import { sensorReport } from '../planning/sensors.ts';

export function setupGroups(px4: any) {
  return (
    [
      ['Summary', 'overview'],
      ['Firmware', 'firmware'],
      [px4 ? 'Airframe' : 'Frame', 'airframe'],
      ['Radio', 'radio', 'receiver', 'joystick'],
      ['Sensors', 'accelerometer', 'compass', 'gyro', 'calibrationOptions', 'sensorParams', 'gps', 'diagnostics'],
      ['Flight Modes', 'flight_modes'],
      ['Power', 'power', 'battery', 'bench'],
      [px4 ? 'Actuators' : 'Motors', 'motors', 'outputs'],
      ['Safety', 'safety', 'failsafes', 'return'],
      ['Tuning', 'pid', 'autotune'],
      ['Camera', 'payload'],
      ['Parameters', 'parameters'],
      ['Advanced', 'firmwareSetup', 'ports', 'logging', 'scripting', 'maintenance'],
    ] as [string, string, ...string[]][]
  ).map(([label, ...ids]) => ({ label, ids }));
}
export function warningGroup(message: string) {
  if (/gyro|compass|magnetometer|accel|baro|gps|ekf|ins[: ]/i.test(message)) return 'accelerometer';
  if (/battery|voltage|power/i.test(message)) return 'power';
  if (/radio|\bRC\b|throttle/i.test(message)) return 'radio';
  if (/motor|\bESC\b/i.test(message)) return 'motors';
  return 'safety';
}
interface SetupSummaryProps {
  vehicle: Vehicle;
  snap: Snapshot;
  setup: Fields;
  px4: boolean;
  select: any;
  warnings: any;
}

export function SetupSummary({ vehicle, snap, setup, px4, select, warnings }: SetupSummaryProps) {
  const p = (name: string) => setup?.parameters?.[name]?.value;
  const rc = current(snap.rcChannels);
  const volts = current(snap.batteries?.[0])?.voltageV;
  const frame = p('FRAME_CLASS');
  const shapes: Record<string, string> = {
    1: 'Quad',
    2: 'Hexa',
    3: 'Octa',
    4: 'Octa Quad',
    5: 'Y6',
    6: 'Helicopter',
    7: 'Tri',
    10: 'Single',
    11: 'Coaxial',
    12: 'DodecaHexa',
  };
  const channel = (n: any) => (n > 0 ? 'Channel ' + n : n === 0 ? 'Unassigned' : '—');
  const withUnit = (n: any, unit: string) => (Number.isFinite(n) ? Number(n.toFixed(2)) + ' ' + unit : '—');
  const health = sensorReport([snap]).checks.slice(0, 3);
  const axes = setup?.axes ?? [];
  const card = (id: string, title: string, rows: any[][]) => {
    const faults = warnings.filter((w: any) => warningGroup(w) === id);
    const attention = faults.length > 0 || rows.some(([, value]: any[]) => value === 'Firmware fault');
    return (
      <button className="setup-card" type="button" onClick={() => select(id)}>
        <span className="setup-card-heading">
          {title}
          {attention && <span className="setup-attention">Check</span>}
          <ChevronRight size={15} />
        </span>
        <span className="setup-values">
          {rows.map(([name, value]: any[]) => (
            <span key={name}>
              <span>{name}</span>
              <strong>{value ?? '—'}</strong>
            </span>
          ))}
        </span>
      </button>
    );
  };
  return (
    <div className="setup-cards">
      {card('airframe', px4 ? 'Airframe' : 'Frame', [
        ['Firmware', vehicle.identity.firmwareVersion?.formatted ?? vehicle.identity.firmwareFamily],
        ['System ID', vehicle.identity.systemId],
        px4 ? ['Airframe ID', p('SYS_AUTOSTART')] : ['Frame', shapes[frame] ?? (frame ? 'Class ' + frame : '—')],
      ])}
      {card('radio', 'Radio', [
        ['Receiver', rc?.chancount ? rc.chancount + ' channels' : 'No live input'],
        [
          'Roll / Pitch',
          'ROLL PITCH'
            .split(' ')
            .map((axis) => axes.find((a: any) => a.name.endsWith(axis))?.channel || '—')
            .join(' / '),
        ],
        [
          'Throttle / Yaw',
          ['THROTTLE', 'YAW']
            .map((axis) => axes.find((a: any) => a.name.endsWith(axis))?.channel || '—')
            .join(' / '),
        ],
      ])}
      {card(
        'accelerometer',
        'Sensors',
        health.map(({ name, state }) => [
          name,
          warnings.some((w: any) =>
            new RegExp(name === 'Magnetometer' ? 'compass|magnetometer' : name.slice(0, 5), 'i').test(w),
          )
            ? 'Check'
            : state === 'Firmware healthy'
              ? 'Healthy'
              : state,
        ]),
      )}
      {card('flight_modes', 'Flight Modes', [
        ['Current', snap.flight.modeName],
        ['Switch', channel(px4 ? p('RC_MAP_FLTMODE') : (p('FLTMODE_CH') ?? p('MODE_CH')))],
        [
          'Assigned slots',
          setup?.indexed
            ? Array.from({ length: 6 }, (_, i) =>
                p((px4 ? 'COM_FLTMODE' : p('FLTMODE1') != null ? 'FLTMODE' : 'MODE') + (i + 1)),
              ).filter((n) => n != null && n >= 0).length
            : '—',
        ],
      ])}
      {card('power', 'Power', [
        ['Battery', withUnit(volts, 'V')],
        ['Capacity', withUnit(p(px4 ? 'BAT1_CAPACITY' : 'BATT_CAPACITY'), 'mAh')],
        px4 ? ['Cells', p('BAT1_N_CELLS')] : ['Low voltage', withUnit(p('BATT_LOW_VOLT'), 'V')],
      ])}
      {card('safety', 'Safety', [
        ['Arming', snap.flight.armed === false ? 'Disarmed' : snap.flight.armed === true ? 'Armed' : 'Unknown'],
        ['GPS', current(snap.gps?.[0])?.fixType >= 3 ? '3D fix' : 'No 3D fix'],
        ['Recent warnings', warnings.length],
      ])}
    </div>
  );
}
