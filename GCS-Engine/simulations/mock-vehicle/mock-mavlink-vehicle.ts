import dgram from 'node:dgram';
import net from 'node:net';
import {
  DialectRegistry,
  MavlinkEncoder,
  MavlinkStreamParser,
  type ParsedMavlinkPacket,
} from '../../src/protocol/index.js';

export interface MockParamDef {
  name: string;
  value: number;
  type: number;
  readOnly?: boolean;
}

export interface MockLogEntry {
  id: number;
  timeUtc: number;
  data: Uint8Array;
}

export interface MockVehicleOptions {
  sysId: number;
  compId?: number;
  firmware: 'ardupilot' | 'px4' | 'generic';
  mavType?: number;
  capabilities?: number;
  baseMode?: number;
  customMode?: number;
  mavlinkVersion?: 1 | 2;
  signingKey?: Uint8Array;
  dropParamIndexOnce?: number;
  broadcastUnindexedParam?: boolean;
  calibrationMode?: 'success' | 'fail_ack' | 'fail_timeout' | 'accel_steps' | 'mag_cal';
  params?: MockParamDef[];
  logs?: MockLogEntry[];
  files?: Record<string, Uint8Array>;
}

export class MockMavlinkVehicle {
  public readonly dialects = new DialectRegistry();
  public readonly encoder = new MavlinkEncoder(this.dialects);
  public readonly parser: MavlinkStreamParser;
  public readonly sysId: number;
  public readonly compId: number;
  public readonly firmware: 'ardupilot' | 'px4' | 'generic';

  public armed = false;
  public baseMode: number;
  public customMode: number;
  public systemStatus = 3; // MAV_STATE_STANDBY
  public mavType: number;
  public capabilities: number;
  public mavlinkVersion: 1 | 2;

  public params: MockParamDef[];
  public extParams: Array<{ name: string; value: string; type: number }> = [
    { name: 'CAM_MODE', value: 'photo', type: 11 },
    { name: 'CAM_ISO', value: '100', type: 11 },
  ];
  public missionItems: Array<Record<string, unknown>> = [];
  public currentMissionSeq = 0;
  public logs: MockLogEntry[];
  public files: Record<string, Uint8Array>;
  public receivedCommands: Array<{ command: number; params: number[]; msgName: string }> = [];
  public receivedMessages: Array<{ msgName: string; fields: Record<string, unknown> }> = [];
  public messageIntervals = new Map<number, number>();
  public dataStreams = new Map<number, number>();

  private udpSocket: dgram.Socket | null = null;
  private udpPeer: { host: string; port: number } | null = null;
  private tcpServer: net.Server | null = null;
  private tcpClients = new Set<net.Socket>();
  private telemetryTimer: NodeJS.Timeout | null = null;
  private droppedParamOnceDone = false;
  private pendingUploadCount = 0;
  private pendingUploadItems: Array<Record<string, unknown>> = [];
  private pendingUploadMissionType = 0;
  private accelCalStep = 0;
  private openMavftpFiles = new Map<number, Uint8Array>();
  public openMavftpWrite = new Map<number, { path: string; chunks: Uint8Array[] }>();
  public mavftpDirs = new Set<string>(['/etc']);
  public receivedInputs: Array<{name:string;fields:Record<string,unknown>}> = [];
  public receivedRtcmFragments: Array<{ flags: number; len: number; data: Uint8Array }> = [];
  public receivedTerrainTiles: Array<{ lat: number; lon: number; gridbit: number; data: number[] }> = [];
  private nextMavftpSession = 1;
  private onSendHook: ((frame: Uint8Array) => void) | null = null;

  constructor(private readonly opts: MockVehicleOptions) {
    this.sysId = opts.sysId;
    this.compId = opts.compId ?? 1;
    this.firmware = opts.firmware;
    this.mavType = opts.mavType ?? 2; // MAV_TYPE_QUADROTOR
    this.capabilities = opts.capabilities ?? (1 | 4 | 8 | 16 | 32 | 128 | 256); // MISSION_FLOAT, PARAM_FLOAT, MISSION_INT, COMMAND_INT, PARAM_UNION, FTP, SET_ATTITUDE_TARGET
    this.baseMode = opts.baseMode ?? 81; // CUSTOM_MODE_ENABLED | STABILIZE_ENABLED | MANUAL_INPUT_ENABLED
    this.customMode = opts.customMode ?? (opts.firmware === 'px4' ? (4 << 16) : 0);
    this.mavlinkVersion = opts.mavlinkVersion ?? 2;

    this.parser = new MavlinkStreamParser(this.dialects, {
      getSigningKey: () => opts.signingKey,
    });

    this.params = opts.params ?? this.defaultParams();
    this.logs = opts.logs ?? [
      { id: 1, timeUtc: Math.floor(Date.now() / 1000), data: new TextEncoder().encode('FMT, 128, 89, FMT, BBnNZ\n') },
    ];
    this.files = opts.files ?? {
      '/etc/version.txt': new TextEncoder().encode(`${opts.firmware}-mock-1.0.0\n`),
    };
  }

  private wireParameter(p: MockParamDef) {
    if (this.firmware !== 'px4' || p.type !== 6) return p.value;
    const b = Buffer.alloc(4);
    b.writeInt32LE(p.value);
    return b;
  }

  private defaultParams(): MockParamDef[] {
    if (this.firmware === 'ardupilot') {
      return [
        { name: 'SYSID_THISMAV', value: this.sysId, type: 9 },
        { name: 'BATT_CAPACITY', value: 5200, type: 9 },
        { name: 'ARMING_CHECK', value: 1, type: 9 },
        { name: 'INS_ACC_ID', value: 1310988, type: 9, readOnly: true },
        { name: 'COMPASS_USE', value: 1, type: 9 },
        { name: 'FS_THR_ENABLE', value: 1, type: 9 },
      ];
    }
    return [
      { name: 'MAV_SYS_ID', value: this.sysId, type: 6 }, // INT32
      { name: 'BAT1_CAPACITY', value: 5200, type: 9 }, // REAL32
      { name: 'COM_ARM_CHK', value: 1, type: 6 },
      { name: 'CAL_ACC0_ID', value: 1310988, type: 6, readOnly: true },
      { name: 'EKF2_MAG_TYPE', value: 0, type: 6 },
    ];
  }

  setDirectSender(fn: (frame: Uint8Array) => void): void {
    this.onSendHook = fn;
  }

  async startUdp(port = 0, peer?: { host: string; port: number }): Promise<number> {
    if (peer) this.udpPeer = peer;
    return new Promise((resolve, reject) => {
      const sock = dgram.createSocket('udp4');
      sock.on('error', reject);
      sock.on('message', (msg, rinfo) => {
        if (!this.udpPeer) this.udpPeer = { host: rinfo.address, port: rinfo.port };
        this.receiveBytes(new Uint8Array(msg.buffer, msg.byteOffset, msg.byteLength));
      });
      sock.bind(port, '127.0.0.1', () => {
        this.udpSocket = sock;
        resolve(sock.address().port);
      });
    });
  }

  async startTcpServer(port = 0): Promise<number> {
    return new Promise((resolve, reject) => {
      const srv = net.createServer((client) => {
        this.tcpClients.add(client);
        client.on('data', (chunk) => {
          this.receiveBytes(new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength));
        });
        client.on('close', () => this.tcpClients.delete(client));
        client.on('error', () => this.tcpClients.delete(client));
      });
      srv.on('error', reject);
      srv.listen(port, '127.0.0.1', () => {
        this.tcpServer = srv;
        const addr = srv.address();
        resolve(typeof addr === 'object' && addr ? addr.port : port);
      });
    });
  }

  startTelemetryLoop(intervalMs = 100): void {
    this.stopTelemetryLoop();
    let tick = 0;
    this.telemetryTimer = setInterval(() => {
      tick++;
      this.emitTelemetryTick(tick);
    }, intervalMs);
    this.telemetryTimer.unref?.();
  }

  stopTelemetryLoop(): void {
    if (this.telemetryTimer) {
      clearInterval(this.telemetryTimer);
      this.telemetryTimer = null;
    }
  }

  async stop(): Promise<void> {
    this.stopTelemetryLoop();
    if (this.udpSocket) {
      await new Promise<void>((resolve) => this.udpSocket!.close(() => resolve()));
      this.udpSocket = null;
    }
    for (const c of this.tcpClients) c.destroy();
    this.tcpClients.clear();
    if (this.tcpServer) {
      await new Promise<void>((resolve) => this.tcpServer!.close(() => resolve()));
      this.tcpServer = null;
    }
  }

  sendMessage(msgName: string, fields: Record<string, unknown>, compId = this.compId): void {
    const frame = this.encoder.encode(msgName, fields, {
      sysId: this.sysId,
      compId,
      version: this.mavlinkVersion,
      signingKey: this.opts.signingKey,
    });
    if (this.onSendHook) {
      this.onSendHook(frame);
    }
    if (this.udpSocket && this.udpPeer) {
      this.udpSocket.send(frame, this.udpPeer.port, this.udpPeer.host);
    }
    for (const client of this.tcpClients) {
      if (!client.destroyed) client.write(frame);
    }
  }

  emitHeartbeat(): void {
    const autopilot =
      this.firmware === 'ardupilot' ? 3 : this.firmware === 'px4' ? 12 : 0;
    const base = this.armed ? this.baseMode | 128 : this.baseMode & ~128;
    this.sendMessage('HEARTBEAT', {
      type: this.mavType,
      autopilot,
      base_mode: base,
      custom_mode: this.customMode,
      system_status: this.armed ? 4 : this.systemStatus,
      mavlink_version: 3,
    });
  }

  emitTelemetryTick(tick = 1): void {
    const bootMs = tick * 100;
    const timeUsec = Date.now() * 1000;
    if (tick % 5 === 1) {
      this.emitHeartbeat();
      this.sendMessage('SYS_STATUS', {
        onboard_control_sensors_present: 0b111111,
        onboard_control_sensors_enabled: 0b111111,
        onboard_control_sensors_health: 0b111111,
        load: 240,
        voltage_battery: 16400,
        current_battery: 1250,
        battery_remaining: 82,
        drop_rate_comm: 0,
        errors_comm: 0,
      });
      this.sendMessage('BATTERY_STATUS', {
        id: 0,
        battery_function: 0,
        type: 1,
        temperature: 2850,
        voltages: [4100, 4100, 4100, 4100, 65535, 65535, 65535, 65535, 65535, 65535],
        current_battery: 1250,
        current_consumed: 920,
        energy_consumed: -1,
        battery_remaining: 82,
      });
      this.sendMessage('GPS_RAW_INT', {
        time_usec: timeUsec,
        fix_type: 3,
        lat: 374219999,
        lon: -1220840575,
        alt: 35000,
        eph: 95,
        epv: 130,
        vel: 420,
        cog: 9000,
        satellites_visible: 14,
        h_acc: 1200,
        v_acc: 1800,
      });
      if (this.firmware === 'ardupilot') {
        this.sendMessage('EKF_STATUS_REPORT', {
          flags: 0x37f, // attitude | vel_horiz | vel_vert | pos_horiz_rel | pos_horiz_abs | pos_vert_abs | pred_pos_horiz_rel | pred_pos_horiz_abs (not const_pos_mode)
          velocity_variance: 0.05,
          pos_horiz_variance: 0.04,
          pos_vert_variance: 0.03,
          compass_variance: 0.06,
          terrain_alt_variance: 0.02,
        });
      } else if (this.firmware === 'px4') {
        this.sendMessage('ESTIMATOR_STATUS', {
          time_usec: timeUsec,
          flags: 0x0f,
          vel_ratio: 0.04,
          pos_horiz_ratio: 0.03,
          pos_vert_ratio: 0.02,
          mag_ratio: 0.05,
          hagl_ratio: 0.01,
          tas_ratio: 0,
          pos_horiz_accuracy: 1.1,
          pos_vert_accuracy: 1.6,
        });
      }
    }

    this.sendMessage('ATTITUDE', {
      time_boot_ms: bootMs,
      roll: 0.05 * Math.sin(tick * 0.1),
      pitch: 0.02 * Math.cos(tick * 0.1),
      yaw: 1.57,
      rollspeed: 0.01,
      pitchspeed: -0.01,
      yawspeed: 0.0,
    });

    this.sendMessage('GLOBAL_POSITION_INT', {
      time_boot_ms: bootMs,
      lat: 374219999,
      lon: -1220840575,
      alt: 35000,
      relative_alt: 15000,
      vx: 420,
      vy: 0,
      vz: 0,
      hdg: 9000,
    });

    this.sendMessage('VFR_HUD', {
      airspeed: 4.5,
      groundspeed: 4.2,
      heading: 90,
      throttle: 45,
      alt: 35.0,
      climb: 0.1,
    });

    this.sendMessage('VIBRATION', {
      time_usec: timeUsec,
      vibration_x: 1.2,
      vibration_y: 1.5,
      vibration_z: 2.1,
      clipping_0: 0,
      clipping_1: 0,
      clipping_2: 0,
    });
  }

  receiveBytes(bytes: Uint8Array): void {
    const { packets } = this.parser.feed('gcs', bytes);
    for (const pkt of packets) {
      this.handlePacket(pkt);
    }
  }

  shellFlags=0; private shellLine="";
  private handlePacket(pkt: ParsedMavlinkPacket): void {
    this.receivedMessages.push({ msgName: pkt.msgName, fields: pkt.fields as Record<string, unknown> });
    switch (pkt.msgName) {
      case 'SERIAL_CONTROL': {
        if((this.firmware!=='px4'&&this.firmware!=='ardupilot')||pkt.fields.device!==10)return;
        this.shellFlags=Number(pkt.fields.flags);
        if(!this.shellFlags){this.shellLine='';return}
        const prompt=this.firmware==='px4'?'nsh> ':'> ';
        let echo='';
        for(const byte of Buffer.from(pkt.fields.data as number[]).subarray(0,Number(pkt.fields.count))){
          const ch=String.fromCharCode(byte);
          if(ch==='\n'||byte===3){
            echo+=byte===3?'^C':'';
            echo+='\r\n'+(this.shellLine&&byte!==3?'simulated '+this.shellLine+'\r\n':'')+prompt;
            this.shellLine='';
          }else{this.shellLine+=ch;echo+=ch}
        }
        const bytes=Buffer.from(echo);
        for(let i=0;i<bytes.length;i+=70){
          const data=Buffer.alloc(70),count=bytes.copy(data,0,i,i+70);
          this.sendMessage('SERIAL_CONTROL',{device:10,flags:1,count,data:[...data],timeout:0,baudrate:0});
        }
        return;
      }
      case 'PARAM_REQUEST_LIST':
        if (this.opts.broadcastUnindexedParam) {
          this.sendMessage('PARAM_VALUE', {
            param_id: 'STAT_RUNTIME', param_value: 42, param_type: 6,
            param_index: 65535, param_count: this.params.length,
          });
        }
        for (let i = 0; i < this.params.length; i++) {
          if (
            this.opts.dropParamIndexOnce !== undefined &&
            i === this.opts.dropParamIndexOnce &&
            !this.droppedParamOnceDone
          ) {
            this.droppedParamOnceDone = true;
            continue;
          }
          const p = this.params[i]!;
          this.sendMessage('PARAM_VALUE', {
            param_id: p.name,
            param_value: this.wireParameter(p),
            param_type: p.type,
            param_count: this.params.length,
            param_index: i,
          });
        }
        break;

      case 'PARAM_REQUEST_READ': {
        const idx = Number(pkt.fields.param_index ?? -1);
        const id = String(pkt.fields.param_id ?? '');
        const foundIdx = idx >= 0 ? idx : this.params.findIndex((p) => p.name === id);
        if (foundIdx >= 0 && foundIdx < this.params.length) {
          const p = this.params[foundIdx]!;
          this.sendMessage('PARAM_VALUE', {
            param_id: p.name,
            param_value: this.wireParameter(p),
            param_type: p.type,
            param_count: this.params.length,
            param_index: foundIdx,
          });
        }
        break;
      }

      case 'PARAM_SET': {
        const id = String(pkt.fields.param_id ?? '');
        const val = Number(pkt.fields.param_value ?? 0);
        const idx = this.params.findIndex((p) => p.name === id);
        if (idx >= 0) {
          const p = this.params[idx]!;
          if (!p.readOnly) {
            p.value = this.firmware === 'px4' && p.type === 6
              ? Buffer.from(pkt.payload).readInt32LE(0) : val;
          }
          this.sendMessage('PARAM_VALUE', {
            param_id: p.name,
            param_value: this.wireParameter(p),
            param_type: p.type,
            param_count: this.params.length,
            param_index: idx,
          });
        }
        break;
      }

      case 'COMMAND_LONG':
      case 'COMMAND_INT':
        this.handleCommand(pkt);
        break;

      case 'COMMAND_CANCEL': {
        const cmd = Number(pkt.fields.command ?? 0);
        this.sendMessage('COMMAND_ACK', {
          command: cmd,
          result: 6, // MAV_RESULT_CANCELLED
          progress: 0,
          result_param2: 0,
          target_system: pkt.sysId,
          target_component: pkt.compId,
        });
        break;
      }

      case 'TIMESYNC':
        if (Number(pkt.fields.tc1 ?? 0) === 0) {
          this.sendMessage('TIMESYNC', {
            tc1: Date.now() * 1_000_000,
            ts1: pkt.fields.ts1,
            target_system: pkt.sysId,
            target_component: pkt.compId,
          });
        }
        break;

      case 'REQUEST_DATA_STREAM':
        this.dataStreams.set(
          Number(pkt.fields.req_stream_id ?? 0),
          Number(pkt.fields.req_message_rate ?? 0),
        );
        break;

      case 'MISSION_REQUEST_LIST': {
        const mType = Number(pkt.fields.mission_type ?? 0);
        const items = this.missionItems.filter((it) => Number(it.mission_type ?? 0) === mType);
        this.sendMessage('MISSION_COUNT', {
          target_system: pkt.sysId,
          target_component: pkt.compId,
          count: items.length,
          mission_type: mType,
        });
        break;
      }

      case 'MISSION_REQUEST_INT': {
        const seq = Number(pkt.fields.seq ?? 0);
        const mType = Number(pkt.fields.mission_type ?? 0);
        const items = this.missionItems.filter((it) => Number(it.mission_type ?? 0) === mType);
        const item = items[seq];
        if (item) {
          this.sendMessage('MISSION_ITEM_INT', {
            ...item,
            target_system: pkt.sysId,
            target_component: pkt.compId,
            seq,
            mission_type: mType,
          });
        }
        break;
      }

      case 'MISSION_COUNT': {
        this.pendingUploadCount = Number(pkt.fields.count ?? 0);
        this.pendingUploadMissionType = Number(pkt.fields.mission_type ?? 0);
        this.pendingUploadItems = [];
        if (this.pendingUploadCount === 0) {
          this.missionItems = this.missionItems.filter((it) => Number(it.mission_type ?? 0) !== this.pendingUploadMissionType);
          this.sendMessage('MISSION_ACK', {
            target_system: pkt.sysId,
            target_component: pkt.compId,
            type: 0, // MAV_MISSION_ACCEPTED
            mission_type: this.pendingUploadMissionType,
          });
        } else {
          this.sendMessage('MISSION_REQUEST_INT', {
            target_system: pkt.sysId,
            target_component: pkt.compId,
            seq: 0,
            mission_type: this.pendingUploadMissionType,
          });
        }
        break;
      }

      case 'MISSION_ITEM_INT': {
        this.pendingUploadItems.push({ ...pkt.fields });
        if (this.pendingUploadItems.length < this.pendingUploadCount) {
          this.sendMessage('MISSION_REQUEST_INT', {
            target_system: pkt.sysId,
            target_component: pkt.compId,
            seq: this.pendingUploadItems.length,
            mission_type: this.pendingUploadMissionType,
          });
        } else {
          this.missionItems = [
            ...this.missionItems.filter((it) => Number(it.mission_type ?? 0) !== this.pendingUploadMissionType),
            ...this.pendingUploadItems,
          ];
          this.sendMessage('MISSION_ACK', {
            target_system: pkt.sysId,
            target_component: pkt.compId,
            type: 0,
            mission_type: this.pendingUploadMissionType,
          });
        }
        break;
      }

      case 'MISSION_CLEAR_ALL': {
        const mType = Number(pkt.fields.mission_type ?? 0);
        this.missionItems = this.missionItems.filter((it) => Number(it.mission_type ?? 0) !== mType);
        this.sendMessage('MISSION_ACK', {
          target_system: pkt.sysId,
          target_component: pkt.compId,
          type: 0,
          mission_type: mType,
        });
        break;
      }

      case 'MISSION_SET_CURRENT': {
        this.currentMissionSeq = Number(pkt.fields.seq ?? 0);
        this.sendMessage('MISSION_CURRENT', {
          seq: this.currentMissionSeq,
          total: this.missionItems.length,
        });
        break;
      }

      case 'LOG_REQUEST_LIST':
        if (this.logs.length === 0) {
          this.sendMessage('LOG_ENTRY', { id: 0, num_logs: 0, last_log_num: 0, time_utc: 0, size: 0 });
          break;
        }
        for (let i = 0; i < this.logs.length; i++) {
          const l = this.logs[i]!;
          this.sendMessage('LOG_ENTRY', {
            id: l.id,
            num_logs: this.logs.length,
            last_log_num: this.logs[this.logs.length - 1]!.id,
            time_utc: l.timeUtc,
            size: l.data.length,
          });
        }
        break;

      case 'LOG_REQUEST_DATA': {
        const id = Number(pkt.fields.id ?? 0);
        const ofs = Number(pkt.fields.ofs ?? 0);
        const count = Number(pkt.fields.count ?? 90);
        const log = this.logs.find((l) => l.id === id);
        if (log) {
          const slice = log.data.subarray(ofs, Math.min(log.data.length, ofs + count));
          const padded = new Array<number>(90).fill(0);
          for (let i = 0; i < slice.length; i++) padded[i] = slice[i]!;
          this.sendMessage('LOG_DATA', {
            id: log.id,
            ofs,
            count: slice.length,
            data: padded,
          });
        }
        break;
      }

      case 'LOG_ERASE':
        this.logs = [];
        break;

      case 'OPEN_DRONE_ID_BASIC_ID': case 'OPEN_DRONE_ID_SYSTEM_UPDATE':
      case 'LOGGING_ACK':
      case 'MANUAL_CONTROL': case 'OPEN_DRONE_ID_OPERATOR_ID': case 'OPEN_DRONE_ID_SELF_ID': case 'OPEN_DRONE_ID_SYSTEM':
        this.receivedInputs.push({name:pkt.msgName,fields:pkt.fields});
        break;
      case 'GPS_RTCM_DATA': {
        const len = Number(pkt.fields.len ?? 0);
        const raw = (pkt.fields.data as number[]) ?? [];
        this.receivedRtcmFragments.push({
          flags: Number(pkt.fields.flags ?? 0),
          len,
          data: Uint8Array.from(raw.slice(0, len)),
        });
        break;
      }

      case 'TERRAIN_DATA':
        this.receivedTerrainTiles.push({
          lat: Number(pkt.fields.lat ?? 0),
          lon: Number(pkt.fields.lon ?? 0),
          gridbit: Number(pkt.fields.gridbit ?? 0),
          data: ((pkt.fields.data as number[]) ?? []).slice(0, 16),
        });
        break;

      case 'FILE_TRANSFER_PROTOCOL':
        this.handleMavftp(pkt);
        break;

      case 'PARAM_EXT_REQUEST_LIST':
        for (let i = 0; i < this.extParams.length; i++) {
          const ep = this.extParams[i]!;
          this.sendMessage('PARAM_EXT_VALUE', {
            param_id: ep.name,
            param_value: ep.value,
            param_type: ep.type,
            param_count: this.extParams.length,
            param_index: i,
          });
        }
        break;

      case 'PARAM_EXT_SET': {
        const id = String(pkt.fields.param_id ?? '');
        const val = String(pkt.fields.param_value ?? '');
        const ep = this.extParams.find((x) => x.name === id);
        if (ep) {
          ep.value = val;
          this.sendMessage('PARAM_EXT_ACK', {
            param_id: ep.name,
            param_value: ep.value,
            param_type: ep.type,
            param_result: 0, // PARAM_ACK_ACCEPTED
          });
        } else {
          this.sendMessage('PARAM_EXT_ACK', {
            param_id: id,
            param_value: val,
            param_type: 11,
            param_result: 2, // PARAM_ACK_FAILED
          });
        }
        break;
      }
    }
  }

  private handleCommand(pkt: ParsedMavlinkPacket): void {
    const command = Number(pkt.fields.command ?? 0);
    const p1 = Number(pkt.fields.param1 ?? 0);
    const p2 = Number(pkt.fields.param2 ?? 0);
    const p3 = Number(pkt.fields.param3 ?? 0);
    const p5 = Number(pkt.fields.param5 ?? 0);
    const p6 = Number(pkt.fields.param6 ?? 0);
    const isCommandInt = pkt.msgName === 'COMMAND_INT';
    this.receivedCommands.push({
      command,
      params: [
        p1,
        p2,
        p3,
        Number(pkt.fields.param4 ?? 0),
        Number((isCommandInt ? pkt.fields.x : pkt.fields.param5) ?? 0),
        Number((isCommandInt ? pkt.fields.y : pkt.fields.param6) ?? 0),
        Number((isCommandInt ? pkt.fields.z : pkt.fields.param7) ?? 0),
      ],
      msgName: pkt.msgName,
    });

    const ack = (result: number, progress = 0) => {
      this.sendMessage('COMMAND_ACK', {
        command,
        result,
        progress,
        result_param2: 0,
        target_system: pkt.sysId,
        target_component: pkt.compId,
      });
    };

    // MAV_CMD_REQUEST_MESSAGE (512)
    if (command === 512) {
      if (p1 === 148) {
        ack(0);
        this.sendMessage('AUTOPILOT_VERSION', {
          capabilities: this.capabilities,
          flight_sw_version: (4 << 24) | (5 << 16) | (1 << 8),
          middleware_sw_version: 0,
          os_sw_version: 0,
          board_version: 1,
          vendor_id: 0x2dae,
          product_id: 0x1016,
          uid: 123456789,
        });
        return;
      }
      if (p1 === 242) {
        ack(0);
        this.sendMessage('HOME_POSITION', {
          latitude: 374219999,
          longitude: -1220840575,
          altitude: 20000,
          x: 0,
          y: 0,
          z: 0,
          q: [1, 0, 0, 0],
        });
        return;
      }
      ack(0);
      return;
    }

    // MAV_CMD_SET_MESSAGE_INTERVAL (511)
    if (command === 511) {
      this.messageIntervals.set(p1, p2);
      ack(0);
      return;
    }

    // MAV_CMD_DO_SET_MODE (176)
    if (command === 176) {
      if (this.firmware === 'px4') {
        this.customMode = ((p2 & 0xff) << 16) | ((p3 & 0xff) << 24);
      } else {
        this.customMode = p2;
      }
      ack(0);
      this.emitHeartbeat();
      return;
    }

    // MAV_CMD_COMPONENT_ARM_DISARM (400)
    if (command === 400) {
      this.armed = p1 >= 0.5;
      ack(0);
      this.emitHeartbeat();
      return;
    }

    // MAV_CMD_PREFLIGHT_CALIBRATION (241)
    if (command === 241) {
      if (this.opts.calibrationMode === 'fail_ack') {
        ack(4); // FAILED
        return;
      }
      if (this.opts.calibrationMode === 'fail_timeout') {
        return; // Drop ACK intentionally
      }
      ack(5, 0); // IN_PROGRESS
      if (p5 === 1) {
        // 6-axis accel calibration
        this.accelCalStep = 1;
        this.sendMessage('COMMAND_LONG', {
          target_system: pkt.sysId,
          target_component: pkt.compId,
          command: 42429, // MAV_CMD_ACCELCAL_VEHICLE_POS
          confirmation: 0,
          param1: 1, // LEVEL
        });
        return;
      }
      setTimeout(() => {
        this.sendMessage('STATUSTEXT', { severity: 6, text: 'Calibration successful' });
        ack(0, 100);
      }, 20);
      return;
    }

    // MAV_CMD_ACCELCAL_VEHICLE_POS (42429) response from GCS
    if (command === 42429) {
      ack(0);
      this.accelCalStep++;
      if (this.accelCalStep <= 6) {
        this.sendMessage('COMMAND_LONG', {
          target_system: pkt.sysId,
          target_component: pkt.compId,
          command: 42429,
          confirmation: 0,
          param1: this.accelCalStep,
        });
      } else {
        this.sendMessage('COMMAND_LONG', {
          target_system: pkt.sysId,
          target_component: pkt.compId,
          command: 42429,
          confirmation: 0,
          param1: 16777215, // ACCELCAL_VEHICLE_POS_SUCCESS
        });
        this.sendMessage('COMMAND_ACK', {
          command: 241,
          result: 0,
          progress: 100,
          target_system: pkt.sysId,
          target_component: pkt.compId,
        });
      }
      return;
    }

    // MAV_CMD_DO_START_MAG_CAL (42424)
    if (command === 42424) {
      ack(0);
      setTimeout(() => {
        this.sendMessage('MAG_CAL_PROGRESS', {
          compass_id: 0,
          cal_mask: 1,
          cal_status: 2,
          attempt: 1,
          completion_pct: 50,
        });
      }, 10);
      setTimeout(() => {
        this.sendMessage('MAG_CAL_REPORT', {
          compass_id: 0,
          cal_mask: 1,
          cal_status: 4, // MAG_CAL_SUCCESS
          autosaved: 1,
          fitness: 12.5,
          ofs_x: 10,
          ofs_y: -5,
          ofs_z: 3,
        });
      }, 25);
      return;
    }

    if (command === 42425 || command === 42426) {
      ack(0);
      return;
    }

    ack(0);
  }

  private handleMavftp(pkt: ParsedMavlinkPacket): void {
    const raw = (pkt.fields.payload as number[]) ?? [];
    if (raw.length < 12) return;
    const buf = Uint8Array.from(raw);
    const view = new DataView(buf.buffer);
    const seq = view.getUint16(0, true);
    const session = buf[2]!;
    const opcode = buf[3]!;
    const size = buf[4]!;
    const offset = view.getUint32(8, true);

    const makeReply = (replyOpcode: number, replySession: number, payloadData: Uint8Array): number[] => {
      const out = new Uint8Array(251);
      const ov = new DataView(out.buffer);
      ov.setUint16(0, (seq + 1) & 0xffff, true);
      out[2] = replySession;
      out[3] = replyOpcode;
      out[4] = payloadData.length;
      out[5] = opcode; // req_opcode
      ov.setUint32(8, offset, true);
      out.set(payloadData.subarray(0, 239), 12);
      return Array.from(out);
    };

    const sendFtp = (payloadArr: number[]) => {
      this.sendMessage('FILE_TRANSFER_PROTOCOL', {
        target_network: 0,
        target_system: pkt.sysId,
        target_component: pkt.compId,
        payload: payloadArr,
      });
    };

    // OpenFileRO (4)
    if (opcode === 4) {
      const pathBytes = buf.subarray(12, 12 + size);
      const filePath = new TextDecoder().decode(pathBytes).replace(/\0+$/, '');
      const fileData = this.files[filePath];
      if (!fileData) {
        sendFtp(makeReply(129, 0, new Uint8Array([10]))); // NAK FileNotFound (10)
        return;
      }
      const sid = this.nextMavftpSession++;
      this.openMavftpFiles.set(sid, fileData);
      const szBuf = new Uint8Array(4);
      new DataView(szBuf.buffer).setUint32(0, fileData.length, true);
      sendFtp(makeReply(128, sid, szBuf)); // ACK
      return;
    }

    // ReadFile (5)
    if (opcode === 5) {
      const fileData = this.openMavftpFiles.get(session);
      if (!fileData) {
        sendFtp(makeReply(129, session, new Uint8Array([4]))); // InvalidSession
        return;
      }
      if (offset >= fileData.length) {
        sendFtp(makeReply(129, session, new Uint8Array([6]))); // EOF (6)
        return;
      }
      const chunk = fileData.subarray(offset, Math.min(fileData.length, offset + Math.min(size || 239, 239)));
      sendFtp(makeReply(128, session, chunk));
      return;
    }

    // ListDirectory (3)
    if (opcode === 3) {
      const dirPath = new TextDecoder().decode(buf.subarray(12, 12 + size)).replace(/\0+$/, '') || '/';
      if (offset > 0) {
        sendFtp(makeReply(129, 0, new Uint8Array([6]))); // EOF
        return;
      }
      const prefix = dirPath === '/' ? '/' : `${dirPath}/`;
      const items: string[] = [];
      for (const f of Object.keys(this.files)) {
        if (f.startsWith(prefix)) {
          const rest = f.slice(prefix.length);
          if (!rest.includes('/')) {
            items.push(`F${rest}\t${this.files[f]!.length}`);
          }
        }
      }
      for (const d of this.mavftpDirs) {
        if (d.startsWith(prefix)) {
          const rest = d.slice(prefix.length);
          if (rest && !rest.includes('/')) items.push(`D${rest}`);
        }
      }
      const payloadBytes = new TextEncoder().encode(items.join('\0'));
      sendFtp(makeReply(128, 0, payloadBytes));
      return;
    }

    // CreateFile (6)
    if (opcode === 6) {
      const filePath = new TextDecoder().decode(buf.subarray(12, 12 + size)).replace(/\0+$/, '');
      const sid = this.nextMavftpSession++;
      this.openMavftpWrite.set(sid, { path: filePath, chunks: [] });
      this.files[filePath] = new Uint8Array(0);
      sendFtp(makeReply(128, sid, new Uint8Array(0)));
      return;
    }

    // WriteFile (7)
    if (opcode === 7) {
      const w = this.openMavftpWrite.get(session);
      if (!w) {
        sendFtp(makeReply(129, session, new Uint8Array([6])));
        return;
      }
      const chunk = buf.slice(12, 12 + size);
      w.chunks.push(chunk);
      const total = w.chunks.reduce((s, c) => s + c.length, 0);
      const merged = new Uint8Array(total);
      let p = 0;
      for (const c of w.chunks) {
        merged.set(c, p);
        p += c.length;
      }
      this.files[w.path] = merged;
      sendFtp(makeReply(128, session, new Uint8Array(0)));
      return;
    }

    // RemoveFile (8)
    if (opcode === 8) {
      const filePath = new TextDecoder().decode(buf.subarray(12, 12 + size)).replace(/\0+$/, '');
      delete this.files[filePath];
      sendFtp(makeReply(128, 0, new Uint8Array(0)));
      return;
    }

    // CreateDirectory (9)
    if (opcode === 9) {
      const dirPath = new TextDecoder().decode(buf.subarray(12, 12 + size)).replace(/\0+$/, '');
      this.mavftpDirs.add(dirPath);
      sendFtp(makeReply(128, 0, new Uint8Array(0)));
      return;
    }

    // RemoveDirectory (10)
    if (opcode === 10) {
      const dirPath = new TextDecoder().decode(buf.subarray(12, 12 + size)).replace(/\0+$/, '');
      this.mavftpDirs.delete(dirPath);
      sendFtp(makeReply(128, 0, new Uint8Array(0)));
      return;
    }

    // CalcFileCRC32 (14)
    if (opcode === 14) {
      const filePath = new TextDecoder().decode(buf.subarray(12, 12 + size)).replace(/\0+$/, '');
      const f = this.files[filePath];
      if (!f) {
        sendFtp(makeReply(129, 0, new Uint8Array([10])));
        return;
      }
      const out = new Uint8Array(4);
      new DataView(out.buffer).setUint32(0, f.length, true);
      sendFtp(makeReply(128, 0, out));
      return;
    }

    // TerminateSession (1)
    if (opcode === 1) {
      this.openMavftpFiles.delete(session);
      this.openMavftpWrite.delete(session);
      sendFtp(makeReply(128, session, new Uint8Array(0)));
      return;
    }

    // ResetSessions (2)
    if (opcode === 2) {
      this.openMavftpFiles.clear();
      sendFtp(makeReply(128, 0, new Uint8Array(0)));
    }
  }
}
