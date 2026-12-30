import { expect, it } from 'vitest';
import { SerialPortMock } from 'serialport';
import { createGcsEngine } from '../../src/index.js';
import { UsbDiscovery, flightUsb, radioUsb } from '../../src/api/usb.js';
import { DialectRegistry, MavlinkEncoder } from '../../src/protocol/index.js';

const cube = { path: '/dev/ttyMockUSB', vendorId: '2DAE', productId: '1058', serialNumber: '123' };
it('limits discovery to flight USB devices and ignores bootloaders, secondary ports and radio adapters', () => {
  expect(flightUsb(cube)).toBe(true);
  expect(flightUsb({ ...cube, pnpId: 'CubeOrangePlus-BL' })).toBe(false);
  expect(flightUsb({ ...cube, pnpId: 'CubeOrangePlus-if02' })).toBe(false);
  expect(flightUsb({ path: '/dev/ttyUSB0', vendorId: '0403', manufacturer: 'FTDI' })).toBe(false);
});
it('recognizes named controller variants without claiming their peripherals', () => {
  for (const pnpId of ['Holybro_Durandal','KakuteH7','CUAV_X7','MatekH743','SpeedyBee-F405']) {
    expect(flightUsb({path:cube.path,pnpId})).toBe(true);
    for (const suffix of ['-BL','_GNSS','_console','-if02']) {
      expect(flightUsb({path:cube.path,pnpId:pnpId+suffix})).toBe(false);
    }
  }
  const radio={path:cube.path,pnpId:'RFD-868'};
  expect(flightUsb(radio)).toBe(false);
  expect(radioUsb(radio)).toBe(true);
});
it.each([cube, {path:'COM15',pnpId:'USB\\VID_2DAE&PID_1058&MI_00\\123',serialNumber:'123'}])('plug $path, wait for heartbeat, disconnect, replug and respect manual stop', async (cube) => {
  let port: SerialPortMock;
  SerialPortMock.binding.createPort(cube.path, { record: true });
  const g = createGcsEngine(
    { dbPath: ':memory:', logLevel: 'silent' },
    {
      serialPortFactory: (c) => {
        port = new SerialPortMock({ path: c.path, baudRate: c.baudRate, autoOpen: false });
        return port as never;
      },
    },
  );
  await g.engine.start();
  let attached = true;
  g.connections.listSerialDevices = async () => (attached ? [cube] : []);
  const usb = new UsbDiscovery(g);
  try {
    await Promise.all([usb.scan(), usb.scan()]);
    expect(g.connections.listLinks()).toHaveLength(1);
    const id = usb.status().ports[0]!.linkId;
    expect(usb.status().ports[0]?.state).toBe('waiting');
    expect(g.connections.getLinkStats(id).bytesSent).toBe(0);
    const encoder = new MavlinkEncoder(new DialectRegistry());
    function feed(type: number) {
      const bytes = encoder.encode(
        'HEARTBEAT',
        { type, autopilot: 3, base_mode: 81, custom_mode: 0, system_status: 3, mavlink_version: 3 },
        { version: 2, sysId: 1, compId: 1, seq: type },
      );
      port.emit('data', Buffer.from(bytes));
    }
    feed(6);
    await usb.scan();
    expect(usb.status().ports[0]?.state).toBe('waiting');
    feed(2);
    const key = g.vehicles.listVehicles()[0]!.identity.vehicleKey;
    await new Promise((resolve) => setTimeout(resolve, 1900));
    const rates = g.telemetry.getRateStatus(key);
    expect(rates.map((r) => r.msgId)).toEqual(expect.arrayContaining([1, 24, 30, 33, 65, 74, 147, 241, 193]));
    expect(rates.find((r) => r.msgId === 30)?.effectiveHz).toBe(4);
    expect(rates.every((r) => r.observedHz === 0)).toBe(true);
    expect(g.connections.getLinkStats(id).bytesSent).toBeGreaterThan(0);
    await usb.scan();
    expect(usb.status().ports[0]?.state).toBe('connected');
    await expect(usb.rescan()).resolves.toMatchObject({ ports: [{ state: 'connected', linkId: id }] });
    expect(g.vehicles.listVehicles()[0]?.identity.trusted).toBe(false);
    port!.emit('data',Buffer.from(encoder.encode('AUTOPILOT_VERSION',{
      board_version:1063*65536+1,vendor_id:0x2dae,product_id:0x1058,
    },{version:2,sysId:1,compId:1,seq:12})));
    expect(g.vehicles.getVehicle(key).identity.hardware).toMatchObject({apjBoardId:1063,vendorId:0x2dae,productId:0x1058});
    usb.manual(id);
    await g.connections.disconnect(id);
    await usb.scan();
    expect(usb.status().ports[0]?.state).toBe('paused');
    await expect(usb.rescan()).resolves.toMatchObject({ ports: [{ state: 'paused', linkId: id }] });
    attached = false;
    await usb.scan();
    expect(g.connections.listLinks()).toHaveLength(0);
    attached = true;
    await usb.scan();
    expect(usb.status().ports[0]?.linkId).not.toBe(id);
    await usb.configure(false);
    await expect(usb.rescan()).resolves.toMatchObject({ enabled: false, ports: [] });
    expect(g.connections.listLinks()).toHaveLength(0);
    await g.connections.addLink({ type: 'serial', id: 'manual', path: cube.path, baudRate: 57600 });
    await usb.configure(true);
    expect(g.connections.listLinks()).toHaveLength(1);
  } finally {
    await usb.stop();
    await g.engine.stop();
  }
});
it('decodes the PX4 board ID from the genuine USB-PID board_version encoding', async () => {
  let port: SerialPortMock;
  SerialPortMock.binding.createPort(cube.path, { record: true });
  const g = createGcsEngine(
    { dbPath: ':memory:', logLevel: 'silent' },
    {
      serialPortFactory: (c) => {
        port = new SerialPortMock({ path: c.path, baudRate: c.baudRate, autoOpen: false });
        return port as never;
      },
    },
  );
  await g.engine.start();
  g.connections.listSerialDevices = async () => [cube];
  const usb = new UsbDiscovery(g);
  try {
    await usb.scan();
    const encoder = new MavlinkEncoder(new DialectRegistry());
    port!.emit('data', Buffer.from(encoder.encode(
      'HEARTBEAT',
      { type: 2, autopilot: 12, base_mode: 81, custom_mode: 0, system_status: 3, mavlink_version: 3 },
      { version: 2, sysId: 1, compId: 1, seq: 1 },
    )));
    await usb.scan();
    const key = g.vehicles.listVehicles()[0]!.identity.vehicleKey;
    // Genuine PX4: board_version == USB product ID (FMUv6X: VID 0x3185,
    // PID 0x0035), resolved to board ID 53 via the reviewed mapping.
    port!.emit('data', Buffer.from(encoder.encode('AUTOPILOT_VERSION', {
      board_version: 0x0035, vendor_id: 0x3185, product_id: 0x0035,
    }, { version: 2, sysId: 1, compId: 1, seq: 12 })));
    const hardware = g.vehicles.getVehicle(key).identity.hardware;
    expect(hardware).toMatchObject({ px4BoardId: 53, vendorId: 0x3185, productId: 0x0035 });
    expect(hardware?.apjBoardId).toBeUndefined();
  } finally {
    await usb.stop();
    await g.engine.stop();
  }
});
import { StickState } from '../../src/services/flight-control/linux-stick.js';
it('scales calibrated endpoints without removing the deadman requirement', () => {
  const map = (axis: number) => ({
    axis,
    reverse: false,
    deadband: 0.05,
    calibration: { low: -0.7, mid: 0.1, high: 0.9 },
  });
  const state = new StickState({
    device: '/dev/input/js0',
    deadmanButton: 0,
    pitch: map(0),
    roll: map(1),
    yaw: map(2),
    throttle: map(3),
  });
  const event = (kind: number, i: number, v: number) => {
    const bytes = Buffer.alloc(8);
    bytes[6] = kind;
    bytes[7] = i;
    bytes.writeInt16LE(v, 4);
    state.consume(bytes);
  };
  for (let i = 0; i < 3; i++) event(2, i, 3277);
  event(2, 3, -23000);
  expect(state.sample()).toBeUndefined();
  event(1, 0, 0);
  event(1, 0, 1);
  expect(state.sample()?.throttle).toBe(0);
  event(2, 1, 31000);
  expect(state.sample()?.roll).toBe(1);
});

it('discovers OEM autopilots without claiming radios, secondary interfaces or firmware loaders', () => {
  const cross = {
    path: '/dev/ttyACM0',
    vendorId: '8836',
    productId: '1717',
    manufacturer: 'ArduPilot',
    pnpId: 'usb-ArduPilot_Crossflight_123-if00',
  };
  expect(flightUsb(cross)).toBe(true);
  expect(flightUsb({ ...cross, manufacturer: 'OEM', pnpId: 'usb-PX4_FMU_v6X-if00' })).toBe(true);
  expect(flightUsb({ ...cross, manufacturer: 'OEM', pnpId: 'usb-Pixhawk6C-if00' })).toBe(true);
  for (const suffix of [
    'if01',
    'if02',
    'if10',
    'BL_123-if00',
    'bootloader',
    'GPS',
    'SiK',
    'radio',
    'AP_Periph',
    'debug',
  ])
    expect(flightUsb({ ...cross, pnpId: 'usb-ArduPilot_Crossflight-' + suffix })).toBe(false);
  expect(flightUsb({ ...cross, manufacturer: 'Generic', pnpId: 'usb-Serial-if00' })).toBe(false);
});

import { vi } from 'vitest';
it('detects named radios and common bridges but excludes other peripherals', () => {
  for (const [vendorId, productId] of [
    ['0403', '6001'],
    ['10C4', 'EA60'],
    ['1a86', '7523'],
  ])
    expect(radioUsb({ path: 'usb', vendorId, productId })).toBe(true);
  expect(radioUsb({ path: 'usb', pnpId: 'usb-3DR_SiK_Radio-if00' })).toBe(true);
  for (const pnpId of ['GPS', 'bootloader', 'USB_JTAG', 'SiK-if02', 'GNSS', 'printer'])
    expect(radioUsb({ path: 'usb', pnpId, vendorId: '0403', productId: '6001' })).toBe(false);
});
it('scans baud passively, rotates same-ID sessions on UID change or silence, preserves concurrent USB selection', async () => {
  const radio = { path: '/dev/ttyMockRadio', vendorId: '0403', productId: '6001' };
  const direct = { ...cube, path: '/dev/ttyMockDirect' };
  const ports = new Map<string, SerialPortMock>();
  for (const d of [radio, direct]) SerialPortMock.binding.createPort(d.path, { record: true });
  const g = createGcsEngine(
    { dbPath: ':memory:', logLevel: 'silent' },
    {
      serialPortFactory: (c) => {
        const p = new SerialPortMock({ path: c.path, baudRate: c.baudRate, autoOpen: false });
        ports.set(c.path, p);
        return p as never;
      },
    },
  );
  await g.engine.start();
  const usb = new UsbDiscovery(g);
  let devices = [radio];
  g.connections.listSerialDevices = async () => devices;
  const enc = new MavlinkEncoder(new DialectRegistry());
  let seq = 0;
  const feed = (path: string, name: string, fields: Record<string, unknown>, compId = 1) =>
    ports
      .get(path)!
      .emit('data', Buffer.from(enc.encode(name, fields, { version: 2, sysId: 1, compId, seq: seq++ })));
  const heartbeat = (path = radio.path) =>
    feed(path, 'HEARTBEAT', {
      type: 2,
      autopilot: 3,
      base_mode: 81,
      custom_mode: 0,
      system_status: 3,
      mavlink_version: 3,
    });
  const version = (uid: bigint) => feed(radio.path, 'AUTOPILOT_VERSION', { uid, flight_sw_version: 0x040603ff });
  const link = () => usb.status().ports.find((p) => p.radio)!;
  const clock = vi.spyOn(Date, 'now');
  let now = Date.now();
  clock.mockImplementation(() => now);
  try {
    await usb.configure(true, false);
    expect(g.connections.listLinks()).toHaveLength(0);
    await usb.configure(true, true);
    expect(link().baudRate).toBe(57600);
    feed(radio.path, 'HEARTBEAT', { type: 27, autopilot: 8 }, 0);
    await usb.scan();
    expect(g.vehicles.listVehicles()).toHaveLength(0);
    expect(g.connections.getLinkStats(link().linkId).bytesSent).toBe(0);
    now += 5000;
    await usb.scan();
    expect(link().baudRate).toBe(115200);
    heartbeat();
    version(0x123456789abcdef0n);
    await usb.scan();
    expect(link().state).toBe('connected');
    const first = g.vehicles.getActiveVehicle()!.identity.vehicleKey;
    g.vehicles.trustVehicle(first, true);
    feed(radio.path, 'ATTITUDE', { time_boot_ms: 4000, roll: 0.4 });
    expect(g.telemetry.getSnapshot(first).flight.attitude.value).toBeTruthy();
    version(0x123456789abcdef1n);
    expect(g.connections.identityChanged(link().linkId)).toBe(true);
    await expect(g.vehicles.requestAutopilotVersion(first)).rejects.toThrow();
    await usb.scan();
    heartbeat();
    await usb.scan();
    const second = g.vehicles.getActiveVehicle()!.identity.vehicleKey;
    expect(second).not.toBe(first);
    expect(g.vehicles.getVehicle(second).identity.trusted).toBe(false);
    expect(g.telemetry.getSnapshot(second).flight.attitude.value).toBeNull();
    expect(g.vehicles.getVehicle(first).connectionStatus).toBe('disconnected');
    now += 5000;
    heartbeat();
    await usb.scan();
    heartbeat();
    await usb.scan();
    const third = g.vehicles.getActiveVehicle()!.identity.vehicleKey;
    expect(third).not.toBe(second);
    devices = [radio, direct];
    await usb.scan();
    heartbeat(direct.path);
    await usb.scan();
    const both = g.vehicles.listVehicles().filter((v) => v.connectionStatus === 'connected');
    expect(both).toHaveLength(2);
    expect(both.map((v) => v.identity.systemId)).toEqual([1, 1]);
    const other = both.find((v) => v.identity.vehicleKey !== third)!.identity.vehicleKey;
    g.vehicles.setActiveVehicle(other);
    await usb.switchController(link().linkId);
    heartbeat();
    await usb.scan();
    expect(g.vehicles.getActiveVehicle()?.identity.vehicleKey).toBe(other);
    expect(g.vehicles.getVehicle(third).connectionStatus).toBe('disconnected');
    version(11n);
    version(12n);
    await usb.scan();
    heartbeat();
    version(12n);
    version(11n);
    await usb.scan();
    expect(link().state).toBe('paused');
    expect(link().detail).toMatch(/identity conflict/);
    await usb.scan();
    expect(link().state).toBe('paused');
    expect(g.vehicles.getVehicle(other).connectionStatus).toBe('connected');
    await usb.switchController(link().linkId);
    expect(link().state).toBe('waiting');
  } finally {
    clock.mockRestore();
    await usb.stop();
    await g.engine.stop();
  }
});

it('classifies Windows COM descriptors without a Linux product string',()=>{
 const windows={path:'COM15',pnpId:'USB\\VID_2DAE&PID_1058&MI_00\\7&ABC'};
 expect(flightUsb(windows)).toBe(true);
 expect(flightUsb({...windows,pnpId:windows.pnpId.replace('MI_00','MI_01')})).toBe(false);
 expect(flightUsb({...windows,friendlyName:'CubeOrangePlus-BL (COM15)'})).toBe(false);
 expect(flightUsb({path:'COM7',friendlyName:'Crossflight (COM7)'})).toBe(true);
 expect(flightUsb({path:'COM12',vendorId:'1209',productId:'5741'})).toBe(true);
 expect(flightUsb({path:'COM6',pnpId:'USB\\VID_0483&PID_5740'})).toBe(false);
 expect(radioUsb({path:'COM13',pnpId:'FTDIBUS\\VID_0403+PID_6001+ABC'})).toBe(true);
 expect(radioUsb({path:'COM14',pnpId:'USB\\VID_10C4&PID_EA60&MI_01'})).toBe(false);
});

it.each([
  {path:'/dev/ttyACM8', vendorId:'2dae', productId:'1058', manual:false},
  {path:'COM28', vendorId:'0483', productId:'5740', manual:true},
])('scans direct USB rates passively on $path and locks on heartbeat', async ({manual,...device})=>{
  SerialPortMock.binding.createPort(device.path,{record:true});
  let port:SerialPortMock;
  const opened:number[]=[];
  const g=createGcsEngine({dbPath:':memory:',logLevel:'silent'},{
    serialPortFactory:c=>{
      opened.push(c.baudRate);
      port=new SerialPortMock({path:c.path,baudRate:c.baudRate,autoOpen:false});
      return port as never;
    }
  });
  await g.engine.start();
  const usb=new UsbDiscovery(g);
  let attached=true;
  g.connections.listSerialDevices=async()=>attached?[device]:[];
  let now=Date.now();
  const clock=vi.spyOn(Date,'now').mockImplementation(()=>now);
  try {
    await usb.scan();
    const id=usb.status().candidates[0]?.id;
    if(manual){
      expect(opened).toEqual([]);
      await usb.scanController(id!);
    }
    expect(opened).toEqual([115200]);
    const first=usb.status().ports[0]!;
    expect(g.connections.getLinkStats(first.linkId).bytesSent).toBe(0);
    now+=13000;
    await usb.scan();
    expect(opened).toEqual([115200,57600]);
    const second=usb.status().ports[0]!;
    expect(second.radio).toBe(false);
    expect(g.connections.getLinkStats(second.linkId).bytesSent).toBe(0);
    const encoder=new MavlinkEncoder(new DialectRegistry());
    for(let seq=0;seq<8;seq++){
      now+=1000;
      port!.emit('data',Buffer.from(encoder.encode('HEARTBEAT',
        {type:2,autopilot:3,base_mode:81,custom_mode:0,system_status:3,mavlink_version:3},
        {version:2,sysId:1,compId:1,seq})));
      await usb.scan();
    }
    expect(usb.status().ports[0]).toMatchObject({state:'connected',baudRate:57600,linkId:second.linkId});
    expect(g.vehicles.getActiveVehicle()?.identity.linkId).toBe(second.linkId);
    attached=false;
    await usb.scan();
    if(manual){
      attached=true;
      await usb.scan();
      expect(usb.status().ports).toHaveLength(0);
      await expect(usb.scanController(id!)).rejects.toThrow();
    }
  } finally {
    clock.mockRestore();
    await usb.stop();
    await g.engine.stop();
  }
});

it('excludes legacy UARTs from USB discovery even with a misleading descriptor', () => {
  expect(flightUsb({ ...cube, path: '/dev/ttyS4' })).toBe(false);
  expect(radioUsb({ path: '/dev/ttyS4', manufacturer: 'SiK' })).toBe(false);
});

it('reports denied access and retries the same rate after access is restored', async () => {
  const g = createGcsEngine({ dbPath: ':memory:', logLevel: 'silent' });
  await g.engine.start();
  const usb = new UsbDiscovery(g);
  const path = '/dev/ttyACM0';
  g.connections.listSerialDevices = async () => [{ ...cube, path }];
  const open = vi.fn().mockRejectedValueOnce(new Error('EACCES')).mockResolvedValue(undefined);
  g.connections.openUsb = open;
  const clock = vi.spyOn(Date, 'now');
  try {
    await usb.scan();
    expect(usb.status().ports[0]).toMatchObject({ path, accessDenied: true, state: 'retry' });
    clock.mockReturnValue(Date.now() + 9000);
    await usb.scan();
    expect(usb.status().ports[0]).toMatchObject({ path, state: 'waiting', baudRate: 115200 });
    expect(usb.status().ports[0]?.accessDenied).toBeFalsy();
    expect(open).toHaveBeenCalledTimes(2);
  } finally {
    clock.mockRestore();
    await usb.stop();
    await g.engine.stop();
  }
});
