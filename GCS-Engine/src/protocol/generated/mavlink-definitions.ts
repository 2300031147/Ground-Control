// AUTO-GENERATED from third-party/mavlink/message_definitions/v1.0/ardupilotmega.xml
// Source commit: ef5e12c9bdff60818a8852897ec794ef698ea630 (MIT-licensed generated output)
// Do not edit manually; regenerate via: npm run generate:mavlink

export interface MavFieldDef {
  readonly name: string;
  readonly type: string;
  readonly baseType: string;
  readonly arrayLength: number;
  readonly elementSize: number;
  readonly byteLength: number;
  readonly offset: number;
  readonly isExtension: boolean;
  readonly units?: string;
  readonly enumName?: string;
  readonly invalid?: string;
}

export interface MavMessageDef {
  readonly id: number;
  readonly name: string;
  readonly dialect: string;
  readonly crcExtra: number;
  readonly baseLength: number;
  readonly fullLength: number;
  readonly fields: readonly MavFieldDef[];
}

export const GENERATED_MESSAGES: readonly MavMessageDef[] = [
  {
    "id": 0,
    "name": "HEARTBEAT",
    "dialect": "minimal",
    "crcExtra": 50,
    "baseLength": 9,
    "fullLength": 9,
    "fields": [
      {
        "name": "custom_mode",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "type",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 4,
        "isExtension": false,
        "enumName": "MAV_TYPE"
      },
      {
        "name": "autopilot",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 5,
        "isExtension": false,
        "enumName": "MAV_AUTOPILOT"
      },
      {
        "name": "base_mode",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 6,
        "isExtension": false,
        "enumName": "MAV_MODE_FLAG"
      },
      {
        "name": "system_status",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 7,
        "isExtension": false,
        "enumName": "MAV_STATE"
      },
      {
        "name": "mavlink_version",
        "type": "uint8_t_mavlink_version",
        "baseType": "uint8_t_mavlink_version",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 8,
        "isExtension": false
      }
    ]
  },
  {
    "id": 1,
    "name": "SYS_STATUS",
    "dialect": "common",
    "crcExtra": 124,
    "baseLength": 31,
    "fullLength": 43,
    "fields": [
      {
        "name": "onboard_control_sensors_present",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "enumName": "MAV_SYS_STATUS_SENSOR"
      },
      {
        "name": "onboard_control_sensors_enabled",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "enumName": "MAV_SYS_STATUS_SENSOR"
      },
      {
        "name": "onboard_control_sensors_health",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "enumName": "MAV_SYS_STATUS_SENSOR"
      },
      {
        "name": "load",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 12,
        "isExtension": false,
        "units": "d%"
      },
      {
        "name": "voltage_battery",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 14,
        "isExtension": false,
        "units": "mV",
        "invalid": "UINT16_MAX"
      },
      {
        "name": "current_battery",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 16,
        "isExtension": false,
        "units": "cA",
        "invalid": "-1"
      },
      {
        "name": "drop_rate_comm",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 18,
        "isExtension": false,
        "units": "c%"
      },
      {
        "name": "errors_comm",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 20,
        "isExtension": false
      },
      {
        "name": "errors_count1",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 22,
        "isExtension": false
      },
      {
        "name": "errors_count2",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 24,
        "isExtension": false
      },
      {
        "name": "errors_count3",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 26,
        "isExtension": false
      },
      {
        "name": "errors_count4",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 28,
        "isExtension": false
      },
      {
        "name": "battery_remaining",
        "type": "int8_t",
        "baseType": "int8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 30,
        "isExtension": false,
        "units": "%",
        "invalid": "-1"
      },
      {
        "name": "onboard_control_sensors_present_extended",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 31,
        "isExtension": true,
        "enumName": "MAV_SYS_STATUS_SENSOR_EXTENDED"
      },
      {
        "name": "onboard_control_sensors_enabled_extended",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 35,
        "isExtension": true,
        "enumName": "MAV_SYS_STATUS_SENSOR_EXTENDED"
      },
      {
        "name": "onboard_control_sensors_health_extended",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 39,
        "isExtension": true,
        "enumName": "MAV_SYS_STATUS_SENSOR_EXTENDED"
      }
    ]
  },
  {
    "id": 2,
    "name": "SYSTEM_TIME",
    "dialect": "common",
    "crcExtra": 137,
    "baseLength": 12,
    "fullLength": 12,
    "fields": [
      {
        "name": "time_unix_usec",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "time_boot_ms",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "ms"
      }
    ]
  },
  {
    "id": 4,
    "name": "PING",
    "dialect": "common",
    "crcExtra": 237,
    "baseLength": 14,
    "fullLength": 14,
    "fields": [
      {
        "name": "time_usec",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "seq",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 12,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 13,
        "isExtension": false
      }
    ]
  },
  {
    "id": 5,
    "name": "CHANGE_OPERATOR_CONTROL",
    "dialect": "common",
    "crcExtra": 217,
    "baseLength": 28,
    "fullLength": 28,
    "fields": [
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "control_request",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 1,
        "isExtension": false
      },
      {
        "name": "version",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 2,
        "isExtension": false
      },
      {
        "name": "passkey",
        "type": "char[25]",
        "baseType": "char",
        "arrayLength": 25,
        "elementSize": 1,
        "byteLength": 25,
        "offset": 3,
        "isExtension": false
      }
    ]
  },
  {
    "id": 6,
    "name": "CHANGE_OPERATOR_CONTROL_ACK",
    "dialect": "common",
    "crcExtra": 104,
    "baseLength": 3,
    "fullLength": 3,
    "fields": [
      {
        "name": "gcs_system_id",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "control_request",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 1,
        "isExtension": false
      },
      {
        "name": "ack",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 2,
        "isExtension": false
      }
    ]
  },
  {
    "id": 7,
    "name": "AUTH_KEY",
    "dialect": "common",
    "crcExtra": 119,
    "baseLength": 32,
    "fullLength": 32,
    "fields": [
      {
        "name": "key",
        "type": "char[32]",
        "baseType": "char",
        "arrayLength": 32,
        "elementSize": 1,
        "byteLength": 32,
        "offset": 0,
        "isExtension": false
      }
    ]
  },
  {
    "id": 8,
    "name": "LINK_NODE_STATUS",
    "dialect": "common",
    "crcExtra": 117,
    "baseLength": 36,
    "fullLength": 36,
    "fields": [
      {
        "name": "timestamp",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "tx_rate",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "bytes/s"
      },
      {
        "name": "rx_rate",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "bytes/s"
      },
      {
        "name": "messages_sent",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false
      },
      {
        "name": "messages_received",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false
      },
      {
        "name": "messages_lost",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false
      },
      {
        "name": "rx_parse_err",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 28,
        "isExtension": false,
        "units": "bytes"
      },
      {
        "name": "tx_overflows",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 30,
        "isExtension": false,
        "units": "bytes"
      },
      {
        "name": "rx_overflows",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 32,
        "isExtension": false,
        "units": "bytes"
      },
      {
        "name": "tx_buf",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 34,
        "isExtension": false,
        "units": "%"
      },
      {
        "name": "rx_buf",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 35,
        "isExtension": false,
        "units": "%"
      }
    ]
  },
  {
    "id": 11,
    "name": "SET_MODE",
    "dialect": "common",
    "crcExtra": 89,
    "baseLength": 6,
    "fullLength": 6,
    "fields": [
      {
        "name": "custom_mode",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 4,
        "isExtension": false
      },
      {
        "name": "base_mode",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 5,
        "isExtension": false,
        "enumName": "MAV_MODE_FLAG"
      }
    ]
  },
  {
    "id": 20,
    "name": "PARAM_REQUEST_READ",
    "dialect": "common",
    "crcExtra": 214,
    "baseLength": 20,
    "fullLength": 20,
    "fields": [
      {
        "name": "param_index",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 0,
        "isExtension": false,
        "invalid": "-1"
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 2,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 3,
        "isExtension": false
      },
      {
        "name": "param_id",
        "type": "char[16]",
        "baseType": "char",
        "arrayLength": 16,
        "elementSize": 1,
        "byteLength": 16,
        "offset": 4,
        "isExtension": false
      }
    ]
  },
  {
    "id": 21,
    "name": "PARAM_REQUEST_LIST",
    "dialect": "common",
    "crcExtra": 159,
    "baseLength": 2,
    "fullLength": 2,
    "fields": [
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 1,
        "isExtension": false
      }
    ]
  },
  {
    "id": 22,
    "name": "PARAM_VALUE",
    "dialect": "common",
    "crcExtra": 220,
    "baseLength": 25,
    "fullLength": 25,
    "fields": [
      {
        "name": "param_value",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "param_count",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 4,
        "isExtension": false
      },
      {
        "name": "param_index",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 6,
        "isExtension": false
      },
      {
        "name": "param_id",
        "type": "char[16]",
        "baseType": "char",
        "arrayLength": 16,
        "elementSize": 1,
        "byteLength": 16,
        "offset": 8,
        "isExtension": false
      },
      {
        "name": "param_type",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 24,
        "isExtension": false,
        "enumName": "MAV_PARAM_TYPE"
      }
    ]
  },
  {
    "id": 23,
    "name": "PARAM_SET",
    "dialect": "common",
    "crcExtra": 168,
    "baseLength": 23,
    "fullLength": 23,
    "fields": [
      {
        "name": "param_value",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 4,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 5,
        "isExtension": false
      },
      {
        "name": "param_id",
        "type": "char[16]",
        "baseType": "char",
        "arrayLength": 16,
        "elementSize": 1,
        "byteLength": 16,
        "offset": 6,
        "isExtension": false
      },
      {
        "name": "param_type",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 22,
        "isExtension": false,
        "enumName": "MAV_PARAM_TYPE"
      }
    ]
  },
  {
    "id": 24,
    "name": "GPS_RAW_INT",
    "dialect": "common",
    "crcExtra": 24,
    "baseLength": 30,
    "fullLength": 52,
    "fields": [
      {
        "name": "time_usec",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "lat",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "lon",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "alt",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "mm"
      },
      {
        "name": "eph",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 20,
        "isExtension": false,
        "invalid": "UINT16_MAX"
      },
      {
        "name": "epv",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 22,
        "isExtension": false,
        "invalid": "UINT16_MAX"
      },
      {
        "name": "vel",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 24,
        "isExtension": false,
        "units": "cm/s",
        "invalid": "UINT16_MAX"
      },
      {
        "name": "cog",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 26,
        "isExtension": false,
        "units": "cdeg",
        "invalid": "UINT16_MAX"
      },
      {
        "name": "fix_type",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 28,
        "isExtension": false,
        "enumName": "GPS_FIX_TYPE"
      },
      {
        "name": "satellites_visible",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 29,
        "isExtension": false,
        "invalid": "UINT8_MAX"
      },
      {
        "name": "alt_ellipsoid",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 30,
        "isExtension": true,
        "units": "mm"
      },
      {
        "name": "h_acc",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 34,
        "isExtension": true,
        "units": "mm"
      },
      {
        "name": "v_acc",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 38,
        "isExtension": true,
        "units": "mm"
      },
      {
        "name": "vel_acc",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 42,
        "isExtension": true,
        "units": "mm/s"
      },
      {
        "name": "hdg_acc",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 46,
        "isExtension": true,
        "units": "degE5"
      },
      {
        "name": "yaw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 50,
        "isExtension": true,
        "units": "cdeg",
        "invalid": "0"
      }
    ]
  },
  {
    "id": 25,
    "name": "GPS_STATUS",
    "dialect": "common",
    "crcExtra": 23,
    "baseLength": 101,
    "fullLength": 101,
    "fields": [
      {
        "name": "satellites_visible",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "satellite_prn",
        "type": "uint8_t[20]",
        "baseType": "uint8_t",
        "arrayLength": 20,
        "elementSize": 1,
        "byteLength": 20,
        "offset": 1,
        "isExtension": false
      },
      {
        "name": "satellite_used",
        "type": "uint8_t[20]",
        "baseType": "uint8_t",
        "arrayLength": 20,
        "elementSize": 1,
        "byteLength": 20,
        "offset": 21,
        "isExtension": false
      },
      {
        "name": "satellite_elevation",
        "type": "uint8_t[20]",
        "baseType": "uint8_t",
        "arrayLength": 20,
        "elementSize": 1,
        "byteLength": 20,
        "offset": 41,
        "isExtension": false,
        "units": "deg"
      },
      {
        "name": "satellite_azimuth",
        "type": "uint8_t[20]",
        "baseType": "uint8_t",
        "arrayLength": 20,
        "elementSize": 1,
        "byteLength": 20,
        "offset": 61,
        "isExtension": false,
        "units": "deg"
      },
      {
        "name": "satellite_snr",
        "type": "uint8_t[20]",
        "baseType": "uint8_t",
        "arrayLength": 20,
        "elementSize": 1,
        "byteLength": 20,
        "offset": 81,
        "isExtension": false,
        "units": "dB"
      }
    ]
  },
  {
    "id": 26,
    "name": "SCALED_IMU",
    "dialect": "common",
    "crcExtra": 170,
    "baseLength": 22,
    "fullLength": 24,
    "fields": [
      {
        "name": "time_boot_ms",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "xacc",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 4,
        "isExtension": false,
        "units": "mG"
      },
      {
        "name": "yacc",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 6,
        "isExtension": false,
        "units": "mG"
      },
      {
        "name": "zacc",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 8,
        "isExtension": false,
        "units": "mG"
      },
      {
        "name": "xgyro",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 10,
        "isExtension": false,
        "units": "mrad/s"
      },
      {
        "name": "ygyro",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 12,
        "isExtension": false,
        "units": "mrad/s"
      },
      {
        "name": "zgyro",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 14,
        "isExtension": false,
        "units": "mrad/s"
      },
      {
        "name": "xmag",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 16,
        "isExtension": false,
        "units": "mgauss"
      },
      {
        "name": "ymag",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 18,
        "isExtension": false,
        "units": "mgauss"
      },
      {
        "name": "zmag",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 20,
        "isExtension": false,
        "units": "mgauss"
      },
      {
        "name": "temperature",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 22,
        "isExtension": true,
        "units": "cdegC"
      }
    ]
  },
  {
    "id": 27,
    "name": "RAW_IMU",
    "dialect": "common",
    "crcExtra": 144,
    "baseLength": 26,
    "fullLength": 29,
    "fields": [
      {
        "name": "time_usec",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "xacc",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 8,
        "isExtension": false
      },
      {
        "name": "yacc",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 10,
        "isExtension": false
      },
      {
        "name": "zacc",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 12,
        "isExtension": false
      },
      {
        "name": "xgyro",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 14,
        "isExtension": false
      },
      {
        "name": "ygyro",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 16,
        "isExtension": false
      },
      {
        "name": "zgyro",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 18,
        "isExtension": false
      },
      {
        "name": "xmag",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 20,
        "isExtension": false
      },
      {
        "name": "ymag",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 22,
        "isExtension": false
      },
      {
        "name": "zmag",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 24,
        "isExtension": false
      },
      {
        "name": "id",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 26,
        "isExtension": true
      },
      {
        "name": "temperature",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 27,
        "isExtension": true,
        "units": "cdegC"
      }
    ]
  },
  {
    "id": 28,
    "name": "RAW_PRESSURE",
    "dialect": "common",
    "crcExtra": 67,
    "baseLength": 16,
    "fullLength": 16,
    "fields": [
      {
        "name": "time_usec",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "press_abs",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 8,
        "isExtension": false
      },
      {
        "name": "press_diff1",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 10,
        "isExtension": false,
        "invalid": "0"
      },
      {
        "name": "press_diff2",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 12,
        "isExtension": false,
        "invalid": "0"
      },
      {
        "name": "temperature",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 14,
        "isExtension": false
      }
    ]
  },
  {
    "id": 29,
    "name": "SCALED_PRESSURE",
    "dialect": "common",
    "crcExtra": 115,
    "baseLength": 14,
    "fullLength": 16,
    "fields": [
      {
        "name": "time_boot_ms",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "press_abs",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "hPa",
        "invalid": "0"
      },
      {
        "name": "press_diff",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "hPa",
        "invalid": "0"
      },
      {
        "name": "temperature",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 12,
        "isExtension": false,
        "units": "cdegC"
      },
      {
        "name": "temperature_press_diff",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 14,
        "isExtension": true,
        "units": "cdegC",
        "invalid": "0"
      }
    ]
  },
  {
    "id": 30,
    "name": "ATTITUDE",
    "dialect": "common",
    "crcExtra": 39,
    "baseLength": 28,
    "fullLength": 28,
    "fields": [
      {
        "name": "time_boot_ms",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "roll",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "rad"
      },
      {
        "name": "pitch",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "rad"
      },
      {
        "name": "yaw",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "rad"
      },
      {
        "name": "rollspeed",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "rad/s"
      },
      {
        "name": "pitchspeed",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "units": "rad/s"
      },
      {
        "name": "yawspeed",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false,
        "units": "rad/s"
      }
    ]
  },
  {
    "id": 31,
    "name": "ATTITUDE_QUATERNION",
    "dialect": "standard",
    "crcExtra": 246,
    "baseLength": 32,
    "fullLength": 48,
    "fields": [
      {
        "name": "time_boot_ms",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "q1",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false
      },
      {
        "name": "q2",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false
      },
      {
        "name": "q3",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false
      },
      {
        "name": "q4",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false
      },
      {
        "name": "rollspeed",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "units": "rad/s"
      },
      {
        "name": "pitchspeed",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false,
        "units": "rad/s"
      },
      {
        "name": "yawspeed",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 28,
        "isExtension": false,
        "units": "rad/s"
      },
      {
        "name": "repr_offset_q",
        "type": "float[4]",
        "baseType": "float",
        "arrayLength": 4,
        "elementSize": 4,
        "byteLength": 16,
        "offset": 32,
        "isExtension": true,
        "invalid": "[0]"
      }
    ]
  },
  {
    "id": 32,
    "name": "LOCAL_POSITION_NED",
    "dialect": "common",
    "crcExtra": 185,
    "baseLength": 28,
    "fullLength": 28,
    "fields": [
      {
        "name": "time_boot_ms",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "x",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "y",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "z",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "vx",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "m/s"
      },
      {
        "name": "vy",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "units": "m/s"
      },
      {
        "name": "vz",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false,
        "units": "m/s"
      }
    ]
  },
  {
    "id": 33,
    "name": "GLOBAL_POSITION_INT",
    "dialect": "standard",
    "crcExtra": 104,
    "baseLength": 28,
    "fullLength": 28,
    "fields": [
      {
        "name": "time_boot_ms",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "lat",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "lon",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "alt",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "mm"
      },
      {
        "name": "relative_alt",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "mm"
      },
      {
        "name": "vx",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 20,
        "isExtension": false,
        "units": "cm/s"
      },
      {
        "name": "vy",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 22,
        "isExtension": false,
        "units": "cm/s"
      },
      {
        "name": "vz",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 24,
        "isExtension": false,
        "units": "cm/s"
      },
      {
        "name": "hdg",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 26,
        "isExtension": false,
        "units": "cdeg",
        "invalid": "UINT16_MAX"
      }
    ]
  },
  {
    "id": 34,
    "name": "RC_CHANNELS_SCALED",
    "dialect": "common",
    "crcExtra": 237,
    "baseLength": 22,
    "fullLength": 22,
    "fields": [
      {
        "name": "time_boot_ms",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "chan1_scaled",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 4,
        "isExtension": false,
        "invalid": "INT16_MAX"
      },
      {
        "name": "chan2_scaled",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 6,
        "isExtension": false,
        "invalid": "INT16_MAX"
      },
      {
        "name": "chan3_scaled",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 8,
        "isExtension": false,
        "invalid": "INT16_MAX"
      },
      {
        "name": "chan4_scaled",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 10,
        "isExtension": false,
        "invalid": "INT16_MAX"
      },
      {
        "name": "chan5_scaled",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 12,
        "isExtension": false,
        "invalid": "INT16_MAX"
      },
      {
        "name": "chan6_scaled",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 14,
        "isExtension": false,
        "invalid": "INT16_MAX"
      },
      {
        "name": "chan7_scaled",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 16,
        "isExtension": false,
        "invalid": "INT16_MAX"
      },
      {
        "name": "chan8_scaled",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 18,
        "isExtension": false,
        "invalid": "INT16_MAX"
      },
      {
        "name": "port",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 20,
        "isExtension": false
      },
      {
        "name": "rssi",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 21,
        "isExtension": false,
        "invalid": "UINT8_MAX"
      }
    ]
  },
  {
    "id": 35,
    "name": "RC_CHANNELS_RAW",
    "dialect": "common",
    "crcExtra": 244,
    "baseLength": 22,
    "fullLength": 22,
    "fields": [
      {
        "name": "time_boot_ms",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "chan1_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 4,
        "isExtension": false,
        "units": "us",
        "invalid": "UINT16_MAX"
      },
      {
        "name": "chan2_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 6,
        "isExtension": false,
        "units": "us",
        "invalid": "UINT16_MAX"
      },
      {
        "name": "chan3_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 8,
        "isExtension": false,
        "units": "us",
        "invalid": "UINT16_MAX"
      },
      {
        "name": "chan4_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 10,
        "isExtension": false,
        "units": "us",
        "invalid": "UINT16_MAX"
      },
      {
        "name": "chan5_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 12,
        "isExtension": false,
        "units": "us",
        "invalid": "UINT16_MAX"
      },
      {
        "name": "chan6_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 14,
        "isExtension": false,
        "units": "us",
        "invalid": "UINT16_MAX"
      },
      {
        "name": "chan7_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 16,
        "isExtension": false,
        "units": "us",
        "invalid": "UINT16_MAX"
      },
      {
        "name": "chan8_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 18,
        "isExtension": false,
        "units": "us",
        "invalid": "UINT16_MAX"
      },
      {
        "name": "port",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 20,
        "isExtension": false
      },
      {
        "name": "rssi",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 21,
        "isExtension": false,
        "invalid": "UINT8_MAX"
      }
    ]
  },
  {
    "id": 36,
    "name": "SERVO_OUTPUT_RAW",
    "dialect": "common",
    "crcExtra": 222,
    "baseLength": 21,
    "fullLength": 37,
    "fields": [
      {
        "name": "time_usec",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "servo1_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 4,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "servo2_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 6,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "servo3_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 8,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "servo4_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 10,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "servo5_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 12,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "servo6_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 14,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "servo7_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 16,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "servo8_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 18,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "port",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 20,
        "isExtension": false
      },
      {
        "name": "servo9_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 21,
        "isExtension": true,
        "units": "us"
      },
      {
        "name": "servo10_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 23,
        "isExtension": true,
        "units": "us"
      },
      {
        "name": "servo11_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 25,
        "isExtension": true,
        "units": "us"
      },
      {
        "name": "servo12_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 27,
        "isExtension": true,
        "units": "us"
      },
      {
        "name": "servo13_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 29,
        "isExtension": true,
        "units": "us"
      },
      {
        "name": "servo14_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 31,
        "isExtension": true,
        "units": "us"
      },
      {
        "name": "servo15_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 33,
        "isExtension": true,
        "units": "us"
      },
      {
        "name": "servo16_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 35,
        "isExtension": true,
        "units": "us"
      }
    ]
  },
  {
    "id": 37,
    "name": "MISSION_REQUEST_PARTIAL_LIST",
    "dialect": "common",
    "crcExtra": 212,
    "baseLength": 6,
    "fullLength": 7,
    "fields": [
      {
        "name": "start_index",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "end_index",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 2,
        "isExtension": false
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 4,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 5,
        "isExtension": false
      },
      {
        "name": "mission_type",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 6,
        "isExtension": true,
        "enumName": "MAV_MISSION_TYPE"
      }
    ]
  },
  {
    "id": 38,
    "name": "MISSION_WRITE_PARTIAL_LIST",
    "dialect": "common",
    "crcExtra": 9,
    "baseLength": 6,
    "fullLength": 7,
    "fields": [
      {
        "name": "start_index",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "end_index",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 2,
        "isExtension": false
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 4,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 5,
        "isExtension": false
      },
      {
        "name": "mission_type",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 6,
        "isExtension": true,
        "enumName": "MAV_MISSION_TYPE"
      }
    ]
  },
  {
    "id": 39,
    "name": "MISSION_ITEM",
    "dialect": "common",
    "crcExtra": 254,
    "baseLength": 37,
    "fullLength": 38,
    "fields": [
      {
        "name": "param1",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "param2",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false
      },
      {
        "name": "param3",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false
      },
      {
        "name": "param4",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false
      },
      {
        "name": "x",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false
      },
      {
        "name": "y",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false
      },
      {
        "name": "z",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false
      },
      {
        "name": "seq",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 28,
        "isExtension": false
      },
      {
        "name": "command",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 30,
        "isExtension": false,
        "enumName": "MAV_CMD"
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 32,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 33,
        "isExtension": false
      },
      {
        "name": "frame",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 34,
        "isExtension": false,
        "enumName": "MAV_FRAME"
      },
      {
        "name": "current",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 35,
        "isExtension": false
      },
      {
        "name": "autocontinue",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 36,
        "isExtension": false
      },
      {
        "name": "mission_type",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 37,
        "isExtension": true,
        "enumName": "MAV_MISSION_TYPE"
      }
    ]
  },
  {
    "id": 40,
    "name": "MISSION_REQUEST",
    "dialect": "common",
    "crcExtra": 230,
    "baseLength": 4,
    "fullLength": 5,
    "fields": [
      {
        "name": "seq",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 2,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 3,
        "isExtension": false
      },
      {
        "name": "mission_type",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 4,
        "isExtension": true,
        "enumName": "MAV_MISSION_TYPE"
      }
    ]
  },
  {
    "id": 41,
    "name": "MISSION_SET_CURRENT",
    "dialect": "common",
    "crcExtra": 28,
    "baseLength": 4,
    "fullLength": 4,
    "fields": [
      {
        "name": "seq",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 2,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 3,
        "isExtension": false
      }
    ]
  },
  {
    "id": 42,
    "name": "MISSION_CURRENT",
    "dialect": "common",
    "crcExtra": 28,
    "baseLength": 2,
    "fullLength": 18,
    "fields": [
      {
        "name": "seq",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "total",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 2,
        "isExtension": true,
        "invalid": "UINT16_MAX"
      },
      {
        "name": "mission_state",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 4,
        "isExtension": true,
        "enumName": "MISSION_STATE",
        "invalid": "0"
      },
      {
        "name": "mission_mode",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 5,
        "isExtension": true,
        "invalid": "0"
      },
      {
        "name": "mission_id",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 6,
        "isExtension": true,
        "invalid": "0"
      },
      {
        "name": "fence_id",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 10,
        "isExtension": true,
        "invalid": "0"
      },
      {
        "name": "rally_points_id",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 14,
        "isExtension": true,
        "invalid": "0"
      }
    ]
  },
  {
    "id": 43,
    "name": "MISSION_REQUEST_LIST",
    "dialect": "common",
    "crcExtra": 132,
    "baseLength": 2,
    "fullLength": 3,
    "fields": [
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 1,
        "isExtension": false
      },
      {
        "name": "mission_type",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 2,
        "isExtension": true,
        "enumName": "MAV_MISSION_TYPE"
      }
    ]
  },
  {
    "id": 44,
    "name": "MISSION_COUNT",
    "dialect": "common",
    "crcExtra": 221,
    "baseLength": 4,
    "fullLength": 9,
    "fields": [
      {
        "name": "count",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 2,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 3,
        "isExtension": false
      },
      {
        "name": "mission_type",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 4,
        "isExtension": true,
        "enumName": "MAV_MISSION_TYPE"
      },
      {
        "name": "opaque_id",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 5,
        "isExtension": true,
        "invalid": "0"
      }
    ]
  },
  {
    "id": 45,
    "name": "MISSION_CLEAR_ALL",
    "dialect": "common",
    "crcExtra": 232,
    "baseLength": 2,
    "fullLength": 3,
    "fields": [
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 1,
        "isExtension": false
      },
      {
        "name": "mission_type",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 2,
        "isExtension": true,
        "enumName": "MAV_MISSION_TYPE"
      }
    ]
  },
  {
    "id": 46,
    "name": "MISSION_ITEM_REACHED",
    "dialect": "common",
    "crcExtra": 11,
    "baseLength": 2,
    "fullLength": 2,
    "fields": [
      {
        "name": "seq",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 0,
        "isExtension": false
      }
    ]
  },
  {
    "id": 47,
    "name": "MISSION_ACK",
    "dialect": "common",
    "crcExtra": 153,
    "baseLength": 3,
    "fullLength": 8,
    "fields": [
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 1,
        "isExtension": false
      },
      {
        "name": "type",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 2,
        "isExtension": false,
        "enumName": "MAV_MISSION_RESULT"
      },
      {
        "name": "mission_type",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 3,
        "isExtension": true,
        "enumName": "MAV_MISSION_TYPE"
      },
      {
        "name": "opaque_id",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": true,
        "invalid": "0"
      }
    ]
  },
  {
    "id": 48,
    "name": "SET_GPS_GLOBAL_ORIGIN",
    "dialect": "common",
    "crcExtra": 41,
    "baseLength": 13,
    "fullLength": 21,
    "fields": [
      {
        "name": "latitude",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "longitude",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "altitude",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "mm"
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 12,
        "isExtension": false
      },
      {
        "name": "time_usec",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 13,
        "isExtension": true,
        "units": "us"
      }
    ]
  },
  {
    "id": 49,
    "name": "GPS_GLOBAL_ORIGIN",
    "dialect": "common",
    "crcExtra": 39,
    "baseLength": 12,
    "fullLength": 20,
    "fields": [
      {
        "name": "latitude",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "longitude",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "altitude",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "mm"
      },
      {
        "name": "time_usec",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 12,
        "isExtension": true,
        "units": "us"
      }
    ]
  },
  {
    "id": 50,
    "name": "PARAM_MAP_RC",
    "dialect": "common",
    "crcExtra": 78,
    "baseLength": 37,
    "fullLength": 37,
    "fields": [
      {
        "name": "param_value0",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "scale",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false
      },
      {
        "name": "param_value_min",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false
      },
      {
        "name": "param_value_max",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false
      },
      {
        "name": "param_index",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 16,
        "isExtension": false
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 18,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 19,
        "isExtension": false
      },
      {
        "name": "param_id",
        "type": "char[16]",
        "baseType": "char",
        "arrayLength": 16,
        "elementSize": 1,
        "byteLength": 16,
        "offset": 20,
        "isExtension": false
      },
      {
        "name": "parameter_rc_channel_index",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 36,
        "isExtension": false
      }
    ]
  },
  {
    "id": 51,
    "name": "MISSION_REQUEST_INT",
    "dialect": "common",
    "crcExtra": 196,
    "baseLength": 4,
    "fullLength": 5,
    "fields": [
      {
        "name": "seq",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 2,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 3,
        "isExtension": false
      },
      {
        "name": "mission_type",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 4,
        "isExtension": true,
        "enumName": "MAV_MISSION_TYPE"
      }
    ]
  },
  {
    "id": 54,
    "name": "SAFETY_SET_ALLOWED_AREA",
    "dialect": "common",
    "crcExtra": 15,
    "baseLength": 27,
    "fullLength": 27,
    "fields": [
      {
        "name": "p1x",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "p1y",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "p1z",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "p2x",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "p2y",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "p2z",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 24,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 25,
        "isExtension": false
      },
      {
        "name": "frame",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 26,
        "isExtension": false,
        "enumName": "MAV_FRAME"
      }
    ]
  },
  {
    "id": 55,
    "name": "SAFETY_ALLOWED_AREA",
    "dialect": "common",
    "crcExtra": 3,
    "baseLength": 25,
    "fullLength": 25,
    "fields": [
      {
        "name": "p1x",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "p1y",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "p1z",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "p2x",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "p2y",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "p2z",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "frame",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 24,
        "isExtension": false,
        "enumName": "MAV_FRAME"
      }
    ]
  },
  {
    "id": 61,
    "name": "ATTITUDE_QUATERNION_COV",
    "dialect": "common",
    "crcExtra": 167,
    "baseLength": 72,
    "fullLength": 72,
    "fields": [
      {
        "name": "time_usec",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "q",
        "type": "float[4]",
        "baseType": "float",
        "arrayLength": 4,
        "elementSize": 4,
        "byteLength": 16,
        "offset": 8,
        "isExtension": false
      },
      {
        "name": "rollspeed",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false,
        "units": "rad/s"
      },
      {
        "name": "pitchspeed",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 28,
        "isExtension": false,
        "units": "rad/s"
      },
      {
        "name": "yawspeed",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 32,
        "isExtension": false,
        "units": "rad/s"
      },
      {
        "name": "covariance",
        "type": "float[9]",
        "baseType": "float",
        "arrayLength": 9,
        "elementSize": 4,
        "byteLength": 36,
        "offset": 36,
        "isExtension": false,
        "invalid": "[NaN:]"
      }
    ]
  },
  {
    "id": 62,
    "name": "NAV_CONTROLLER_OUTPUT",
    "dialect": "common",
    "crcExtra": 183,
    "baseLength": 26,
    "fullLength": 26,
    "fields": [
      {
        "name": "nav_roll",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "deg"
      },
      {
        "name": "nav_pitch",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "deg"
      },
      {
        "name": "alt_error",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "aspd_error",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "m/s"
      },
      {
        "name": "xtrack_error",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "nav_bearing",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 20,
        "isExtension": false,
        "units": "deg"
      },
      {
        "name": "target_bearing",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 22,
        "isExtension": false,
        "units": "deg"
      },
      {
        "name": "wp_dist",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 24,
        "isExtension": false,
        "units": "m"
      }
    ]
  },
  {
    "id": 63,
    "name": "GLOBAL_POSITION_INT_COV",
    "dialect": "common",
    "crcExtra": 119,
    "baseLength": 181,
    "fullLength": 181,
    "fields": [
      {
        "name": "time_usec",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "lat",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "lon",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "alt",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "mm"
      },
      {
        "name": "relative_alt",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "units": "mm"
      },
      {
        "name": "vx",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false,
        "units": "m/s"
      },
      {
        "name": "vy",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 28,
        "isExtension": false,
        "units": "m/s"
      },
      {
        "name": "vz",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 32,
        "isExtension": false,
        "units": "m/s"
      },
      {
        "name": "covariance",
        "type": "float[36]",
        "baseType": "float",
        "arrayLength": 36,
        "elementSize": 4,
        "byteLength": 144,
        "offset": 36,
        "isExtension": false,
        "invalid": "[NaN:]"
      },
      {
        "name": "estimator_type",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 180,
        "isExtension": false,
        "enumName": "MAV_ESTIMATOR_TYPE"
      }
    ]
  },
  {
    "id": 64,
    "name": "LOCAL_POSITION_NED_COV",
    "dialect": "common",
    "crcExtra": 191,
    "baseLength": 225,
    "fullLength": 225,
    "fields": [
      {
        "name": "time_usec",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "x",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "y",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "z",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "vx",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "units": "m/s"
      },
      {
        "name": "vy",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false,
        "units": "m/s"
      },
      {
        "name": "vz",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 28,
        "isExtension": false,
        "units": "m/s"
      },
      {
        "name": "ax",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 32,
        "isExtension": false,
        "units": "m/s/s"
      },
      {
        "name": "ay",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 36,
        "isExtension": false,
        "units": "m/s/s"
      },
      {
        "name": "az",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 40,
        "isExtension": false,
        "units": "m/s/s"
      },
      {
        "name": "covariance",
        "type": "float[45]",
        "baseType": "float",
        "arrayLength": 45,
        "elementSize": 4,
        "byteLength": 180,
        "offset": 44,
        "isExtension": false,
        "invalid": "[NaN:]"
      },
      {
        "name": "estimator_type",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 224,
        "isExtension": false,
        "enumName": "MAV_ESTIMATOR_TYPE"
      }
    ]
  },
  {
    "id": 65,
    "name": "RC_CHANNELS",
    "dialect": "common",
    "crcExtra": 118,
    "baseLength": 42,
    "fullLength": 42,
    "fields": [
      {
        "name": "time_boot_ms",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "chan1_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 4,
        "isExtension": false,
        "units": "us",
        "invalid": "UINT16_MAX"
      },
      {
        "name": "chan2_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 6,
        "isExtension": false,
        "units": "us",
        "invalid": "UINT16_MAX"
      },
      {
        "name": "chan3_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 8,
        "isExtension": false,
        "units": "us",
        "invalid": "UINT16_MAX"
      },
      {
        "name": "chan4_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 10,
        "isExtension": false,
        "units": "us",
        "invalid": "UINT16_MAX"
      },
      {
        "name": "chan5_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 12,
        "isExtension": false,
        "units": "us",
        "invalid": "UINT16_MAX"
      },
      {
        "name": "chan6_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 14,
        "isExtension": false,
        "units": "us",
        "invalid": "UINT16_MAX"
      },
      {
        "name": "chan7_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 16,
        "isExtension": false,
        "units": "us",
        "invalid": "UINT16_MAX"
      },
      {
        "name": "chan8_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 18,
        "isExtension": false,
        "units": "us",
        "invalid": "UINT16_MAX"
      },
      {
        "name": "chan9_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 20,
        "isExtension": false,
        "units": "us",
        "invalid": "UINT16_MAX"
      },
      {
        "name": "chan10_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 22,
        "isExtension": false,
        "units": "us",
        "invalid": "UINT16_MAX"
      },
      {
        "name": "chan11_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 24,
        "isExtension": false,
        "units": "us",
        "invalid": "UINT16_MAX"
      },
      {
        "name": "chan12_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 26,
        "isExtension": false,
        "units": "us",
        "invalid": "UINT16_MAX"
      },
      {
        "name": "chan13_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 28,
        "isExtension": false,
        "units": "us",
        "invalid": "UINT16_MAX"
      },
      {
        "name": "chan14_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 30,
        "isExtension": false,
        "units": "us",
        "invalid": "UINT16_MAX"
      },
      {
        "name": "chan15_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 32,
        "isExtension": false,
        "units": "us",
        "invalid": "UINT16_MAX"
      },
      {
        "name": "chan16_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 34,
        "isExtension": false,
        "units": "us",
        "invalid": "UINT16_MAX"
      },
      {
        "name": "chan17_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 36,
        "isExtension": false,
        "units": "us",
        "invalid": "UINT16_MAX"
      },
      {
        "name": "chan18_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 38,
        "isExtension": false,
        "units": "us",
        "invalid": "UINT16_MAX"
      },
      {
        "name": "chancount",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 40,
        "isExtension": false
      },
      {
        "name": "rssi",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 41,
        "isExtension": false,
        "invalid": "UINT8_MAX"
      }
    ]
  },
  {
    "id": 66,
    "name": "REQUEST_DATA_STREAM",
    "dialect": "common",
    "crcExtra": 148,
    "baseLength": 6,
    "fullLength": 6,
    "fields": [
      {
        "name": "req_message_rate",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 0,
        "isExtension": false,
        "units": "Hz"
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 2,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 3,
        "isExtension": false
      },
      {
        "name": "req_stream_id",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 4,
        "isExtension": false,
        "enumName": "MAV_DATA_STREAM"
      },
      {
        "name": "start_stop",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 5,
        "isExtension": false
      }
    ]
  },
  {
    "id": 67,
    "name": "DATA_STREAM",
    "dialect": "common",
    "crcExtra": 21,
    "baseLength": 4,
    "fullLength": 4,
    "fields": [
      {
        "name": "message_rate",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 0,
        "isExtension": false,
        "units": "Hz"
      },
      {
        "name": "stream_id",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 2,
        "isExtension": false,
        "enumName": "MAV_DATA_STREAM"
      },
      {
        "name": "on_off",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 3,
        "isExtension": false
      }
    ]
  },
  {
    "id": 69,
    "name": "MANUAL_CONTROL",
    "dialect": "common",
    "crcExtra": 243,
    "baseLength": 11,
    "fullLength": 30,
    "fields": [
      {
        "name": "x",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 0,
        "isExtension": false,
        "invalid": "INT16_MAX"
      },
      {
        "name": "y",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 2,
        "isExtension": false,
        "invalid": "INT16_MAX"
      },
      {
        "name": "z",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 4,
        "isExtension": false,
        "invalid": "INT16_MAX"
      },
      {
        "name": "r",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 6,
        "isExtension": false,
        "invalid": "INT16_MAX"
      },
      {
        "name": "buttons",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 8,
        "isExtension": false
      },
      {
        "name": "target",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 10,
        "isExtension": false
      },
      {
        "name": "buttons2",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 11,
        "isExtension": true
      },
      {
        "name": "enabled_extensions",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 13,
        "isExtension": true
      },
      {
        "name": "s",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 14,
        "isExtension": true
      },
      {
        "name": "t",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 16,
        "isExtension": true
      },
      {
        "name": "aux1",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 18,
        "isExtension": true
      },
      {
        "name": "aux2",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 20,
        "isExtension": true
      },
      {
        "name": "aux3",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 22,
        "isExtension": true
      },
      {
        "name": "aux4",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 24,
        "isExtension": true
      },
      {
        "name": "aux5",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 26,
        "isExtension": true
      },
      {
        "name": "aux6",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 28,
        "isExtension": true
      }
    ]
  },
  {
    "id": 70,
    "name": "RC_CHANNELS_OVERRIDE",
    "dialect": "common",
    "crcExtra": 124,
    "baseLength": 18,
    "fullLength": 38,
    "fields": [
      {
        "name": "chan1_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 0,
        "isExtension": false,
        "units": "us",
        "invalid": "UINT16_MAX"
      },
      {
        "name": "chan2_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 2,
        "isExtension": false,
        "units": "us",
        "invalid": "UINT16_MAX"
      },
      {
        "name": "chan3_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 4,
        "isExtension": false,
        "units": "us",
        "invalid": "UINT16_MAX"
      },
      {
        "name": "chan4_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 6,
        "isExtension": false,
        "units": "us",
        "invalid": "UINT16_MAX"
      },
      {
        "name": "chan5_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 8,
        "isExtension": false,
        "units": "us",
        "invalid": "UINT16_MAX"
      },
      {
        "name": "chan6_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 10,
        "isExtension": false,
        "units": "us",
        "invalid": "UINT16_MAX"
      },
      {
        "name": "chan7_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 12,
        "isExtension": false,
        "units": "us",
        "invalid": "UINT16_MAX"
      },
      {
        "name": "chan8_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 14,
        "isExtension": false,
        "units": "us",
        "invalid": "UINT16_MAX"
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 16,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 17,
        "isExtension": false
      },
      {
        "name": "chan9_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 18,
        "isExtension": true,
        "units": "us",
        "invalid": "0"
      },
      {
        "name": "chan10_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 20,
        "isExtension": true,
        "units": "us",
        "invalid": "0"
      },
      {
        "name": "chan11_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 22,
        "isExtension": true,
        "units": "us",
        "invalid": "0"
      },
      {
        "name": "chan12_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 24,
        "isExtension": true,
        "units": "us",
        "invalid": "0"
      },
      {
        "name": "chan13_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 26,
        "isExtension": true,
        "units": "us",
        "invalid": "0"
      },
      {
        "name": "chan14_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 28,
        "isExtension": true,
        "units": "us",
        "invalid": "0"
      },
      {
        "name": "chan15_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 30,
        "isExtension": true,
        "units": "us",
        "invalid": "0"
      },
      {
        "name": "chan16_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 32,
        "isExtension": true,
        "units": "us",
        "invalid": "0"
      },
      {
        "name": "chan17_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 34,
        "isExtension": true,
        "units": "us",
        "invalid": "0"
      },
      {
        "name": "chan18_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 36,
        "isExtension": true,
        "units": "us",
        "invalid": "0"
      }
    ]
  },
  {
    "id": 73,
    "name": "MISSION_ITEM_INT",
    "dialect": "common",
    "crcExtra": 38,
    "baseLength": 37,
    "fullLength": 38,
    "fields": [
      {
        "name": "param1",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "param2",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false
      },
      {
        "name": "param3",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false
      },
      {
        "name": "param4",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false
      },
      {
        "name": "x",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false
      },
      {
        "name": "y",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false
      },
      {
        "name": "z",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false
      },
      {
        "name": "seq",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 28,
        "isExtension": false
      },
      {
        "name": "command",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 30,
        "isExtension": false,
        "enumName": "MAV_CMD"
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 32,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 33,
        "isExtension": false
      },
      {
        "name": "frame",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 34,
        "isExtension": false,
        "enumName": "MAV_FRAME"
      },
      {
        "name": "current",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 35,
        "isExtension": false
      },
      {
        "name": "autocontinue",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 36,
        "isExtension": false
      },
      {
        "name": "mission_type",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 37,
        "isExtension": true,
        "enumName": "MAV_MISSION_TYPE"
      }
    ]
  },
  {
    "id": 74,
    "name": "VFR_HUD",
    "dialect": "common",
    "crcExtra": 20,
    "baseLength": 20,
    "fullLength": 20,
    "fields": [
      {
        "name": "airspeed",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "m/s"
      },
      {
        "name": "groundspeed",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "m/s"
      },
      {
        "name": "alt",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "climb",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "m/s"
      },
      {
        "name": "heading",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 16,
        "isExtension": false,
        "units": "deg"
      },
      {
        "name": "throttle",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 18,
        "isExtension": false,
        "units": "%"
      }
    ]
  },
  {
    "id": 75,
    "name": "COMMAND_INT",
    "dialect": "common",
    "crcExtra": 158,
    "baseLength": 35,
    "fullLength": 35,
    "fields": [
      {
        "name": "param1",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "invalid": "NaN"
      },
      {
        "name": "param2",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "invalid": "NaN"
      },
      {
        "name": "param3",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "invalid": "NaN"
      },
      {
        "name": "param4",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "invalid": "NaN"
      },
      {
        "name": "x",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "invalid": "INT32_MAX"
      },
      {
        "name": "y",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "invalid": "INT32_MAX"
      },
      {
        "name": "z",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false,
        "invalid": "NaN"
      },
      {
        "name": "command",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 28,
        "isExtension": false,
        "enumName": "MAV_CMD"
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 30,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 31,
        "isExtension": false
      },
      {
        "name": "frame",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 32,
        "isExtension": false,
        "enumName": "MAV_FRAME"
      },
      {
        "name": "current",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 33,
        "isExtension": false
      },
      {
        "name": "autocontinue",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 34,
        "isExtension": false
      }
    ]
  },
  {
    "id": 76,
    "name": "COMMAND_LONG",
    "dialect": "common",
    "crcExtra": 152,
    "baseLength": 33,
    "fullLength": 33,
    "fields": [
      {
        "name": "param1",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "invalid": "NaN"
      },
      {
        "name": "param2",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "invalid": "NaN"
      },
      {
        "name": "param3",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "invalid": "NaN"
      },
      {
        "name": "param4",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "invalid": "NaN"
      },
      {
        "name": "param5",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "invalid": "NaN"
      },
      {
        "name": "param6",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "invalid": "NaN"
      },
      {
        "name": "param7",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false,
        "invalid": "NaN"
      },
      {
        "name": "command",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 28,
        "isExtension": false,
        "enumName": "MAV_CMD"
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 30,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 31,
        "isExtension": false
      },
      {
        "name": "confirmation",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 32,
        "isExtension": false
      }
    ]
  },
  {
    "id": 77,
    "name": "COMMAND_ACK",
    "dialect": "common",
    "crcExtra": 143,
    "baseLength": 3,
    "fullLength": 10,
    "fields": [
      {
        "name": "command",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 0,
        "isExtension": false,
        "enumName": "MAV_CMD"
      },
      {
        "name": "result",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 2,
        "isExtension": false,
        "enumName": "MAV_RESULT"
      },
      {
        "name": "progress",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 3,
        "isExtension": true,
        "units": "%",
        "invalid": "UINT8_MAX"
      },
      {
        "name": "result_param2",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": true
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 8,
        "isExtension": true
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 9,
        "isExtension": true
      }
    ]
  },
  {
    "id": 80,
    "name": "COMMAND_CANCEL",
    "dialect": "common",
    "crcExtra": 14,
    "baseLength": 4,
    "fullLength": 4,
    "fields": [
      {
        "name": "command",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 0,
        "isExtension": false,
        "enumName": "MAV_CMD"
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 2,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 3,
        "isExtension": false
      }
    ]
  },
  {
    "id": 81,
    "name": "MANUAL_SETPOINT",
    "dialect": "common",
    "crcExtra": 106,
    "baseLength": 22,
    "fullLength": 22,
    "fields": [
      {
        "name": "time_boot_ms",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "roll",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "rad/s"
      },
      {
        "name": "pitch",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "rad/s"
      },
      {
        "name": "yaw",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "rad/s"
      },
      {
        "name": "thrust",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false
      },
      {
        "name": "mode_switch",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 20,
        "isExtension": false
      },
      {
        "name": "manual_override_switch",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 21,
        "isExtension": false
      }
    ]
  },
  {
    "id": 82,
    "name": "SET_ATTITUDE_TARGET",
    "dialect": "common",
    "crcExtra": 49,
    "baseLength": 39,
    "fullLength": 51,
    "fields": [
      {
        "name": "time_boot_ms",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "q",
        "type": "float[4]",
        "baseType": "float",
        "arrayLength": 4,
        "elementSize": 4,
        "byteLength": 16,
        "offset": 4,
        "isExtension": false
      },
      {
        "name": "body_roll_rate",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "units": "rad/s"
      },
      {
        "name": "body_pitch_rate",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false,
        "units": "rad/s"
      },
      {
        "name": "body_yaw_rate",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 28,
        "isExtension": false,
        "units": "rad/s"
      },
      {
        "name": "thrust",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 32,
        "isExtension": false
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 36,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 37,
        "isExtension": false
      },
      {
        "name": "type_mask",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 38,
        "isExtension": false,
        "enumName": "ATTITUDE_TARGET_TYPEMASK"
      },
      {
        "name": "thrust_body",
        "type": "float[3]",
        "baseType": "float",
        "arrayLength": 3,
        "elementSize": 4,
        "byteLength": 12,
        "offset": 39,
        "isExtension": true
      }
    ]
  },
  {
    "id": 83,
    "name": "ATTITUDE_TARGET",
    "dialect": "common",
    "crcExtra": 22,
    "baseLength": 37,
    "fullLength": 37,
    "fields": [
      {
        "name": "time_boot_ms",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "q",
        "type": "float[4]",
        "baseType": "float",
        "arrayLength": 4,
        "elementSize": 4,
        "byteLength": 16,
        "offset": 4,
        "isExtension": false
      },
      {
        "name": "body_roll_rate",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "units": "rad/s"
      },
      {
        "name": "body_pitch_rate",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false,
        "units": "rad/s"
      },
      {
        "name": "body_yaw_rate",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 28,
        "isExtension": false,
        "units": "rad/s"
      },
      {
        "name": "thrust",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 32,
        "isExtension": false
      },
      {
        "name": "type_mask",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 36,
        "isExtension": false,
        "enumName": "ATTITUDE_TARGET_TYPEMASK"
      }
    ]
  },
  {
    "id": 84,
    "name": "SET_POSITION_TARGET_LOCAL_NED",
    "dialect": "common",
    "crcExtra": 143,
    "baseLength": 53,
    "fullLength": 53,
    "fields": [
      {
        "name": "time_boot_ms",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "x",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "y",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "z",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "vx",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "m/s"
      },
      {
        "name": "vy",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "units": "m/s"
      },
      {
        "name": "vz",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false,
        "units": "m/s"
      },
      {
        "name": "afx",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 28,
        "isExtension": false,
        "units": "m/s/s"
      },
      {
        "name": "afy",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 32,
        "isExtension": false,
        "units": "m/s/s"
      },
      {
        "name": "afz",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 36,
        "isExtension": false,
        "units": "m/s/s"
      },
      {
        "name": "yaw",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 40,
        "isExtension": false,
        "units": "rad"
      },
      {
        "name": "yaw_rate",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 44,
        "isExtension": false,
        "units": "rad/s"
      },
      {
        "name": "type_mask",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 48,
        "isExtension": false,
        "enumName": "POSITION_TARGET_TYPEMASK"
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 50,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 51,
        "isExtension": false
      },
      {
        "name": "coordinate_frame",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 52,
        "isExtension": false,
        "enumName": "MAV_FRAME"
      }
    ]
  },
  {
    "id": 85,
    "name": "POSITION_TARGET_LOCAL_NED",
    "dialect": "common",
    "crcExtra": 140,
    "baseLength": 51,
    "fullLength": 51,
    "fields": [
      {
        "name": "time_boot_ms",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "x",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "y",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "z",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "vx",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "m/s"
      },
      {
        "name": "vy",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "units": "m/s"
      },
      {
        "name": "vz",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false,
        "units": "m/s"
      },
      {
        "name": "afx",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 28,
        "isExtension": false,
        "units": "m/s/s"
      },
      {
        "name": "afy",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 32,
        "isExtension": false,
        "units": "m/s/s"
      },
      {
        "name": "afz",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 36,
        "isExtension": false,
        "units": "m/s/s"
      },
      {
        "name": "yaw",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 40,
        "isExtension": false,
        "units": "rad"
      },
      {
        "name": "yaw_rate",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 44,
        "isExtension": false,
        "units": "rad/s"
      },
      {
        "name": "type_mask",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 48,
        "isExtension": false,
        "enumName": "POSITION_TARGET_TYPEMASK"
      },
      {
        "name": "coordinate_frame",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 50,
        "isExtension": false,
        "enumName": "MAV_FRAME"
      }
    ]
  },
  {
    "id": 86,
    "name": "SET_POSITION_TARGET_GLOBAL_INT",
    "dialect": "common",
    "crcExtra": 5,
    "baseLength": 53,
    "fullLength": 53,
    "fields": [
      {
        "name": "time_boot_ms",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "lat_int",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "lon_int",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "alt",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "vx",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "m/s"
      },
      {
        "name": "vy",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "units": "m/s"
      },
      {
        "name": "vz",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false,
        "units": "m/s"
      },
      {
        "name": "afx",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 28,
        "isExtension": false,
        "units": "m/s/s"
      },
      {
        "name": "afy",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 32,
        "isExtension": false,
        "units": "m/s/s"
      },
      {
        "name": "afz",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 36,
        "isExtension": false,
        "units": "m/s/s"
      },
      {
        "name": "yaw",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 40,
        "isExtension": false,
        "units": "rad"
      },
      {
        "name": "yaw_rate",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 44,
        "isExtension": false,
        "units": "rad/s"
      },
      {
        "name": "type_mask",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 48,
        "isExtension": false,
        "enumName": "POSITION_TARGET_TYPEMASK"
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 50,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 51,
        "isExtension": false
      },
      {
        "name": "coordinate_frame",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 52,
        "isExtension": false,
        "enumName": "MAV_FRAME"
      }
    ]
  },
  {
    "id": 87,
    "name": "POSITION_TARGET_GLOBAL_INT",
    "dialect": "common",
    "crcExtra": 150,
    "baseLength": 51,
    "fullLength": 51,
    "fields": [
      {
        "name": "time_boot_ms",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "lat_int",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "lon_int",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "alt",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "vx",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "m/s"
      },
      {
        "name": "vy",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "units": "m/s"
      },
      {
        "name": "vz",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false,
        "units": "m/s"
      },
      {
        "name": "afx",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 28,
        "isExtension": false,
        "units": "m/s/s"
      },
      {
        "name": "afy",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 32,
        "isExtension": false,
        "units": "m/s/s"
      },
      {
        "name": "afz",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 36,
        "isExtension": false,
        "units": "m/s/s"
      },
      {
        "name": "yaw",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 40,
        "isExtension": false,
        "units": "rad"
      },
      {
        "name": "yaw_rate",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 44,
        "isExtension": false,
        "units": "rad/s"
      },
      {
        "name": "type_mask",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 48,
        "isExtension": false,
        "enumName": "POSITION_TARGET_TYPEMASK"
      },
      {
        "name": "coordinate_frame",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 50,
        "isExtension": false,
        "enumName": "MAV_FRAME"
      }
    ]
  },
  {
    "id": 89,
    "name": "LOCAL_POSITION_NED_SYSTEM_GLOBAL_OFFSET",
    "dialect": "common",
    "crcExtra": 231,
    "baseLength": 28,
    "fullLength": 28,
    "fields": [
      {
        "name": "time_boot_ms",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "x",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "y",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "z",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "roll",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "rad"
      },
      {
        "name": "pitch",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "units": "rad"
      },
      {
        "name": "yaw",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false,
        "units": "rad"
      }
    ]
  },
  {
    "id": 90,
    "name": "HIL_STATE",
    "dialect": "common",
    "crcExtra": 183,
    "baseLength": 56,
    "fullLength": 56,
    "fields": [
      {
        "name": "time_usec",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "roll",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "rad"
      },
      {
        "name": "pitch",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "rad"
      },
      {
        "name": "yaw",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "rad"
      },
      {
        "name": "rollspeed",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "units": "rad/s"
      },
      {
        "name": "pitchspeed",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false,
        "units": "rad/s"
      },
      {
        "name": "yawspeed",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 28,
        "isExtension": false,
        "units": "rad/s"
      },
      {
        "name": "lat",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 32,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "lon",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 36,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "alt",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 40,
        "isExtension": false,
        "units": "mm"
      },
      {
        "name": "vx",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 44,
        "isExtension": false,
        "units": "cm/s"
      },
      {
        "name": "vy",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 46,
        "isExtension": false,
        "units": "cm/s"
      },
      {
        "name": "vz",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 48,
        "isExtension": false,
        "units": "cm/s"
      },
      {
        "name": "xacc",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 50,
        "isExtension": false,
        "units": "mG"
      },
      {
        "name": "yacc",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 52,
        "isExtension": false,
        "units": "mG"
      },
      {
        "name": "zacc",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 54,
        "isExtension": false,
        "units": "mG"
      }
    ]
  },
  {
    "id": 91,
    "name": "HIL_CONTROLS",
    "dialect": "common",
    "crcExtra": 63,
    "baseLength": 42,
    "fullLength": 42,
    "fields": [
      {
        "name": "time_usec",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "roll_ailerons",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false
      },
      {
        "name": "pitch_elevator",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false
      },
      {
        "name": "yaw_rudder",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false
      },
      {
        "name": "throttle",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false
      },
      {
        "name": "aux1",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false
      },
      {
        "name": "aux2",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 28,
        "isExtension": false
      },
      {
        "name": "aux3",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 32,
        "isExtension": false
      },
      {
        "name": "aux4",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 36,
        "isExtension": false
      },
      {
        "name": "mode",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 40,
        "isExtension": false,
        "enumName": "MAV_MODE"
      },
      {
        "name": "nav_mode",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 41,
        "isExtension": false
      }
    ]
  },
  {
    "id": 92,
    "name": "HIL_RC_INPUTS_RAW",
    "dialect": "common",
    "crcExtra": 54,
    "baseLength": 33,
    "fullLength": 33,
    "fields": [
      {
        "name": "time_usec",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "chan1_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 8,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "chan2_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 10,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "chan3_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 12,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "chan4_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 14,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "chan5_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 16,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "chan6_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 18,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "chan7_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 20,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "chan8_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 22,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "chan9_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 24,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "chan10_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 26,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "chan11_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 28,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "chan12_raw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 30,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "rssi",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 32,
        "isExtension": false,
        "invalid": "UINT8_MAX"
      }
    ]
  },
  {
    "id": 93,
    "name": "HIL_ACTUATOR_CONTROLS",
    "dialect": "common",
    "crcExtra": 47,
    "baseLength": 81,
    "fullLength": 81,
    "fields": [
      {
        "name": "time_usec",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "flags",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 8,
        "isExtension": false,
        "enumName": "HIL_ACTUATOR_CONTROLS_FLAGS"
      },
      {
        "name": "controls",
        "type": "float[16]",
        "baseType": "float",
        "arrayLength": 16,
        "elementSize": 4,
        "byteLength": 64,
        "offset": 16,
        "isExtension": false
      },
      {
        "name": "mode",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 80,
        "isExtension": false,
        "enumName": "MAV_MODE_FLAG"
      }
    ]
  },
  {
    "id": 100,
    "name": "OPTICAL_FLOW",
    "dialect": "common",
    "crcExtra": 175,
    "baseLength": 26,
    "fullLength": 34,
    "fields": [
      {
        "name": "time_usec",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "flow_comp_m_x",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "m/s"
      },
      {
        "name": "flow_comp_m_y",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "m/s"
      },
      {
        "name": "ground_distance",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "flow_x",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 20,
        "isExtension": false,
        "units": "dpix"
      },
      {
        "name": "flow_y",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 22,
        "isExtension": false,
        "units": "dpix"
      },
      {
        "name": "sensor_id",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 24,
        "isExtension": false
      },
      {
        "name": "quality",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 25,
        "isExtension": false
      },
      {
        "name": "flow_rate_x",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 26,
        "isExtension": true,
        "units": "rad/s"
      },
      {
        "name": "flow_rate_y",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 30,
        "isExtension": true,
        "units": "rad/s"
      }
    ]
  },
  {
    "id": 101,
    "name": "GLOBAL_VISION_POSITION_ESTIMATE",
    "dialect": "common",
    "crcExtra": 102,
    "baseLength": 32,
    "fullLength": 117,
    "fields": [
      {
        "name": "usec",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "x",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "y",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "z",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "roll",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "units": "rad"
      },
      {
        "name": "pitch",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false,
        "units": "rad"
      },
      {
        "name": "yaw",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 28,
        "isExtension": false,
        "units": "rad"
      },
      {
        "name": "covariance",
        "type": "float[21]",
        "baseType": "float",
        "arrayLength": 21,
        "elementSize": 4,
        "byteLength": 84,
        "offset": 32,
        "isExtension": true,
        "invalid": "[NaN:]"
      },
      {
        "name": "reset_counter",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 116,
        "isExtension": true
      }
    ]
  },
  {
    "id": 102,
    "name": "VISION_POSITION_ESTIMATE",
    "dialect": "common",
    "crcExtra": 158,
    "baseLength": 32,
    "fullLength": 117,
    "fields": [
      {
        "name": "usec",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "x",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "y",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "z",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "roll",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "units": "rad"
      },
      {
        "name": "pitch",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false,
        "units": "rad"
      },
      {
        "name": "yaw",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 28,
        "isExtension": false,
        "units": "rad"
      },
      {
        "name": "covariance",
        "type": "float[21]",
        "baseType": "float",
        "arrayLength": 21,
        "elementSize": 4,
        "byteLength": 84,
        "offset": 32,
        "isExtension": true,
        "invalid": "[NaN:]"
      },
      {
        "name": "reset_counter",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 116,
        "isExtension": true
      }
    ]
  },
  {
    "id": 103,
    "name": "VISION_SPEED_ESTIMATE",
    "dialect": "common",
    "crcExtra": 208,
    "baseLength": 20,
    "fullLength": 57,
    "fields": [
      {
        "name": "usec",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "x",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "m/s"
      },
      {
        "name": "y",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "m/s"
      },
      {
        "name": "z",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "m/s"
      },
      {
        "name": "covariance",
        "type": "float[9]",
        "baseType": "float",
        "arrayLength": 9,
        "elementSize": 4,
        "byteLength": 36,
        "offset": 20,
        "isExtension": true,
        "invalid": "[NaN:]"
      },
      {
        "name": "reset_counter",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 56,
        "isExtension": true
      }
    ]
  },
  {
    "id": 104,
    "name": "VICON_POSITION_ESTIMATE",
    "dialect": "common",
    "crcExtra": 56,
    "baseLength": 32,
    "fullLength": 116,
    "fields": [
      {
        "name": "usec",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "x",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "y",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "z",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "roll",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "units": "rad"
      },
      {
        "name": "pitch",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false,
        "units": "rad"
      },
      {
        "name": "yaw",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 28,
        "isExtension": false,
        "units": "rad"
      },
      {
        "name": "covariance",
        "type": "float[21]",
        "baseType": "float",
        "arrayLength": 21,
        "elementSize": 4,
        "byteLength": 84,
        "offset": 32,
        "isExtension": true,
        "invalid": "[NaN:]"
      }
    ]
  },
  {
    "id": 105,
    "name": "HIGHRES_IMU",
    "dialect": "common",
    "crcExtra": 93,
    "baseLength": 62,
    "fullLength": 63,
    "fields": [
      {
        "name": "time_usec",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "xacc",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "m/s/s"
      },
      {
        "name": "yacc",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "m/s/s"
      },
      {
        "name": "zacc",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "m/s/s"
      },
      {
        "name": "xgyro",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "units": "rad/s"
      },
      {
        "name": "ygyro",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false,
        "units": "rad/s"
      },
      {
        "name": "zgyro",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 28,
        "isExtension": false,
        "units": "rad/s"
      },
      {
        "name": "xmag",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 32,
        "isExtension": false,
        "units": "gauss"
      },
      {
        "name": "ymag",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 36,
        "isExtension": false,
        "units": "gauss"
      },
      {
        "name": "zmag",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 40,
        "isExtension": false,
        "units": "gauss"
      },
      {
        "name": "abs_pressure",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 44,
        "isExtension": false,
        "units": "hPa"
      },
      {
        "name": "diff_pressure",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 48,
        "isExtension": false,
        "units": "hPa"
      },
      {
        "name": "pressure_alt",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 52,
        "isExtension": false
      },
      {
        "name": "temperature",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 56,
        "isExtension": false,
        "units": "degC"
      },
      {
        "name": "fields_updated",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 60,
        "isExtension": false,
        "enumName": "HIGHRES_IMU_UPDATED_FLAGS"
      },
      {
        "name": "id",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 62,
        "isExtension": true
      }
    ]
  },
  {
    "id": 106,
    "name": "OPTICAL_FLOW_RAD",
    "dialect": "common",
    "crcExtra": 138,
    "baseLength": 44,
    "fullLength": 44,
    "fields": [
      {
        "name": "time_usec",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "integration_time_us",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "integrated_x",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "rad"
      },
      {
        "name": "integrated_y",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "rad"
      },
      {
        "name": "integrated_xgyro",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "units": "rad"
      },
      {
        "name": "integrated_ygyro",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false,
        "units": "rad"
      },
      {
        "name": "integrated_zgyro",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 28,
        "isExtension": false,
        "units": "rad"
      },
      {
        "name": "time_delta_distance_us",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 32,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "distance",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 36,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "temperature",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 40,
        "isExtension": false,
        "units": "cdegC"
      },
      {
        "name": "sensor_id",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 42,
        "isExtension": false
      },
      {
        "name": "quality",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 43,
        "isExtension": false
      }
    ]
  },
  {
    "id": 107,
    "name": "HIL_SENSOR",
    "dialect": "common",
    "crcExtra": 108,
    "baseLength": 64,
    "fullLength": 65,
    "fields": [
      {
        "name": "time_usec",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "xacc",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "m/s/s"
      },
      {
        "name": "yacc",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "m/s/s"
      },
      {
        "name": "zacc",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "m/s/s"
      },
      {
        "name": "xgyro",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "units": "rad/s"
      },
      {
        "name": "ygyro",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false,
        "units": "rad/s"
      },
      {
        "name": "zgyro",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 28,
        "isExtension": false,
        "units": "rad/s"
      },
      {
        "name": "xmag",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 32,
        "isExtension": false,
        "units": "gauss"
      },
      {
        "name": "ymag",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 36,
        "isExtension": false,
        "units": "gauss"
      },
      {
        "name": "zmag",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 40,
        "isExtension": false,
        "units": "gauss"
      },
      {
        "name": "abs_pressure",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 44,
        "isExtension": false,
        "units": "hPa"
      },
      {
        "name": "diff_pressure",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 48,
        "isExtension": false,
        "units": "hPa"
      },
      {
        "name": "pressure_alt",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 52,
        "isExtension": false
      },
      {
        "name": "temperature",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 56,
        "isExtension": false,
        "units": "degC"
      },
      {
        "name": "fields_updated",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 60,
        "isExtension": false,
        "enumName": "HIL_SENSOR_UPDATED_FLAGS"
      },
      {
        "name": "id",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 64,
        "isExtension": true
      }
    ]
  },
  {
    "id": 108,
    "name": "SIM_STATE",
    "dialect": "common",
    "crcExtra": 32,
    "baseLength": 84,
    "fullLength": 92,
    "fields": [
      {
        "name": "q1",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "q2",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false
      },
      {
        "name": "q3",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false
      },
      {
        "name": "q4",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false
      },
      {
        "name": "roll",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "rad"
      },
      {
        "name": "pitch",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "units": "rad"
      },
      {
        "name": "yaw",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false,
        "units": "rad"
      },
      {
        "name": "xacc",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 28,
        "isExtension": false,
        "units": "m/s/s"
      },
      {
        "name": "yacc",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 32,
        "isExtension": false,
        "units": "m/s/s"
      },
      {
        "name": "zacc",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 36,
        "isExtension": false,
        "units": "m/s/s"
      },
      {
        "name": "xgyro",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 40,
        "isExtension": false,
        "units": "rad/s"
      },
      {
        "name": "ygyro",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 44,
        "isExtension": false,
        "units": "rad/s"
      },
      {
        "name": "zgyro",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 48,
        "isExtension": false,
        "units": "rad/s"
      },
      {
        "name": "lat",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 52,
        "isExtension": false,
        "units": "deg"
      },
      {
        "name": "lon",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 56,
        "isExtension": false,
        "units": "deg"
      },
      {
        "name": "alt",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 60,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "std_dev_horz",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 64,
        "isExtension": false
      },
      {
        "name": "std_dev_vert",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 68,
        "isExtension": false
      },
      {
        "name": "vn",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 72,
        "isExtension": false,
        "units": "m/s"
      },
      {
        "name": "ve",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 76,
        "isExtension": false,
        "units": "m/s"
      },
      {
        "name": "vd",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 80,
        "isExtension": false,
        "units": "m/s"
      },
      {
        "name": "lat_int",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 84,
        "isExtension": true,
        "units": "degE7",
        "invalid": "0"
      },
      {
        "name": "lon_int",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 88,
        "isExtension": true,
        "units": "degE7",
        "invalid": "0"
      }
    ]
  },
  {
    "id": 109,
    "name": "RADIO_STATUS",
    "dialect": "common",
    "crcExtra": 185,
    "baseLength": 9,
    "fullLength": 9,
    "fields": [
      {
        "name": "rxerrors",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "fixed",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 2,
        "isExtension": false
      },
      {
        "name": "rssi",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 4,
        "isExtension": false,
        "invalid": "UINT8_MAX"
      },
      {
        "name": "remrssi",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 5,
        "isExtension": false,
        "invalid": "UINT8_MAX"
      },
      {
        "name": "txbuf",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 6,
        "isExtension": false,
        "units": "%"
      },
      {
        "name": "noise",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 7,
        "isExtension": false,
        "invalid": "UINT8_MAX"
      },
      {
        "name": "remnoise",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 8,
        "isExtension": false,
        "invalid": "UINT8_MAX"
      }
    ]
  },
  {
    "id": 110,
    "name": "FILE_TRANSFER_PROTOCOL",
    "dialect": "common",
    "crcExtra": 84,
    "baseLength": 254,
    "fullLength": 254,
    "fields": [
      {
        "name": "target_network",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 1,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 2,
        "isExtension": false
      },
      {
        "name": "payload",
        "type": "uint8_t[251]",
        "baseType": "uint8_t",
        "arrayLength": 251,
        "elementSize": 1,
        "byteLength": 251,
        "offset": 3,
        "isExtension": false
      }
    ]
  },
  {
    "id": 111,
    "name": "TIMESYNC",
    "dialect": "common",
    "crcExtra": 34,
    "baseLength": 16,
    "fullLength": 18,
    "fields": [
      {
        "name": "tc1",
        "type": "int64_t",
        "baseType": "int64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "ns"
      },
      {
        "name": "ts1",
        "type": "int64_t",
        "baseType": "int64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 8,
        "isExtension": false,
        "units": "ns"
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 16,
        "isExtension": true
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 17,
        "isExtension": true
      }
    ]
  },
  {
    "id": 112,
    "name": "CAMERA_TRIGGER",
    "dialect": "common",
    "crcExtra": 174,
    "baseLength": 12,
    "fullLength": 12,
    "fields": [
      {
        "name": "time_usec",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "seq",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false
      }
    ]
  },
  {
    "id": 113,
    "name": "HIL_GPS",
    "dialect": "common",
    "crcExtra": 124,
    "baseLength": 36,
    "fullLength": 39,
    "fields": [
      {
        "name": "time_usec",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "lat",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "lon",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "alt",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "mm"
      },
      {
        "name": "eph",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 20,
        "isExtension": false,
        "invalid": "UINT16_MAX"
      },
      {
        "name": "epv",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 22,
        "isExtension": false,
        "invalid": "UINT16_MAX"
      },
      {
        "name": "vel",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 24,
        "isExtension": false,
        "units": "cm/s",
        "invalid": "UINT16_MAX"
      },
      {
        "name": "vn",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 26,
        "isExtension": false,
        "units": "cm/s"
      },
      {
        "name": "ve",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 28,
        "isExtension": false,
        "units": "cm/s"
      },
      {
        "name": "vd",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 30,
        "isExtension": false,
        "units": "cm/s"
      },
      {
        "name": "cog",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 32,
        "isExtension": false,
        "units": "cdeg",
        "invalid": "UINT16_MAX"
      },
      {
        "name": "fix_type",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 34,
        "isExtension": false
      },
      {
        "name": "satellites_visible",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 35,
        "isExtension": false,
        "invalid": "UINT8_MAX"
      },
      {
        "name": "id",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 36,
        "isExtension": true
      },
      {
        "name": "yaw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 37,
        "isExtension": true,
        "units": "cdeg"
      }
    ]
  },
  {
    "id": 114,
    "name": "HIL_OPTICAL_FLOW",
    "dialect": "common",
    "crcExtra": 237,
    "baseLength": 44,
    "fullLength": 44,
    "fields": [
      {
        "name": "time_usec",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "integration_time_us",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "integrated_x",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "rad"
      },
      {
        "name": "integrated_y",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "rad"
      },
      {
        "name": "integrated_xgyro",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "units": "rad"
      },
      {
        "name": "integrated_ygyro",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false,
        "units": "rad"
      },
      {
        "name": "integrated_zgyro",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 28,
        "isExtension": false,
        "units": "rad"
      },
      {
        "name": "time_delta_distance_us",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 32,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "distance",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 36,
        "isExtension": false,
        "units": "m",
        "invalid": "-1.0"
      },
      {
        "name": "temperature",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 40,
        "isExtension": false,
        "units": "cdegC"
      },
      {
        "name": "sensor_id",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 42,
        "isExtension": false
      },
      {
        "name": "quality",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 43,
        "isExtension": false
      }
    ]
  },
  {
    "id": 115,
    "name": "HIL_STATE_QUATERNION",
    "dialect": "common",
    "crcExtra": 4,
    "baseLength": 64,
    "fullLength": 64,
    "fields": [
      {
        "name": "time_usec",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "attitude_quaternion",
        "type": "float[4]",
        "baseType": "float",
        "arrayLength": 4,
        "elementSize": 4,
        "byteLength": 16,
        "offset": 8,
        "isExtension": false
      },
      {
        "name": "rollspeed",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false,
        "units": "rad/s"
      },
      {
        "name": "pitchspeed",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 28,
        "isExtension": false,
        "units": "rad/s"
      },
      {
        "name": "yawspeed",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 32,
        "isExtension": false,
        "units": "rad/s"
      },
      {
        "name": "lat",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 36,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "lon",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 40,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "alt",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 44,
        "isExtension": false,
        "units": "mm"
      },
      {
        "name": "vx",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 48,
        "isExtension": false,
        "units": "cm/s"
      },
      {
        "name": "vy",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 50,
        "isExtension": false,
        "units": "cm/s"
      },
      {
        "name": "vz",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 52,
        "isExtension": false,
        "units": "cm/s"
      },
      {
        "name": "ind_airspeed",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 54,
        "isExtension": false,
        "units": "cm/s"
      },
      {
        "name": "true_airspeed",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 56,
        "isExtension": false,
        "units": "cm/s"
      },
      {
        "name": "xacc",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 58,
        "isExtension": false,
        "units": "mG"
      },
      {
        "name": "yacc",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 60,
        "isExtension": false,
        "units": "mG"
      },
      {
        "name": "zacc",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 62,
        "isExtension": false,
        "units": "mG"
      }
    ]
  },
  {
    "id": 116,
    "name": "SCALED_IMU2",
    "dialect": "common",
    "crcExtra": 76,
    "baseLength": 22,
    "fullLength": 24,
    "fields": [
      {
        "name": "time_boot_ms",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "xacc",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 4,
        "isExtension": false,
        "units": "mG"
      },
      {
        "name": "yacc",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 6,
        "isExtension": false,
        "units": "mG"
      },
      {
        "name": "zacc",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 8,
        "isExtension": false,
        "units": "mG"
      },
      {
        "name": "xgyro",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 10,
        "isExtension": false,
        "units": "mrad/s"
      },
      {
        "name": "ygyro",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 12,
        "isExtension": false,
        "units": "mrad/s"
      },
      {
        "name": "zgyro",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 14,
        "isExtension": false,
        "units": "mrad/s"
      },
      {
        "name": "xmag",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 16,
        "isExtension": false,
        "units": "mgauss"
      },
      {
        "name": "ymag",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 18,
        "isExtension": false,
        "units": "mgauss"
      },
      {
        "name": "zmag",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 20,
        "isExtension": false,
        "units": "mgauss"
      },
      {
        "name": "temperature",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 22,
        "isExtension": true,
        "units": "cdegC",
        "invalid": "0"
      }
    ]
  },
  {
    "id": 117,
    "name": "LOG_REQUEST_LIST",
    "dialect": "common",
    "crcExtra": 128,
    "baseLength": 6,
    "fullLength": 6,
    "fields": [
      {
        "name": "start",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "end",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 2,
        "isExtension": false
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 4,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 5,
        "isExtension": false
      }
    ]
  },
  {
    "id": 118,
    "name": "LOG_ENTRY",
    "dialect": "common",
    "crcExtra": 56,
    "baseLength": 14,
    "fullLength": 14,
    "fields": [
      {
        "name": "time_utc",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "s",
        "invalid": "0"
      },
      {
        "name": "size",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "bytes"
      },
      {
        "name": "id",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 8,
        "isExtension": false
      },
      {
        "name": "num_logs",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 10,
        "isExtension": false
      },
      {
        "name": "last_log_num",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 12,
        "isExtension": false
      }
    ]
  },
  {
    "id": 119,
    "name": "LOG_REQUEST_DATA",
    "dialect": "common",
    "crcExtra": 116,
    "baseLength": 12,
    "fullLength": 12,
    "fields": [
      {
        "name": "ofs",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "count",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "bytes"
      },
      {
        "name": "id",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 8,
        "isExtension": false
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 10,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 11,
        "isExtension": false
      }
    ]
  },
  {
    "id": 120,
    "name": "LOG_DATA",
    "dialect": "common",
    "crcExtra": 134,
    "baseLength": 97,
    "fullLength": 97,
    "fields": [
      {
        "name": "ofs",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "id",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 4,
        "isExtension": false
      },
      {
        "name": "count",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 6,
        "isExtension": false,
        "units": "bytes"
      },
      {
        "name": "data",
        "type": "uint8_t[90]",
        "baseType": "uint8_t",
        "arrayLength": 90,
        "elementSize": 1,
        "byteLength": 90,
        "offset": 7,
        "isExtension": false
      }
    ]
  },
  {
    "id": 121,
    "name": "LOG_ERASE",
    "dialect": "common",
    "crcExtra": 237,
    "baseLength": 2,
    "fullLength": 2,
    "fields": [
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 1,
        "isExtension": false
      }
    ]
  },
  {
    "id": 122,
    "name": "LOG_REQUEST_END",
    "dialect": "common",
    "crcExtra": 203,
    "baseLength": 2,
    "fullLength": 2,
    "fields": [
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 1,
        "isExtension": false
      }
    ]
  },
  {
    "id": 123,
    "name": "GPS_INJECT_DATA",
    "dialect": "common",
    "crcExtra": 250,
    "baseLength": 113,
    "fullLength": 113,
    "fields": [
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 1,
        "isExtension": false
      },
      {
        "name": "len",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 2,
        "isExtension": false,
        "units": "bytes"
      },
      {
        "name": "data",
        "type": "uint8_t[110]",
        "baseType": "uint8_t",
        "arrayLength": 110,
        "elementSize": 1,
        "byteLength": 110,
        "offset": 3,
        "isExtension": false
      }
    ]
  },
  {
    "id": 124,
    "name": "GPS2_RAW",
    "dialect": "common",
    "crcExtra": 87,
    "baseLength": 35,
    "fullLength": 57,
    "fields": [
      {
        "name": "time_usec",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "lat",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "lon",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "alt",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "mm"
      },
      {
        "name": "dgps_age",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "eph",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 24,
        "isExtension": false,
        "invalid": "UINT16_MAX"
      },
      {
        "name": "epv",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 26,
        "isExtension": false,
        "invalid": "UINT16_MAX"
      },
      {
        "name": "vel",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 28,
        "isExtension": false,
        "units": "cm/s",
        "invalid": "UINT16_MAX"
      },
      {
        "name": "cog",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 30,
        "isExtension": false,
        "units": "cdeg",
        "invalid": "UINT16_MAX"
      },
      {
        "name": "fix_type",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 32,
        "isExtension": false,
        "enumName": "GPS_FIX_TYPE"
      },
      {
        "name": "satellites_visible",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 33,
        "isExtension": false,
        "invalid": "UINT8_MAX"
      },
      {
        "name": "dgps_numch",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 34,
        "isExtension": false
      },
      {
        "name": "yaw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 35,
        "isExtension": true,
        "units": "cdeg",
        "invalid": "0"
      },
      {
        "name": "alt_ellipsoid",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 37,
        "isExtension": true,
        "units": "mm"
      },
      {
        "name": "h_acc",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 41,
        "isExtension": true,
        "units": "mm"
      },
      {
        "name": "v_acc",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 45,
        "isExtension": true,
        "units": "mm"
      },
      {
        "name": "vel_acc",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 49,
        "isExtension": true,
        "units": "mm/s"
      },
      {
        "name": "hdg_acc",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 53,
        "isExtension": true,
        "units": "degE5"
      }
    ]
  },
  {
    "id": 125,
    "name": "POWER_STATUS",
    "dialect": "common",
    "crcExtra": 203,
    "baseLength": 6,
    "fullLength": 6,
    "fields": [
      {
        "name": "Vcc",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 0,
        "isExtension": false,
        "units": "mV"
      },
      {
        "name": "Vservo",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 2,
        "isExtension": false,
        "units": "mV"
      },
      {
        "name": "flags",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 4,
        "isExtension": false,
        "enumName": "MAV_POWER_STATUS"
      }
    ]
  },
  {
    "id": 126,
    "name": "SERIAL_CONTROL",
    "dialect": "common",
    "crcExtra": 220,
    "baseLength": 79,
    "fullLength": 81,
    "fields": [
      {
        "name": "baudrate",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "bits/s"
      },
      {
        "name": "timeout",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 4,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "device",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 6,
        "isExtension": false,
        "enumName": "SERIAL_CONTROL_DEV"
      },
      {
        "name": "flags",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 7,
        "isExtension": false,
        "enumName": "SERIAL_CONTROL_FLAG"
      },
      {
        "name": "count",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 8,
        "isExtension": false,
        "units": "bytes"
      },
      {
        "name": "data",
        "type": "uint8_t[70]",
        "baseType": "uint8_t",
        "arrayLength": 70,
        "elementSize": 1,
        "byteLength": 70,
        "offset": 9,
        "isExtension": false
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 79,
        "isExtension": true
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 80,
        "isExtension": true
      }
    ]
  },
  {
    "id": 127,
    "name": "GPS_RTK",
    "dialect": "common",
    "crcExtra": 25,
    "baseLength": 35,
    "fullLength": 35,
    "fields": [
      {
        "name": "time_last_baseline_ms",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "tow",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "baseline_a_mm",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "mm"
      },
      {
        "name": "baseline_b_mm",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "mm"
      },
      {
        "name": "baseline_c_mm",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "mm"
      },
      {
        "name": "accuracy",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false
      },
      {
        "name": "iar_num_hypotheses",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false
      },
      {
        "name": "wn",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 28,
        "isExtension": false
      },
      {
        "name": "rtk_receiver_id",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 30,
        "isExtension": false
      },
      {
        "name": "rtk_health",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 31,
        "isExtension": false
      },
      {
        "name": "rtk_rate",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 32,
        "isExtension": false,
        "units": "Hz"
      },
      {
        "name": "nsats",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 33,
        "isExtension": false
      },
      {
        "name": "baseline_coords_type",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 34,
        "isExtension": false,
        "enumName": "RTK_BASELINE_COORDINATE_SYSTEM"
      }
    ]
  },
  {
    "id": 128,
    "name": "GPS2_RTK",
    "dialect": "common",
    "crcExtra": 226,
    "baseLength": 35,
    "fullLength": 35,
    "fields": [
      {
        "name": "time_last_baseline_ms",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "tow",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "baseline_a_mm",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "mm"
      },
      {
        "name": "baseline_b_mm",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "mm"
      },
      {
        "name": "baseline_c_mm",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "mm"
      },
      {
        "name": "accuracy",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false
      },
      {
        "name": "iar_num_hypotheses",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false
      },
      {
        "name": "wn",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 28,
        "isExtension": false
      },
      {
        "name": "rtk_receiver_id",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 30,
        "isExtension": false
      },
      {
        "name": "rtk_health",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 31,
        "isExtension": false
      },
      {
        "name": "rtk_rate",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 32,
        "isExtension": false,
        "units": "Hz"
      },
      {
        "name": "nsats",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 33,
        "isExtension": false
      },
      {
        "name": "baseline_coords_type",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 34,
        "isExtension": false,
        "enumName": "RTK_BASELINE_COORDINATE_SYSTEM"
      }
    ]
  },
  {
    "id": 129,
    "name": "SCALED_IMU3",
    "dialect": "common",
    "crcExtra": 46,
    "baseLength": 22,
    "fullLength": 24,
    "fields": [
      {
        "name": "time_boot_ms",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "xacc",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 4,
        "isExtension": false,
        "units": "mG"
      },
      {
        "name": "yacc",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 6,
        "isExtension": false,
        "units": "mG"
      },
      {
        "name": "zacc",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 8,
        "isExtension": false,
        "units": "mG"
      },
      {
        "name": "xgyro",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 10,
        "isExtension": false,
        "units": "mrad/s"
      },
      {
        "name": "ygyro",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 12,
        "isExtension": false,
        "units": "mrad/s"
      },
      {
        "name": "zgyro",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 14,
        "isExtension": false,
        "units": "mrad/s"
      },
      {
        "name": "xmag",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 16,
        "isExtension": false,
        "units": "mgauss"
      },
      {
        "name": "ymag",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 18,
        "isExtension": false,
        "units": "mgauss"
      },
      {
        "name": "zmag",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 20,
        "isExtension": false,
        "units": "mgauss"
      },
      {
        "name": "temperature",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 22,
        "isExtension": true,
        "units": "cdegC",
        "invalid": "0"
      }
    ]
  },
  {
    "id": 130,
    "name": "DATA_TRANSMISSION_HANDSHAKE",
    "dialect": "common",
    "crcExtra": 29,
    "baseLength": 13,
    "fullLength": 13,
    "fields": [
      {
        "name": "size",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "bytes"
      },
      {
        "name": "width",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 4,
        "isExtension": false
      },
      {
        "name": "height",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 6,
        "isExtension": false
      },
      {
        "name": "packets",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 8,
        "isExtension": false
      },
      {
        "name": "type",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 10,
        "isExtension": false,
        "enumName": "MAVLINK_DATA_STREAM_TYPE"
      },
      {
        "name": "payload",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 11,
        "isExtension": false,
        "units": "bytes"
      },
      {
        "name": "jpg_quality",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 12,
        "isExtension": false,
        "units": "%"
      }
    ]
  },
  {
    "id": 131,
    "name": "ENCAPSULATED_DATA",
    "dialect": "common",
    "crcExtra": 223,
    "baseLength": 255,
    "fullLength": 255,
    "fields": [
      {
        "name": "seqnr",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "data",
        "type": "uint8_t[253]",
        "baseType": "uint8_t",
        "arrayLength": 253,
        "elementSize": 1,
        "byteLength": 253,
        "offset": 2,
        "isExtension": false
      }
    ]
  },
  {
    "id": 132,
    "name": "DISTANCE_SENSOR",
    "dialect": "common",
    "crcExtra": 85,
    "baseLength": 14,
    "fullLength": 39,
    "fields": [
      {
        "name": "time_boot_ms",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "min_distance",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 4,
        "isExtension": false,
        "units": "cm"
      },
      {
        "name": "max_distance",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 6,
        "isExtension": false,
        "units": "cm"
      },
      {
        "name": "current_distance",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 8,
        "isExtension": false,
        "units": "cm"
      },
      {
        "name": "type",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 10,
        "isExtension": false,
        "enumName": "MAV_DISTANCE_SENSOR"
      },
      {
        "name": "id",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 11,
        "isExtension": false
      },
      {
        "name": "orientation",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 12,
        "isExtension": false,
        "enumName": "MAV_SENSOR_ORIENTATION"
      },
      {
        "name": "covariance",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 13,
        "isExtension": false,
        "units": "cm^2",
        "invalid": "UINT8_MAX"
      },
      {
        "name": "horizontal_fov",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 14,
        "isExtension": true,
        "units": "rad",
        "invalid": "0"
      },
      {
        "name": "vertical_fov",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 18,
        "isExtension": true,
        "units": "rad",
        "invalid": "0"
      },
      {
        "name": "quaternion",
        "type": "float[4]",
        "baseType": "float",
        "arrayLength": 4,
        "elementSize": 4,
        "byteLength": 16,
        "offset": 22,
        "isExtension": true,
        "invalid": "[0]"
      },
      {
        "name": "signal_quality",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 38,
        "isExtension": true,
        "units": "%",
        "invalid": "0"
      }
    ]
  },
  {
    "id": 133,
    "name": "TERRAIN_REQUEST",
    "dialect": "common",
    "crcExtra": 6,
    "baseLength": 18,
    "fullLength": 18,
    "fields": [
      {
        "name": "mask",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "lat",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "lon",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "grid_spacing",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 16,
        "isExtension": false,
        "units": "m"
      }
    ]
  },
  {
    "id": 134,
    "name": "TERRAIN_DATA",
    "dialect": "common",
    "crcExtra": 229,
    "baseLength": 43,
    "fullLength": 43,
    "fields": [
      {
        "name": "lat",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "lon",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "grid_spacing",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 8,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "data",
        "type": "int16_t[16]",
        "baseType": "int16_t",
        "arrayLength": 16,
        "elementSize": 2,
        "byteLength": 32,
        "offset": 10,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "gridbit",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 42,
        "isExtension": false
      }
    ]
  },
  {
    "id": 135,
    "name": "TERRAIN_CHECK",
    "dialect": "common",
    "crcExtra": 203,
    "baseLength": 8,
    "fullLength": 8,
    "fields": [
      {
        "name": "lat",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "lon",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "degE7"
      }
    ]
  },
  {
    "id": 136,
    "name": "TERRAIN_REPORT",
    "dialect": "common",
    "crcExtra": 1,
    "baseLength": 22,
    "fullLength": 22,
    "fields": [
      {
        "name": "lat",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "lon",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "terrain_height",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "current_height",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "spacing",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 16,
        "isExtension": false
      },
      {
        "name": "pending",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 18,
        "isExtension": false
      },
      {
        "name": "loaded",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 20,
        "isExtension": false
      }
    ]
  },
  {
    "id": 137,
    "name": "SCALED_PRESSURE2",
    "dialect": "common",
    "crcExtra": 195,
    "baseLength": 14,
    "fullLength": 16,
    "fields": [
      {
        "name": "time_boot_ms",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "press_abs",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "hPa",
        "invalid": "0"
      },
      {
        "name": "press_diff",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "hPa",
        "invalid": "0"
      },
      {
        "name": "temperature",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 12,
        "isExtension": false,
        "units": "cdegC"
      },
      {
        "name": "temperature_press_diff",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 14,
        "isExtension": true,
        "units": "cdegC",
        "invalid": "0"
      }
    ]
  },
  {
    "id": 138,
    "name": "ATT_POS_MOCAP",
    "dialect": "common",
    "crcExtra": 109,
    "baseLength": 36,
    "fullLength": 120,
    "fields": [
      {
        "name": "time_usec",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "q",
        "type": "float[4]",
        "baseType": "float",
        "arrayLength": 4,
        "elementSize": 4,
        "byteLength": 16,
        "offset": 8,
        "isExtension": false
      },
      {
        "name": "x",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "y",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 28,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "z",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 32,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "covariance",
        "type": "float[21]",
        "baseType": "float",
        "arrayLength": 21,
        "elementSize": 4,
        "byteLength": 84,
        "offset": 36,
        "isExtension": true,
        "invalid": "[NaN:]"
      }
    ]
  },
  {
    "id": 139,
    "name": "SET_ACTUATOR_CONTROL_TARGET",
    "dialect": "common",
    "crcExtra": 168,
    "baseLength": 43,
    "fullLength": 43,
    "fields": [
      {
        "name": "time_usec",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "controls",
        "type": "float[8]",
        "baseType": "float",
        "arrayLength": 8,
        "elementSize": 4,
        "byteLength": 32,
        "offset": 8,
        "isExtension": false
      },
      {
        "name": "group_mlx",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 40,
        "isExtension": false
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 41,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 42,
        "isExtension": false
      }
    ]
  },
  {
    "id": 140,
    "name": "ACTUATOR_CONTROL_TARGET",
    "dialect": "common",
    "crcExtra": 181,
    "baseLength": 41,
    "fullLength": 41,
    "fields": [
      {
        "name": "time_usec",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "controls",
        "type": "float[8]",
        "baseType": "float",
        "arrayLength": 8,
        "elementSize": 4,
        "byteLength": 32,
        "offset": 8,
        "isExtension": false
      },
      {
        "name": "group_mlx",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 40,
        "isExtension": false
      }
    ]
  },
  {
    "id": 141,
    "name": "ALTITUDE",
    "dialect": "common",
    "crcExtra": 47,
    "baseLength": 32,
    "fullLength": 32,
    "fields": [
      {
        "name": "time_usec",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "altitude_monotonic",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "altitude_amsl",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "altitude_local",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "altitude_relative",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "altitude_terrain",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "bottom_clearance",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 28,
        "isExtension": false,
        "units": "m"
      }
    ]
  },
  {
    "id": 142,
    "name": "RESOURCE_REQUEST",
    "dialect": "common",
    "crcExtra": 72,
    "baseLength": 243,
    "fullLength": 243,
    "fields": [
      {
        "name": "request_id",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "uri_type",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 1,
        "isExtension": false
      },
      {
        "name": "uri",
        "type": "uint8_t[120]",
        "baseType": "uint8_t",
        "arrayLength": 120,
        "elementSize": 1,
        "byteLength": 120,
        "offset": 2,
        "isExtension": false
      },
      {
        "name": "transfer_type",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 122,
        "isExtension": false
      },
      {
        "name": "storage",
        "type": "uint8_t[120]",
        "baseType": "uint8_t",
        "arrayLength": 120,
        "elementSize": 1,
        "byteLength": 120,
        "offset": 123,
        "isExtension": false
      }
    ]
  },
  {
    "id": 143,
    "name": "SCALED_PRESSURE3",
    "dialect": "common",
    "crcExtra": 131,
    "baseLength": 14,
    "fullLength": 16,
    "fields": [
      {
        "name": "time_boot_ms",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "press_abs",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "hPa",
        "invalid": "0"
      },
      {
        "name": "press_diff",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "hPa",
        "invalid": "0"
      },
      {
        "name": "temperature",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 12,
        "isExtension": false,
        "units": "cdegC"
      },
      {
        "name": "temperature_press_diff",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 14,
        "isExtension": true,
        "units": "cdegC",
        "invalid": "0"
      }
    ]
  },
  {
    "id": 144,
    "name": "FOLLOW_TARGET",
    "dialect": "common",
    "crcExtra": 127,
    "baseLength": 93,
    "fullLength": 93,
    "fields": [
      {
        "name": "timestamp",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "custom_state",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 8,
        "isExtension": false
      },
      {
        "name": "lat",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "lon",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "alt",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "vel",
        "type": "float[3]",
        "baseType": "float",
        "arrayLength": 3,
        "elementSize": 4,
        "byteLength": 12,
        "offset": 28,
        "isExtension": false,
        "units": "m/s",
        "invalid": "[0]"
      },
      {
        "name": "acc",
        "type": "float[3]",
        "baseType": "float",
        "arrayLength": 3,
        "elementSize": 4,
        "byteLength": 12,
        "offset": 40,
        "isExtension": false,
        "units": "m/s/s",
        "invalid": "[0]"
      },
      {
        "name": "attitude_q",
        "type": "float[4]",
        "baseType": "float",
        "arrayLength": 4,
        "elementSize": 4,
        "byteLength": 16,
        "offset": 52,
        "isExtension": false,
        "invalid": "[0]"
      },
      {
        "name": "rates",
        "type": "float[3]",
        "baseType": "float",
        "arrayLength": 3,
        "elementSize": 4,
        "byteLength": 12,
        "offset": 68,
        "isExtension": false,
        "units": "rad/s",
        "invalid": "[0]"
      },
      {
        "name": "position_cov",
        "type": "float[3]",
        "baseType": "float",
        "arrayLength": 3,
        "elementSize": 4,
        "byteLength": 12,
        "offset": 80,
        "isExtension": false
      },
      {
        "name": "est_capabilities",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 92,
        "isExtension": false,
        "enumName": "FOLLOW_TARGET_CAP_FLAGS"
      }
    ]
  },
  {
    "id": 146,
    "name": "CONTROL_SYSTEM_STATE",
    "dialect": "common",
    "crcExtra": 103,
    "baseLength": 100,
    "fullLength": 100,
    "fields": [
      {
        "name": "time_usec",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "x_acc",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "m/s/s"
      },
      {
        "name": "y_acc",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "m/s/s"
      },
      {
        "name": "z_acc",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "m/s/s"
      },
      {
        "name": "x_vel",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "units": "m/s"
      },
      {
        "name": "y_vel",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false,
        "units": "m/s"
      },
      {
        "name": "z_vel",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 28,
        "isExtension": false,
        "units": "m/s"
      },
      {
        "name": "x_pos",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 32,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "y_pos",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 36,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "z_pos",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 40,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "airspeed",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 44,
        "isExtension": false,
        "units": "m/s",
        "invalid": "-1"
      },
      {
        "name": "vel_variance",
        "type": "float[3]",
        "baseType": "float",
        "arrayLength": 3,
        "elementSize": 4,
        "byteLength": 12,
        "offset": 48,
        "isExtension": false
      },
      {
        "name": "pos_variance",
        "type": "float[3]",
        "baseType": "float",
        "arrayLength": 3,
        "elementSize": 4,
        "byteLength": 12,
        "offset": 60,
        "isExtension": false
      },
      {
        "name": "q",
        "type": "float[4]",
        "baseType": "float",
        "arrayLength": 4,
        "elementSize": 4,
        "byteLength": 16,
        "offset": 72,
        "isExtension": false
      },
      {
        "name": "roll_rate",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 88,
        "isExtension": false,
        "units": "rad/s"
      },
      {
        "name": "pitch_rate",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 92,
        "isExtension": false,
        "units": "rad/s"
      },
      {
        "name": "yaw_rate",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 96,
        "isExtension": false,
        "units": "rad/s"
      }
    ]
  },
  {
    "id": 147,
    "name": "BATTERY_STATUS",
    "dialect": "common",
    "crcExtra": 154,
    "baseLength": 36,
    "fullLength": 54,
    "fields": [
      {
        "name": "current_consumed",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "mAh",
        "invalid": "-1"
      },
      {
        "name": "energy_consumed",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "hJ",
        "invalid": "-1"
      },
      {
        "name": "temperature",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 8,
        "isExtension": false,
        "units": "cdegC",
        "invalid": "INT16_MAX"
      },
      {
        "name": "voltages",
        "type": "uint16_t[10]",
        "baseType": "uint16_t",
        "arrayLength": 10,
        "elementSize": 2,
        "byteLength": 20,
        "offset": 10,
        "isExtension": false,
        "units": "mV",
        "invalid": "[UINT16_MAX]"
      },
      {
        "name": "current_battery",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 30,
        "isExtension": false,
        "units": "cA",
        "invalid": "-1"
      },
      {
        "name": "id",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 32,
        "isExtension": false
      },
      {
        "name": "battery_function",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 33,
        "isExtension": false,
        "enumName": "MAV_BATTERY_FUNCTION"
      },
      {
        "name": "type",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 34,
        "isExtension": false,
        "enumName": "MAV_BATTERY_TYPE"
      },
      {
        "name": "battery_remaining",
        "type": "int8_t",
        "baseType": "int8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 35,
        "isExtension": false,
        "units": "%",
        "invalid": "-1"
      },
      {
        "name": "time_remaining",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 36,
        "isExtension": true,
        "units": "s",
        "invalid": "0"
      },
      {
        "name": "charge_state",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 40,
        "isExtension": true,
        "enumName": "MAV_BATTERY_CHARGE_STATE"
      },
      {
        "name": "voltages_ext",
        "type": "uint16_t[4]",
        "baseType": "uint16_t",
        "arrayLength": 4,
        "elementSize": 2,
        "byteLength": 8,
        "offset": 41,
        "isExtension": true,
        "units": "mV",
        "invalid": "[0]"
      },
      {
        "name": "mode",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 49,
        "isExtension": true,
        "enumName": "MAV_BATTERY_MODE"
      },
      {
        "name": "fault_bitmask",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 50,
        "isExtension": true,
        "enumName": "MAV_BATTERY_FAULT"
      }
    ]
  },
  {
    "id": 148,
    "name": "AUTOPILOT_VERSION",
    "dialect": "standard",
    "crcExtra": 178,
    "baseLength": 60,
    "fullLength": 78,
    "fields": [
      {
        "name": "capabilities",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "enumName": "MAV_PROTOCOL_CAPABILITY"
      },
      {
        "name": "uid",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 8,
        "isExtension": false
      },
      {
        "name": "flight_sw_version",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false
      },
      {
        "name": "middleware_sw_version",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false
      },
      {
        "name": "os_sw_version",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false
      },
      {
        "name": "board_version",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 28,
        "isExtension": false
      },
      {
        "name": "vendor_id",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 32,
        "isExtension": false
      },
      {
        "name": "product_id",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 34,
        "isExtension": false
      },
      {
        "name": "flight_custom_version",
        "type": "uint8_t[8]",
        "baseType": "uint8_t",
        "arrayLength": 8,
        "elementSize": 1,
        "byteLength": 8,
        "offset": 36,
        "isExtension": false
      },
      {
        "name": "middleware_custom_version",
        "type": "uint8_t[8]",
        "baseType": "uint8_t",
        "arrayLength": 8,
        "elementSize": 1,
        "byteLength": 8,
        "offset": 44,
        "isExtension": false
      },
      {
        "name": "os_custom_version",
        "type": "uint8_t[8]",
        "baseType": "uint8_t",
        "arrayLength": 8,
        "elementSize": 1,
        "byteLength": 8,
        "offset": 52,
        "isExtension": false
      },
      {
        "name": "uid2",
        "type": "uint8_t[18]",
        "baseType": "uint8_t",
        "arrayLength": 18,
        "elementSize": 1,
        "byteLength": 18,
        "offset": 60,
        "isExtension": true
      }
    ]
  },
  {
    "id": 149,
    "name": "LANDING_TARGET",
    "dialect": "common",
    "crcExtra": 200,
    "baseLength": 30,
    "fullLength": 60,
    "fields": [
      {
        "name": "time_usec",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "angle_x",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "rad"
      },
      {
        "name": "angle_y",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "rad"
      },
      {
        "name": "distance",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "size_x",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "units": "rad"
      },
      {
        "name": "size_y",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false,
        "units": "rad"
      },
      {
        "name": "target_num",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 28,
        "isExtension": false
      },
      {
        "name": "frame",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 29,
        "isExtension": false,
        "enumName": "MAV_FRAME"
      },
      {
        "name": "x",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 30,
        "isExtension": true,
        "units": "m"
      },
      {
        "name": "y",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 34,
        "isExtension": true,
        "units": "m"
      },
      {
        "name": "z",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 38,
        "isExtension": true,
        "units": "m"
      },
      {
        "name": "q",
        "type": "float[4]",
        "baseType": "float",
        "arrayLength": 4,
        "elementSize": 4,
        "byteLength": 16,
        "offset": 42,
        "isExtension": true
      },
      {
        "name": "type",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 58,
        "isExtension": true,
        "enumName": "LANDING_TARGET_TYPE"
      },
      {
        "name": "position_valid",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 59,
        "isExtension": true,
        "enumName": "MAV_BOOL"
      }
    ]
  },
  {
    "id": 150,
    "name": "SENSOR_OFFSETS",
    "dialect": "ardupilotmega",
    "crcExtra": 134,
    "baseLength": 42,
    "fullLength": 42,
    "fields": [
      {
        "name": "mag_declination",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "rad"
      },
      {
        "name": "raw_press",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false
      },
      {
        "name": "raw_temp",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false
      },
      {
        "name": "gyro_cal_x",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false
      },
      {
        "name": "gyro_cal_y",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false
      },
      {
        "name": "gyro_cal_z",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false
      },
      {
        "name": "accel_cal_x",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false
      },
      {
        "name": "accel_cal_y",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 28,
        "isExtension": false
      },
      {
        "name": "accel_cal_z",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 32,
        "isExtension": false
      },
      {
        "name": "mag_ofs_x",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 36,
        "isExtension": false
      },
      {
        "name": "mag_ofs_y",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 38,
        "isExtension": false
      },
      {
        "name": "mag_ofs_z",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 40,
        "isExtension": false
      }
    ]
  },
  {
    "id": 151,
    "name": "SET_MAG_OFFSETS",
    "dialect": "ardupilotmega",
    "crcExtra": 219,
    "baseLength": 8,
    "fullLength": 8,
    "fields": [
      {
        "name": "mag_ofs_x",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "mag_ofs_y",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 2,
        "isExtension": false
      },
      {
        "name": "mag_ofs_z",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 4,
        "isExtension": false
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 6,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 7,
        "isExtension": false
      }
    ]
  },
  {
    "id": 152,
    "name": "MEMINFO",
    "dialect": "ardupilotmega",
    "crcExtra": 208,
    "baseLength": 4,
    "fullLength": 8,
    "fields": [
      {
        "name": "brkval",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "freemem",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 2,
        "isExtension": false,
        "units": "bytes"
      },
      {
        "name": "freemem32",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": true,
        "units": "bytes"
      }
    ]
  },
  {
    "id": 153,
    "name": "AP_ADC",
    "dialect": "ardupilotmega",
    "crcExtra": 188,
    "baseLength": 12,
    "fullLength": 12,
    "fields": [
      {
        "name": "adc1",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "adc2",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 2,
        "isExtension": false
      },
      {
        "name": "adc3",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 4,
        "isExtension": false
      },
      {
        "name": "adc4",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 6,
        "isExtension": false
      },
      {
        "name": "adc5",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 8,
        "isExtension": false
      },
      {
        "name": "adc6",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 10,
        "isExtension": false
      }
    ]
  },
  {
    "id": 154,
    "name": "DIGICAM_CONFIGURE",
    "dialect": "ardupilotmega",
    "crcExtra": 84,
    "baseLength": 15,
    "fullLength": 15,
    "fields": [
      {
        "name": "extra_value",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "shutter_speed",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 4,
        "isExtension": false
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 6,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 7,
        "isExtension": false
      },
      {
        "name": "mode",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 8,
        "isExtension": false
      },
      {
        "name": "aperture",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 9,
        "isExtension": false
      },
      {
        "name": "iso",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 10,
        "isExtension": false
      },
      {
        "name": "exposure_type",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 11,
        "isExtension": false
      },
      {
        "name": "command_id",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 12,
        "isExtension": false
      },
      {
        "name": "engine_cut_off",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 13,
        "isExtension": false,
        "units": "ds"
      },
      {
        "name": "extra_param",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 14,
        "isExtension": false
      }
    ]
  },
  {
    "id": 155,
    "name": "DIGICAM_CONTROL",
    "dialect": "ardupilotmega",
    "crcExtra": 22,
    "baseLength": 13,
    "fullLength": 13,
    "fields": [
      {
        "name": "extra_value",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 4,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 5,
        "isExtension": false
      },
      {
        "name": "session",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 6,
        "isExtension": false
      },
      {
        "name": "zoom_pos",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 7,
        "isExtension": false
      },
      {
        "name": "zoom_step",
        "type": "int8_t",
        "baseType": "int8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 8,
        "isExtension": false
      },
      {
        "name": "focus_lock",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 9,
        "isExtension": false
      },
      {
        "name": "shot",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 10,
        "isExtension": false
      },
      {
        "name": "command_id",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 11,
        "isExtension": false
      },
      {
        "name": "extra_param",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 12,
        "isExtension": false
      }
    ]
  },
  {
    "id": 156,
    "name": "MOUNT_CONFIGURE",
    "dialect": "ardupilotmega",
    "crcExtra": 19,
    "baseLength": 6,
    "fullLength": 6,
    "fields": [
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 1,
        "isExtension": false
      },
      {
        "name": "mount_mode",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 2,
        "isExtension": false,
        "enumName": "MAV_MOUNT_MODE"
      },
      {
        "name": "stab_roll",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 3,
        "isExtension": false
      },
      {
        "name": "stab_pitch",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 4,
        "isExtension": false
      },
      {
        "name": "stab_yaw",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 5,
        "isExtension": false
      }
    ]
  },
  {
    "id": 157,
    "name": "MOUNT_CONTROL",
    "dialect": "ardupilotmega",
    "crcExtra": 21,
    "baseLength": 15,
    "fullLength": 15,
    "fields": [
      {
        "name": "input_a",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "input_b",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false
      },
      {
        "name": "input_c",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 12,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 13,
        "isExtension": false
      },
      {
        "name": "save_position",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 14,
        "isExtension": false
      }
    ]
  },
  {
    "id": 158,
    "name": "MOUNT_STATUS",
    "dialect": "ardupilotmega",
    "crcExtra": 134,
    "baseLength": 14,
    "fullLength": 15,
    "fields": [
      {
        "name": "pointing_a",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "cdeg"
      },
      {
        "name": "pointing_b",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "cdeg"
      },
      {
        "name": "pointing_c",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "cdeg"
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 12,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 13,
        "isExtension": false
      },
      {
        "name": "mount_mode",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 14,
        "isExtension": true,
        "enumName": "MAV_MOUNT_MODE"
      }
    ]
  },
  {
    "id": 160,
    "name": "FENCE_POINT",
    "dialect": "ardupilotmega",
    "crcExtra": 78,
    "baseLength": 12,
    "fullLength": 12,
    "fields": [
      {
        "name": "lat",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "deg"
      },
      {
        "name": "lng",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "deg"
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 8,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 9,
        "isExtension": false
      },
      {
        "name": "idx",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 10,
        "isExtension": false
      },
      {
        "name": "count",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 11,
        "isExtension": false
      }
    ]
  },
  {
    "id": 161,
    "name": "FENCE_FETCH_POINT",
    "dialect": "ardupilotmega",
    "crcExtra": 68,
    "baseLength": 3,
    "fullLength": 3,
    "fields": [
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 1,
        "isExtension": false
      },
      {
        "name": "idx",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 2,
        "isExtension": false
      }
    ]
  },
  {
    "id": 162,
    "name": "FENCE_STATUS",
    "dialect": "common",
    "crcExtra": 189,
    "baseLength": 8,
    "fullLength": 9,
    "fields": [
      {
        "name": "breach_time",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "breach_count",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 4,
        "isExtension": false
      },
      {
        "name": "breach_status",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 6,
        "isExtension": false
      },
      {
        "name": "breach_type",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 7,
        "isExtension": false,
        "enumName": "FENCE_BREACH"
      },
      {
        "name": "breach_mitigation",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 8,
        "isExtension": true,
        "enumName": "FENCE_MITIGATE"
      }
    ]
  },
  {
    "id": 163,
    "name": "AHRS",
    "dialect": "ardupilotmega",
    "crcExtra": 127,
    "baseLength": 28,
    "fullLength": 28,
    "fields": [
      {
        "name": "omegaIx",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "rad/s"
      },
      {
        "name": "omegaIy",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "rad/s"
      },
      {
        "name": "omegaIz",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "rad/s"
      },
      {
        "name": "accel_weight",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false
      },
      {
        "name": "renorm_val",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false
      },
      {
        "name": "error_rp",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false
      },
      {
        "name": "error_yaw",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false
      }
    ]
  },
  {
    "id": 164,
    "name": "SIMSTATE",
    "dialect": "ardupilotmega",
    "crcExtra": 154,
    "baseLength": 44,
    "fullLength": 44,
    "fields": [
      {
        "name": "roll",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "rad"
      },
      {
        "name": "pitch",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "rad"
      },
      {
        "name": "yaw",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "rad"
      },
      {
        "name": "xacc",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "m/s/s"
      },
      {
        "name": "yacc",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "m/s/s"
      },
      {
        "name": "zacc",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "units": "m/s/s"
      },
      {
        "name": "xgyro",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false,
        "units": "rad/s"
      },
      {
        "name": "ygyro",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 28,
        "isExtension": false,
        "units": "rad/s"
      },
      {
        "name": "zgyro",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 32,
        "isExtension": false,
        "units": "rad/s"
      },
      {
        "name": "lat",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 36,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "lng",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 40,
        "isExtension": false,
        "units": "degE7"
      }
    ]
  },
  {
    "id": 165,
    "name": "HWSTATUS",
    "dialect": "ardupilotmega",
    "crcExtra": 21,
    "baseLength": 3,
    "fullLength": 3,
    "fields": [
      {
        "name": "Vcc",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 0,
        "isExtension": false,
        "units": "mV"
      },
      {
        "name": "I2Cerr",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 2,
        "isExtension": false
      }
    ]
  },
  {
    "id": 166,
    "name": "RADIO",
    "dialect": "ardupilotmega",
    "crcExtra": 21,
    "baseLength": 9,
    "fullLength": 9,
    "fields": [
      {
        "name": "rxerrors",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "fixed",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 2,
        "isExtension": false
      },
      {
        "name": "rssi",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 4,
        "isExtension": false
      },
      {
        "name": "remrssi",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 5,
        "isExtension": false
      },
      {
        "name": "txbuf",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 6,
        "isExtension": false,
        "units": "%"
      },
      {
        "name": "noise",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 7,
        "isExtension": false
      },
      {
        "name": "remnoise",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 8,
        "isExtension": false
      }
    ]
  },
  {
    "id": 167,
    "name": "LIMITS_STATUS",
    "dialect": "ardupilotmega",
    "crcExtra": 144,
    "baseLength": 22,
    "fullLength": 22,
    "fields": [
      {
        "name": "last_trigger",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "last_action",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "last_recovery",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "last_clear",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "breach_count",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 16,
        "isExtension": false
      },
      {
        "name": "limits_state",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 18,
        "isExtension": false,
        "enumName": "LIMITS_STATE"
      },
      {
        "name": "mods_enabled",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 19,
        "isExtension": false,
        "enumName": "LIMIT_MODULE"
      },
      {
        "name": "mods_required",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 20,
        "isExtension": false,
        "enumName": "LIMIT_MODULE"
      },
      {
        "name": "mods_triggered",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 21,
        "isExtension": false,
        "enumName": "LIMIT_MODULE"
      }
    ]
  },
  {
    "id": 168,
    "name": "WIND",
    "dialect": "ardupilotmega",
    "crcExtra": 1,
    "baseLength": 12,
    "fullLength": 12,
    "fields": [
      {
        "name": "direction",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "deg"
      },
      {
        "name": "speed",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "m/s"
      },
      {
        "name": "speed_z",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "m/s"
      }
    ]
  },
  {
    "id": 169,
    "name": "DATA16",
    "dialect": "ardupilotmega",
    "crcExtra": 234,
    "baseLength": 18,
    "fullLength": 18,
    "fields": [
      {
        "name": "type",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "len",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 1,
        "isExtension": false,
        "units": "bytes"
      },
      {
        "name": "data",
        "type": "uint8_t[16]",
        "baseType": "uint8_t",
        "arrayLength": 16,
        "elementSize": 1,
        "byteLength": 16,
        "offset": 2,
        "isExtension": false
      }
    ]
  },
  {
    "id": 170,
    "name": "DATA32",
    "dialect": "ardupilotmega",
    "crcExtra": 73,
    "baseLength": 34,
    "fullLength": 34,
    "fields": [
      {
        "name": "type",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "len",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 1,
        "isExtension": false,
        "units": "bytes"
      },
      {
        "name": "data",
        "type": "uint8_t[32]",
        "baseType": "uint8_t",
        "arrayLength": 32,
        "elementSize": 1,
        "byteLength": 32,
        "offset": 2,
        "isExtension": false
      }
    ]
  },
  {
    "id": 171,
    "name": "DATA64",
    "dialect": "ardupilotmega",
    "crcExtra": 181,
    "baseLength": 66,
    "fullLength": 66,
    "fields": [
      {
        "name": "type",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "len",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 1,
        "isExtension": false,
        "units": "bytes"
      },
      {
        "name": "data",
        "type": "uint8_t[64]",
        "baseType": "uint8_t",
        "arrayLength": 64,
        "elementSize": 1,
        "byteLength": 64,
        "offset": 2,
        "isExtension": false
      }
    ]
  },
  {
    "id": 172,
    "name": "DATA96",
    "dialect": "ardupilotmega",
    "crcExtra": 22,
    "baseLength": 98,
    "fullLength": 98,
    "fields": [
      {
        "name": "type",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "len",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 1,
        "isExtension": false,
        "units": "bytes"
      },
      {
        "name": "data",
        "type": "uint8_t[96]",
        "baseType": "uint8_t",
        "arrayLength": 96,
        "elementSize": 1,
        "byteLength": 96,
        "offset": 2,
        "isExtension": false
      }
    ]
  },
  {
    "id": 173,
    "name": "RANGEFINDER",
    "dialect": "ardupilotmega",
    "crcExtra": 83,
    "baseLength": 8,
    "fullLength": 8,
    "fields": [
      {
        "name": "distance",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "voltage",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "V"
      }
    ]
  },
  {
    "id": 174,
    "name": "AIRSPEED_AUTOCAL",
    "dialect": "ardupilotmega",
    "crcExtra": 167,
    "baseLength": 48,
    "fullLength": 48,
    "fields": [
      {
        "name": "vx",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "m/s"
      },
      {
        "name": "vy",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "m/s"
      },
      {
        "name": "vz",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "m/s"
      },
      {
        "name": "diff_pressure",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "Pa"
      },
      {
        "name": "EAS2TAS",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false
      },
      {
        "name": "ratio",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false
      },
      {
        "name": "state_x",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false
      },
      {
        "name": "state_y",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 28,
        "isExtension": false
      },
      {
        "name": "state_z",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 32,
        "isExtension": false
      },
      {
        "name": "Pax",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 36,
        "isExtension": false
      },
      {
        "name": "Pby",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 40,
        "isExtension": false
      },
      {
        "name": "Pcz",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 44,
        "isExtension": false
      }
    ]
  },
  {
    "id": 175,
    "name": "RALLY_POINT",
    "dialect": "ardupilotmega",
    "crcExtra": 138,
    "baseLength": 19,
    "fullLength": 19,
    "fields": [
      {
        "name": "lat",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "lng",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "alt",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 8,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "break_alt",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 10,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "land_dir",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 12,
        "isExtension": false,
        "units": "cdeg"
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 14,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 15,
        "isExtension": false
      },
      {
        "name": "idx",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 16,
        "isExtension": false
      },
      {
        "name": "count",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 17,
        "isExtension": false
      },
      {
        "name": "flags",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 18,
        "isExtension": false,
        "enumName": "RALLY_FLAGS"
      }
    ]
  },
  {
    "id": 176,
    "name": "RALLY_FETCH_POINT",
    "dialect": "ardupilotmega",
    "crcExtra": 234,
    "baseLength": 3,
    "fullLength": 3,
    "fields": [
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 1,
        "isExtension": false
      },
      {
        "name": "idx",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 2,
        "isExtension": false
      }
    ]
  },
  {
    "id": 177,
    "name": "COMPASSMOT_STATUS",
    "dialect": "ardupilotmega",
    "crcExtra": 240,
    "baseLength": 20,
    "fullLength": 20,
    "fields": [
      {
        "name": "current",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "A"
      },
      {
        "name": "CompensationX",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false
      },
      {
        "name": "CompensationY",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false
      },
      {
        "name": "CompensationZ",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false
      },
      {
        "name": "throttle",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 16,
        "isExtension": false,
        "units": "d%"
      },
      {
        "name": "interference",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 18,
        "isExtension": false,
        "units": "%"
      }
    ]
  },
  {
    "id": 178,
    "name": "AHRS2",
    "dialect": "ardupilotmega",
    "crcExtra": 47,
    "baseLength": 24,
    "fullLength": 24,
    "fields": [
      {
        "name": "roll",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "rad"
      },
      {
        "name": "pitch",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "rad"
      },
      {
        "name": "yaw",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "rad"
      },
      {
        "name": "altitude",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "lat",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "lng",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "units": "degE7"
      }
    ]
  },
  {
    "id": 179,
    "name": "CAMERA_STATUS",
    "dialect": "ardupilotmega",
    "crcExtra": 189,
    "baseLength": 29,
    "fullLength": 29,
    "fields": [
      {
        "name": "time_usec",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "p1",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false
      },
      {
        "name": "p2",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false
      },
      {
        "name": "p3",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false
      },
      {
        "name": "p4",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false
      },
      {
        "name": "img_idx",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 24,
        "isExtension": false
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 26,
        "isExtension": false
      },
      {
        "name": "cam_idx",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 27,
        "isExtension": false
      },
      {
        "name": "event_id",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 28,
        "isExtension": false,
        "enumName": "CAMERA_STATUS_TYPES"
      }
    ]
  },
  {
    "id": 180,
    "name": "CAMERA_FEEDBACK",
    "dialect": "ardupilotmega",
    "crcExtra": 52,
    "baseLength": 45,
    "fullLength": 47,
    "fields": [
      {
        "name": "time_usec",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "lat",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "lng",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "alt_msl",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "alt_rel",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "roll",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false,
        "units": "deg"
      },
      {
        "name": "pitch",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 28,
        "isExtension": false,
        "units": "deg"
      },
      {
        "name": "yaw",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 32,
        "isExtension": false,
        "units": "deg"
      },
      {
        "name": "foc_len",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 36,
        "isExtension": false,
        "units": "mm"
      },
      {
        "name": "img_idx",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 40,
        "isExtension": false
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 42,
        "isExtension": false
      },
      {
        "name": "cam_idx",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 43,
        "isExtension": false
      },
      {
        "name": "flags",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 44,
        "isExtension": false,
        "enumName": "CAMERA_FEEDBACK_FLAGS"
      },
      {
        "name": "completed_captures",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 45,
        "isExtension": true
      }
    ]
  },
  {
    "id": 181,
    "name": "BATTERY2",
    "dialect": "ardupilotmega",
    "crcExtra": 174,
    "baseLength": 4,
    "fullLength": 4,
    "fields": [
      {
        "name": "voltage",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 0,
        "isExtension": false,
        "units": "mV"
      },
      {
        "name": "current_battery",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 2,
        "isExtension": false,
        "units": "cA"
      }
    ]
  },
  {
    "id": 182,
    "name": "AHRS3",
    "dialect": "ardupilotmega",
    "crcExtra": 229,
    "baseLength": 40,
    "fullLength": 40,
    "fields": [
      {
        "name": "roll",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "rad"
      },
      {
        "name": "pitch",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "rad"
      },
      {
        "name": "yaw",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "rad"
      },
      {
        "name": "altitude",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "lat",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "lng",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "v1",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false
      },
      {
        "name": "v2",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 28,
        "isExtension": false
      },
      {
        "name": "v3",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 32,
        "isExtension": false
      },
      {
        "name": "v4",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 36,
        "isExtension": false
      }
    ]
  },
  {
    "id": 183,
    "name": "AUTOPILOT_VERSION_REQUEST",
    "dialect": "ardupilotmega",
    "crcExtra": 85,
    "baseLength": 2,
    "fullLength": 2,
    "fields": [
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 1,
        "isExtension": false
      }
    ]
  },
  {
    "id": 184,
    "name": "REMOTE_LOG_DATA_BLOCK",
    "dialect": "ardupilotmega",
    "crcExtra": 159,
    "baseLength": 206,
    "fullLength": 206,
    "fields": [
      {
        "name": "seqno",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "enumName": "MAV_REMOTE_LOG_DATA_BLOCK_COMMANDS"
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 4,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 5,
        "isExtension": false
      },
      {
        "name": "data",
        "type": "uint8_t[200]",
        "baseType": "uint8_t",
        "arrayLength": 200,
        "elementSize": 1,
        "byteLength": 200,
        "offset": 6,
        "isExtension": false
      }
    ]
  },
  {
    "id": 185,
    "name": "REMOTE_LOG_BLOCK_STATUS",
    "dialect": "ardupilotmega",
    "crcExtra": 186,
    "baseLength": 7,
    "fullLength": 7,
    "fields": [
      {
        "name": "seqno",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 4,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 5,
        "isExtension": false
      },
      {
        "name": "status",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 6,
        "isExtension": false,
        "enumName": "MAV_REMOTE_LOG_DATA_BLOCK_STATUSES"
      }
    ]
  },
  {
    "id": 186,
    "name": "LED_CONTROL",
    "dialect": "ardupilotmega",
    "crcExtra": 72,
    "baseLength": 29,
    "fullLength": 29,
    "fields": [
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 1,
        "isExtension": false
      },
      {
        "name": "instance",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 2,
        "isExtension": false
      },
      {
        "name": "pattern",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 3,
        "isExtension": false
      },
      {
        "name": "custom_len",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 4,
        "isExtension": false
      },
      {
        "name": "custom_bytes",
        "type": "uint8_t[24]",
        "baseType": "uint8_t",
        "arrayLength": 24,
        "elementSize": 1,
        "byteLength": 24,
        "offset": 5,
        "isExtension": false
      }
    ]
  },
  {
    "id": 191,
    "name": "MAG_CAL_PROGRESS",
    "dialect": "ardupilotmega",
    "crcExtra": 92,
    "baseLength": 27,
    "fullLength": 27,
    "fields": [
      {
        "name": "direction_x",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "direction_y",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false
      },
      {
        "name": "direction_z",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false
      },
      {
        "name": "compass_id",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 12,
        "isExtension": false
      },
      {
        "name": "cal_mask",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 13,
        "isExtension": false
      },
      {
        "name": "cal_status",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 14,
        "isExtension": false,
        "enumName": "MAG_CAL_STATUS"
      },
      {
        "name": "attempt",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 15,
        "isExtension": false
      },
      {
        "name": "completion_pct",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 16,
        "isExtension": false,
        "units": "%"
      },
      {
        "name": "completion_mask",
        "type": "uint8_t[10]",
        "baseType": "uint8_t",
        "arrayLength": 10,
        "elementSize": 1,
        "byteLength": 10,
        "offset": 17,
        "isExtension": false
      }
    ]
  },
  {
    "id": 192,
    "name": "MAG_CAL_REPORT",
    "dialect": "common",
    "crcExtra": 36,
    "baseLength": 44,
    "fullLength": 54,
    "fields": [
      {
        "name": "fitness",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "mgauss"
      },
      {
        "name": "ofs_x",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false
      },
      {
        "name": "ofs_y",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false
      },
      {
        "name": "ofs_z",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false
      },
      {
        "name": "diag_x",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false
      },
      {
        "name": "diag_y",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false
      },
      {
        "name": "diag_z",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false
      },
      {
        "name": "offdiag_x",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 28,
        "isExtension": false
      },
      {
        "name": "offdiag_y",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 32,
        "isExtension": false
      },
      {
        "name": "offdiag_z",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 36,
        "isExtension": false
      },
      {
        "name": "compass_id",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 40,
        "isExtension": false
      },
      {
        "name": "cal_mask",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 41,
        "isExtension": false
      },
      {
        "name": "cal_status",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 42,
        "isExtension": false,
        "enumName": "MAG_CAL_STATUS"
      },
      {
        "name": "autosaved",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 43,
        "isExtension": false
      },
      {
        "name": "orientation_confidence",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 44,
        "isExtension": true
      },
      {
        "name": "old_orientation",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 48,
        "isExtension": true,
        "enumName": "MAV_SENSOR_ORIENTATION"
      },
      {
        "name": "new_orientation",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 49,
        "isExtension": true,
        "enumName": "MAV_SENSOR_ORIENTATION"
      },
      {
        "name": "scale_factor",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 50,
        "isExtension": true
      }
    ]
  },
  {
    "id": 193,
    "name": "EKF_STATUS_REPORT",
    "dialect": "ardupilotmega",
    "crcExtra": 71,
    "baseLength": 22,
    "fullLength": 26,
    "fields": [
      {
        "name": "velocity_variance",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "pos_horiz_variance",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false
      },
      {
        "name": "pos_vert_variance",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false
      },
      {
        "name": "compass_variance",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false
      },
      {
        "name": "terrain_alt_variance",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false
      },
      {
        "name": "flags",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 20,
        "isExtension": false,
        "enumName": "EKF_STATUS_FLAGS"
      },
      {
        "name": "airspeed_variance",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 22,
        "isExtension": true
      }
    ]
  },
  {
    "id": 194,
    "name": "PID_TUNING",
    "dialect": "ardupilotmega",
    "crcExtra": 98,
    "baseLength": 25,
    "fullLength": 33,
    "fields": [
      {
        "name": "desired",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "achieved",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false
      },
      {
        "name": "FF",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false
      },
      {
        "name": "P",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false
      },
      {
        "name": "I",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false
      },
      {
        "name": "D",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false
      },
      {
        "name": "axis",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 24,
        "isExtension": false,
        "enumName": "PID_TUNING_AXIS"
      },
      {
        "name": "SRate",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 25,
        "isExtension": true
      },
      {
        "name": "PDmod",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 29,
        "isExtension": true
      }
    ]
  },
  {
    "id": 195,
    "name": "DEEPSTALL",
    "dialect": "ardupilotmega",
    "crcExtra": 120,
    "baseLength": 37,
    "fullLength": 37,
    "fields": [
      {
        "name": "landing_lat",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "landing_lon",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "path_lat",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "path_lon",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "arc_entry_lat",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "arc_entry_lon",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "altitude",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "expected_travel_distance",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 28,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "cross_track_error",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 32,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "stage",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 36,
        "isExtension": false,
        "enumName": "DEEPSTALL_STAGE"
      }
    ]
  },
  {
    "id": 200,
    "name": "GIMBAL_REPORT",
    "dialect": "ardupilotmega",
    "crcExtra": 134,
    "baseLength": 42,
    "fullLength": 42,
    "fields": [
      {
        "name": "delta_time",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "s"
      },
      {
        "name": "delta_angle_x",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "rad"
      },
      {
        "name": "delta_angle_y",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "rad"
      },
      {
        "name": "delta_angle_z",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "rad"
      },
      {
        "name": "delta_velocity_x",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "m/s"
      },
      {
        "name": "delta_velocity_y",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "units": "m/s"
      },
      {
        "name": "delta_velocity_z",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false,
        "units": "m/s"
      },
      {
        "name": "joint_roll",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 28,
        "isExtension": false,
        "units": "rad"
      },
      {
        "name": "joint_el",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 32,
        "isExtension": false,
        "units": "rad"
      },
      {
        "name": "joint_az",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 36,
        "isExtension": false,
        "units": "rad"
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 40,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 41,
        "isExtension": false
      }
    ]
  },
  {
    "id": 201,
    "name": "GIMBAL_CONTROL",
    "dialect": "ardupilotmega",
    "crcExtra": 205,
    "baseLength": 14,
    "fullLength": 14,
    "fields": [
      {
        "name": "demanded_rate_x",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "rad/s"
      },
      {
        "name": "demanded_rate_y",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "rad/s"
      },
      {
        "name": "demanded_rate_z",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "rad/s"
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 12,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 13,
        "isExtension": false
      }
    ]
  },
  {
    "id": 214,
    "name": "GIMBAL_TORQUE_CMD_REPORT",
    "dialect": "ardupilotmega",
    "crcExtra": 69,
    "baseLength": 8,
    "fullLength": 8,
    "fields": [
      {
        "name": "rl_torque_cmd",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "el_torque_cmd",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 2,
        "isExtension": false
      },
      {
        "name": "az_torque_cmd",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 4,
        "isExtension": false
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 6,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 7,
        "isExtension": false
      }
    ]
  },
  {
    "id": 215,
    "name": "GOPRO_HEARTBEAT",
    "dialect": "ardupilotmega",
    "crcExtra": 101,
    "baseLength": 3,
    "fullLength": 3,
    "fields": [
      {
        "name": "status",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 0,
        "isExtension": false,
        "enumName": "GOPRO_HEARTBEAT_STATUS"
      },
      {
        "name": "capture_mode",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 1,
        "isExtension": false,
        "enumName": "GOPRO_CAPTURE_MODE"
      },
      {
        "name": "flags",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 2,
        "isExtension": false,
        "enumName": "GOPRO_HEARTBEAT_FLAGS"
      }
    ]
  },
  {
    "id": 216,
    "name": "GOPRO_GET_REQUEST",
    "dialect": "ardupilotmega",
    "crcExtra": 50,
    "baseLength": 3,
    "fullLength": 3,
    "fields": [
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 1,
        "isExtension": false
      },
      {
        "name": "cmd_id",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 2,
        "isExtension": false,
        "enumName": "GOPRO_COMMAND"
      }
    ]
  },
  {
    "id": 217,
    "name": "GOPRO_GET_RESPONSE",
    "dialect": "ardupilotmega",
    "crcExtra": 202,
    "baseLength": 6,
    "fullLength": 6,
    "fields": [
      {
        "name": "cmd_id",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 0,
        "isExtension": false,
        "enumName": "GOPRO_COMMAND"
      },
      {
        "name": "status",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 1,
        "isExtension": false,
        "enumName": "GOPRO_REQUEST_STATUS"
      },
      {
        "name": "value",
        "type": "uint8_t[4]",
        "baseType": "uint8_t",
        "arrayLength": 4,
        "elementSize": 1,
        "byteLength": 4,
        "offset": 2,
        "isExtension": false
      }
    ]
  },
  {
    "id": 218,
    "name": "GOPRO_SET_REQUEST",
    "dialect": "ardupilotmega",
    "crcExtra": 17,
    "baseLength": 7,
    "fullLength": 7,
    "fields": [
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 1,
        "isExtension": false
      },
      {
        "name": "cmd_id",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 2,
        "isExtension": false,
        "enumName": "GOPRO_COMMAND"
      },
      {
        "name": "value",
        "type": "uint8_t[4]",
        "baseType": "uint8_t",
        "arrayLength": 4,
        "elementSize": 1,
        "byteLength": 4,
        "offset": 3,
        "isExtension": false
      }
    ]
  },
  {
    "id": 219,
    "name": "GOPRO_SET_RESPONSE",
    "dialect": "ardupilotmega",
    "crcExtra": 162,
    "baseLength": 2,
    "fullLength": 2,
    "fields": [
      {
        "name": "cmd_id",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 0,
        "isExtension": false,
        "enumName": "GOPRO_COMMAND"
      },
      {
        "name": "status",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 1,
        "isExtension": false,
        "enumName": "GOPRO_REQUEST_STATUS"
      }
    ]
  },
  {
    "id": 225,
    "name": "EFI_STATUS",
    "dialect": "common",
    "crcExtra": 208,
    "baseLength": 65,
    "fullLength": 73,
    "fields": [
      {
        "name": "ecu_index",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "rpm",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false
      },
      {
        "name": "fuel_consumed",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "cm^3"
      },
      {
        "name": "fuel_flow",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "cm^3/min"
      },
      {
        "name": "engine_load",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "%"
      },
      {
        "name": "throttle_position",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "units": "%"
      },
      {
        "name": "spark_dwell_time",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "barometric_pressure",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 28,
        "isExtension": false,
        "units": "kPa"
      },
      {
        "name": "intake_manifold_pressure",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 32,
        "isExtension": false,
        "units": "kPa"
      },
      {
        "name": "intake_manifold_temperature",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 36,
        "isExtension": false,
        "units": "degC"
      },
      {
        "name": "cylinder_head_temperature",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 40,
        "isExtension": false,
        "units": "degC"
      },
      {
        "name": "ignition_timing",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 44,
        "isExtension": false,
        "units": "deg"
      },
      {
        "name": "injection_time",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 48,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "exhaust_gas_temperature",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 52,
        "isExtension": false,
        "units": "degC"
      },
      {
        "name": "throttle_out",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 56,
        "isExtension": false,
        "units": "%"
      },
      {
        "name": "pt_compensation",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 60,
        "isExtension": false
      },
      {
        "name": "health",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 64,
        "isExtension": false
      },
      {
        "name": "ignition_voltage",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 65,
        "isExtension": true,
        "units": "V"
      },
      {
        "name": "fuel_pressure",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 69,
        "isExtension": true,
        "units": "kPa"
      }
    ]
  },
  {
    "id": 226,
    "name": "RPM",
    "dialect": "ardupilotmega",
    "crcExtra": 207,
    "baseLength": 8,
    "fullLength": 8,
    "fields": [
      {
        "name": "rpm1",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "rpm2",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false
      }
    ]
  },
  {
    "id": 230,
    "name": "ESTIMATOR_STATUS",
    "dialect": "common",
    "crcExtra": 163,
    "baseLength": 42,
    "fullLength": 42,
    "fields": [
      {
        "name": "time_usec",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "vel_ratio",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false
      },
      {
        "name": "pos_horiz_ratio",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false
      },
      {
        "name": "pos_vert_ratio",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false
      },
      {
        "name": "mag_ratio",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false
      },
      {
        "name": "hagl_ratio",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false
      },
      {
        "name": "tas_ratio",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 28,
        "isExtension": false
      },
      {
        "name": "pos_horiz_accuracy",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 32,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "pos_vert_accuracy",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 36,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "flags",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 40,
        "isExtension": false,
        "enumName": "ESTIMATOR_STATUS_FLAGS"
      }
    ]
  },
  {
    "id": 231,
    "name": "WIND_COV",
    "dialect": "common",
    "crcExtra": 105,
    "baseLength": 40,
    "fullLength": 40,
    "fields": [
      {
        "name": "time_usec",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "wind_x",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "m/s",
        "invalid": "NaN"
      },
      {
        "name": "wind_y",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "m/s",
        "invalid": "NaN"
      },
      {
        "name": "wind_z",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "m/s",
        "invalid": "NaN"
      },
      {
        "name": "var_horiz",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "units": "m/s",
        "invalid": "NaN"
      },
      {
        "name": "var_vert",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false,
        "units": "m/s",
        "invalid": "NaN"
      },
      {
        "name": "wind_alt",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 28,
        "isExtension": false,
        "units": "m",
        "invalid": "NaN"
      },
      {
        "name": "horiz_accuracy",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 32,
        "isExtension": false,
        "units": "m/s",
        "invalid": "0"
      },
      {
        "name": "vert_accuracy",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 36,
        "isExtension": false,
        "units": "m/s",
        "invalid": "0"
      }
    ]
  },
  {
    "id": 232,
    "name": "GPS_INPUT",
    "dialect": "common",
    "crcExtra": 151,
    "baseLength": 63,
    "fullLength": 65,
    "fields": [
      {
        "name": "time_usec",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "time_week_ms",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "lat",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "lon",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "alt",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "hdop",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false,
        "invalid": "UINT16_MAX"
      },
      {
        "name": "vdop",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 28,
        "isExtension": false,
        "invalid": "UINT16_MAX"
      },
      {
        "name": "vn",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 32,
        "isExtension": false,
        "units": "m/s"
      },
      {
        "name": "ve",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 36,
        "isExtension": false,
        "units": "m/s"
      },
      {
        "name": "vd",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 40,
        "isExtension": false,
        "units": "m/s"
      },
      {
        "name": "speed_accuracy",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 44,
        "isExtension": false,
        "units": "m/s"
      },
      {
        "name": "horiz_accuracy",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 48,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "vert_accuracy",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 52,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "ignore_flags",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 56,
        "isExtension": false,
        "enumName": "GPS_INPUT_IGNORE_FLAGS"
      },
      {
        "name": "time_week",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 58,
        "isExtension": false
      },
      {
        "name": "gps_id",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 60,
        "isExtension": false
      },
      {
        "name": "fix_type",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 61,
        "isExtension": false,
        "enumName": "GPS_FIX_TYPE"
      },
      {
        "name": "satellites_visible",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 62,
        "isExtension": false
      },
      {
        "name": "yaw",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 63,
        "isExtension": true,
        "units": "cdeg",
        "invalid": "0"
      }
    ]
  },
  {
    "id": 233,
    "name": "GPS_RTCM_DATA",
    "dialect": "common",
    "crcExtra": 35,
    "baseLength": 182,
    "fullLength": 182,
    "fields": [
      {
        "name": "flags",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "len",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 1,
        "isExtension": false,
        "units": "bytes"
      },
      {
        "name": "data",
        "type": "uint8_t[180]",
        "baseType": "uint8_t",
        "arrayLength": 180,
        "elementSize": 1,
        "byteLength": 180,
        "offset": 2,
        "isExtension": false
      }
    ]
  },
  {
    "id": 234,
    "name": "HIGH_LATENCY",
    "dialect": "common",
    "crcExtra": 150,
    "baseLength": 40,
    "fullLength": 40,
    "fields": [
      {
        "name": "custom_mode",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "latitude",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "longitude",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "roll",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 12,
        "isExtension": false,
        "units": "cdeg"
      },
      {
        "name": "pitch",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 14,
        "isExtension": false,
        "units": "cdeg"
      },
      {
        "name": "heading",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 16,
        "isExtension": false,
        "units": "cdeg"
      },
      {
        "name": "heading_sp",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 18,
        "isExtension": false,
        "units": "cdeg"
      },
      {
        "name": "altitude_amsl",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 20,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "altitude_sp",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 22,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "wp_distance",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 24,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "base_mode",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 26,
        "isExtension": false,
        "enumName": "MAV_MODE_FLAG"
      },
      {
        "name": "landed_state",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 27,
        "isExtension": false,
        "enumName": "MAV_LANDED_STATE"
      },
      {
        "name": "throttle",
        "type": "int8_t",
        "baseType": "int8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 28,
        "isExtension": false,
        "units": "%"
      },
      {
        "name": "airspeed",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 29,
        "isExtension": false,
        "units": "m/s"
      },
      {
        "name": "airspeed_sp",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 30,
        "isExtension": false,
        "units": "m/s"
      },
      {
        "name": "groundspeed",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 31,
        "isExtension": false,
        "units": "m/s"
      },
      {
        "name": "climb_rate",
        "type": "int8_t",
        "baseType": "int8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 32,
        "isExtension": false,
        "units": "m/s"
      },
      {
        "name": "gps_nsat",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 33,
        "isExtension": false,
        "invalid": "UINT8_MAX"
      },
      {
        "name": "gps_fix_type",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 34,
        "isExtension": false,
        "enumName": "GPS_FIX_TYPE"
      },
      {
        "name": "battery_remaining",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 35,
        "isExtension": false,
        "units": "%"
      },
      {
        "name": "temperature",
        "type": "int8_t",
        "baseType": "int8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 36,
        "isExtension": false,
        "units": "degC"
      },
      {
        "name": "temperature_air",
        "type": "int8_t",
        "baseType": "int8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 37,
        "isExtension": false,
        "units": "degC"
      },
      {
        "name": "failsafe",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 38,
        "isExtension": false
      },
      {
        "name": "wp_num",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 39,
        "isExtension": false
      }
    ]
  },
  {
    "id": 235,
    "name": "HIGH_LATENCY2",
    "dialect": "common",
    "crcExtra": 179,
    "baseLength": 42,
    "fullLength": 42,
    "fields": [
      {
        "name": "timestamp",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "latitude",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "longitude",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "custom_mode",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 12,
        "isExtension": false
      },
      {
        "name": "altitude",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 14,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "target_altitude",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 16,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "target_distance",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 18,
        "isExtension": false,
        "units": "dam"
      },
      {
        "name": "wp_num",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 20,
        "isExtension": false
      },
      {
        "name": "failure_flags",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 22,
        "isExtension": false,
        "enumName": "HL_FAILURE_FLAG"
      },
      {
        "name": "type",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 24,
        "isExtension": false,
        "enumName": "MAV_TYPE"
      },
      {
        "name": "autopilot",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 25,
        "isExtension": false,
        "enumName": "MAV_AUTOPILOT"
      },
      {
        "name": "heading",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 26,
        "isExtension": false,
        "units": "deg/2"
      },
      {
        "name": "target_heading",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 27,
        "isExtension": false,
        "units": "deg/2"
      },
      {
        "name": "throttle",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 28,
        "isExtension": false,
        "units": "%"
      },
      {
        "name": "airspeed",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 29,
        "isExtension": false,
        "units": "m/s*5"
      },
      {
        "name": "airspeed_sp",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 30,
        "isExtension": false,
        "units": "m/s*5"
      },
      {
        "name": "groundspeed",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 31,
        "isExtension": false,
        "units": "m/s*5"
      },
      {
        "name": "windspeed",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 32,
        "isExtension": false,
        "units": "m/s*5"
      },
      {
        "name": "wind_heading",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 33,
        "isExtension": false,
        "units": "deg/2"
      },
      {
        "name": "eph",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 34,
        "isExtension": false,
        "units": "dm"
      },
      {
        "name": "epv",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 35,
        "isExtension": false,
        "units": "dm"
      },
      {
        "name": "temperature_air",
        "type": "int8_t",
        "baseType": "int8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 36,
        "isExtension": false,
        "units": "degC"
      },
      {
        "name": "climb_rate",
        "type": "int8_t",
        "baseType": "int8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 37,
        "isExtension": false,
        "units": "dm/s"
      },
      {
        "name": "battery",
        "type": "int8_t",
        "baseType": "int8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 38,
        "isExtension": false,
        "units": "%",
        "invalid": "-1"
      },
      {
        "name": "custom0",
        "type": "int8_t",
        "baseType": "int8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 39,
        "isExtension": false
      },
      {
        "name": "custom1",
        "type": "int8_t",
        "baseType": "int8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 40,
        "isExtension": false
      },
      {
        "name": "custom2",
        "type": "int8_t",
        "baseType": "int8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 41,
        "isExtension": false
      }
    ]
  },
  {
    "id": 241,
    "name": "VIBRATION",
    "dialect": "common",
    "crcExtra": 90,
    "baseLength": 32,
    "fullLength": 32,
    "fields": [
      {
        "name": "time_usec",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "vibration_x",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false
      },
      {
        "name": "vibration_y",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false
      },
      {
        "name": "vibration_z",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false
      },
      {
        "name": "clipping_0",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false
      },
      {
        "name": "clipping_1",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false
      },
      {
        "name": "clipping_2",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 28,
        "isExtension": false
      }
    ]
  },
  {
    "id": 242,
    "name": "HOME_POSITION",
    "dialect": "common",
    "crcExtra": 104,
    "baseLength": 52,
    "fullLength": 60,
    "fields": [
      {
        "name": "latitude",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "longitude",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "altitude",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "mm"
      },
      {
        "name": "x",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "y",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "z",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "q",
        "type": "float[4]",
        "baseType": "float",
        "arrayLength": 4,
        "elementSize": 4,
        "byteLength": 16,
        "offset": 24,
        "isExtension": false,
        "invalid": "[NaN]"
      },
      {
        "name": "approach_x",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 40,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "approach_y",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 44,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "approach_z",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 48,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "time_usec",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 52,
        "isExtension": true,
        "units": "us"
      }
    ]
  },
  {
    "id": 243,
    "name": "SET_HOME_POSITION",
    "dialect": "common",
    "crcExtra": 85,
    "baseLength": 53,
    "fullLength": 61,
    "fields": [
      {
        "name": "latitude",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "longitude",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "altitude",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "mm"
      },
      {
        "name": "x",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "y",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "z",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "q",
        "type": "float[4]",
        "baseType": "float",
        "arrayLength": 4,
        "elementSize": 4,
        "byteLength": 16,
        "offset": 24,
        "isExtension": false
      },
      {
        "name": "approach_x",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 40,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "approach_y",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 44,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "approach_z",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 48,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 52,
        "isExtension": false
      },
      {
        "name": "time_usec",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 53,
        "isExtension": true,
        "units": "us"
      }
    ]
  },
  {
    "id": 244,
    "name": "MESSAGE_INTERVAL",
    "dialect": "common",
    "crcExtra": 95,
    "baseLength": 6,
    "fullLength": 6,
    "fields": [
      {
        "name": "interval_us",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "message_id",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 4,
        "isExtension": false
      }
    ]
  },
  {
    "id": 245,
    "name": "EXTENDED_SYS_STATE",
    "dialect": "common",
    "crcExtra": 130,
    "baseLength": 2,
    "fullLength": 2,
    "fields": [
      {
        "name": "vtol_state",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 0,
        "isExtension": false,
        "enumName": "MAV_VTOL_STATE"
      },
      {
        "name": "landed_state",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 1,
        "isExtension": false,
        "enumName": "MAV_LANDED_STATE"
      }
    ]
  },
  {
    "id": 246,
    "name": "ADSB_VEHICLE",
    "dialect": "common",
    "crcExtra": 184,
    "baseLength": 38,
    "fullLength": 38,
    "fields": [
      {
        "name": "ICAO_address",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "lat",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "degE7",
        "invalid": "INT32_MAX"
      },
      {
        "name": "lon",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "degE7",
        "invalid": "INT32_MAX"
      },
      {
        "name": "altitude",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "mm",
        "invalid": "INT32_MAX"
      },
      {
        "name": "heading",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 16,
        "isExtension": false,
        "units": "cdeg",
        "invalid": "UINT16_MAX"
      },
      {
        "name": "hor_velocity",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 18,
        "isExtension": false,
        "units": "cm/s",
        "invalid": "UINT16_MAX"
      },
      {
        "name": "ver_velocity",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 20,
        "isExtension": false,
        "units": "cm/s",
        "invalid": "INT16_MAX"
      },
      {
        "name": "flags",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 22,
        "isExtension": false,
        "enumName": "ADSB_FLAGS"
      },
      {
        "name": "squawk",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 24,
        "isExtension": false
      },
      {
        "name": "altitude_type",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 26,
        "isExtension": false,
        "enumName": "ADSB_ALTITUDE_TYPE"
      },
      {
        "name": "callsign",
        "type": "char[9]",
        "baseType": "char",
        "arrayLength": 9,
        "elementSize": 1,
        "byteLength": 9,
        "offset": 27,
        "isExtension": false
      },
      {
        "name": "emitter_type",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 36,
        "isExtension": false,
        "enumName": "ADSB_EMITTER_TYPE"
      },
      {
        "name": "tslc",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 37,
        "isExtension": false,
        "units": "s"
      }
    ]
  },
  {
    "id": 247,
    "name": "COLLISION",
    "dialect": "common",
    "crcExtra": 81,
    "baseLength": 19,
    "fullLength": 19,
    "fields": [
      {
        "name": "id",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "time_to_minimum_delta",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "s"
      },
      {
        "name": "altitude_minimum_delta",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "horizontal_minimum_delta",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "src",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 16,
        "isExtension": false,
        "enumName": "MAV_COLLISION_SRC"
      },
      {
        "name": "action",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 17,
        "isExtension": false,
        "enumName": "MAV_COLLISION_ACTION"
      },
      {
        "name": "threat_level",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 18,
        "isExtension": false,
        "enumName": "MAV_COLLISION_THREAT_LEVEL"
      }
    ]
  },
  {
    "id": 248,
    "name": "V2_EXTENSION",
    "dialect": "common",
    "crcExtra": 8,
    "baseLength": 254,
    "fullLength": 254,
    "fields": [
      {
        "name": "message_type",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "target_network",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 2,
        "isExtension": false
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 3,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 4,
        "isExtension": false
      },
      {
        "name": "payload",
        "type": "uint8_t[249]",
        "baseType": "uint8_t",
        "arrayLength": 249,
        "elementSize": 1,
        "byteLength": 249,
        "offset": 5,
        "isExtension": false
      }
    ]
  },
  {
    "id": 249,
    "name": "MEMORY_VECT",
    "dialect": "common",
    "crcExtra": 204,
    "baseLength": 36,
    "fullLength": 36,
    "fields": [
      {
        "name": "address",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "ver",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 2,
        "isExtension": false,
        "invalid": "0"
      },
      {
        "name": "type",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 3,
        "isExtension": false
      },
      {
        "name": "value",
        "type": "int8_t[32]",
        "baseType": "int8_t",
        "arrayLength": 32,
        "elementSize": 1,
        "byteLength": 32,
        "offset": 4,
        "isExtension": false
      }
    ]
  },
  {
    "id": 250,
    "name": "DEBUG_VECT",
    "dialect": "common",
    "crcExtra": 49,
    "baseLength": 30,
    "fullLength": 30,
    "fields": [
      {
        "name": "time_usec",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "x",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false
      },
      {
        "name": "y",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false
      },
      {
        "name": "z",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false
      },
      {
        "name": "name",
        "type": "char[10]",
        "baseType": "char",
        "arrayLength": 10,
        "elementSize": 1,
        "byteLength": 10,
        "offset": 20,
        "isExtension": false
      }
    ]
  },
  {
    "id": 251,
    "name": "NAMED_VALUE_FLOAT",
    "dialect": "common",
    "crcExtra": 170,
    "baseLength": 18,
    "fullLength": 18,
    "fields": [
      {
        "name": "time_boot_ms",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "value",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false
      },
      {
        "name": "name",
        "type": "char[10]",
        "baseType": "char",
        "arrayLength": 10,
        "elementSize": 1,
        "byteLength": 10,
        "offset": 8,
        "isExtension": false
      }
    ]
  },
  {
    "id": 252,
    "name": "NAMED_VALUE_INT",
    "dialect": "common",
    "crcExtra": 44,
    "baseLength": 18,
    "fullLength": 18,
    "fields": [
      {
        "name": "time_boot_ms",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "value",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false
      },
      {
        "name": "name",
        "type": "char[10]",
        "baseType": "char",
        "arrayLength": 10,
        "elementSize": 1,
        "byteLength": 10,
        "offset": 8,
        "isExtension": false
      }
    ]
  },
  {
    "id": 253,
    "name": "STATUSTEXT",
    "dialect": "common",
    "crcExtra": 83,
    "baseLength": 51,
    "fullLength": 54,
    "fields": [
      {
        "name": "severity",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 0,
        "isExtension": false,
        "enumName": "MAV_SEVERITY"
      },
      {
        "name": "text",
        "type": "char[50]",
        "baseType": "char",
        "arrayLength": 50,
        "elementSize": 1,
        "byteLength": 50,
        "offset": 1,
        "isExtension": false
      },
      {
        "name": "id",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 51,
        "isExtension": true
      },
      {
        "name": "chunk_seq",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 53,
        "isExtension": true
      }
    ]
  },
  {
    "id": 254,
    "name": "DEBUG",
    "dialect": "common",
    "crcExtra": 46,
    "baseLength": 9,
    "fullLength": 9,
    "fields": [
      {
        "name": "time_boot_ms",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "value",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false
      },
      {
        "name": "ind",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 8,
        "isExtension": false
      }
    ]
  },
  {
    "id": 256,
    "name": "SETUP_SIGNING",
    "dialect": "common",
    "crcExtra": 71,
    "baseLength": 42,
    "fullLength": 42,
    "fields": [
      {
        "name": "initial_timestamp",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 8,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 9,
        "isExtension": false
      },
      {
        "name": "secret_key",
        "type": "uint8_t[32]",
        "baseType": "uint8_t",
        "arrayLength": 32,
        "elementSize": 1,
        "byteLength": 32,
        "offset": 10,
        "isExtension": false
      }
    ]
  },
  {
    "id": 257,
    "name": "BUTTON_CHANGE",
    "dialect": "common",
    "crcExtra": 131,
    "baseLength": 9,
    "fullLength": 9,
    "fields": [
      {
        "name": "time_boot_ms",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "last_change_ms",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "state",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 8,
        "isExtension": false
      }
    ]
  },
  {
    "id": 258,
    "name": "PLAY_TUNE",
    "dialect": "common",
    "crcExtra": 187,
    "baseLength": 32,
    "fullLength": 232,
    "fields": [
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 1,
        "isExtension": false
      },
      {
        "name": "tune",
        "type": "char[30]",
        "baseType": "char",
        "arrayLength": 30,
        "elementSize": 1,
        "byteLength": 30,
        "offset": 2,
        "isExtension": false
      },
      {
        "name": "tune2",
        "type": "char[200]",
        "baseType": "char",
        "arrayLength": 200,
        "elementSize": 1,
        "byteLength": 200,
        "offset": 32,
        "isExtension": true
      }
    ]
  },
  {
    "id": 259,
    "name": "CAMERA_INFORMATION",
    "dialect": "common",
    "crcExtra": 92,
    "baseLength": 235,
    "fullLength": 237,
    "fields": [
      {
        "name": "time_boot_ms",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "firmware_version",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "invalid": "0"
      },
      {
        "name": "focal_length",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "mm",
        "invalid": "NaN"
      },
      {
        "name": "sensor_size_h",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "mm",
        "invalid": "NaN"
      },
      {
        "name": "sensor_size_v",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "mm",
        "invalid": "NaN"
      },
      {
        "name": "flags",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "enumName": "CAMERA_CAP_FLAGS"
      },
      {
        "name": "resolution_h",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 24,
        "isExtension": false,
        "units": "pix",
        "invalid": "0"
      },
      {
        "name": "resolution_v",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 26,
        "isExtension": false,
        "units": "pix",
        "invalid": "0"
      },
      {
        "name": "cam_definition_version",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 28,
        "isExtension": false
      },
      {
        "name": "vendor_name",
        "type": "uint8_t[32]",
        "baseType": "uint8_t",
        "arrayLength": 32,
        "elementSize": 1,
        "byteLength": 32,
        "offset": 30,
        "isExtension": false
      },
      {
        "name": "model_name",
        "type": "uint8_t[32]",
        "baseType": "uint8_t",
        "arrayLength": 32,
        "elementSize": 1,
        "byteLength": 32,
        "offset": 62,
        "isExtension": false
      },
      {
        "name": "lens_id",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 94,
        "isExtension": false,
        "invalid": "0"
      },
      {
        "name": "cam_definition_uri",
        "type": "char[140]",
        "baseType": "char",
        "arrayLength": 140,
        "elementSize": 1,
        "byteLength": 140,
        "offset": 95,
        "isExtension": false
      },
      {
        "name": "gimbal_device_id",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 235,
        "isExtension": true,
        "invalid": "0"
      },
      {
        "name": "camera_device_id",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 236,
        "isExtension": true
      }
    ]
  },
  {
    "id": 260,
    "name": "CAMERA_SETTINGS",
    "dialect": "common",
    "crcExtra": 146,
    "baseLength": 5,
    "fullLength": 14,
    "fields": [
      {
        "name": "time_boot_ms",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "mode_id",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 4,
        "isExtension": false,
        "enumName": "CAMERA_MODE"
      },
      {
        "name": "zoomLevel",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 5,
        "isExtension": true,
        "invalid": "NaN"
      },
      {
        "name": "focusLevel",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 9,
        "isExtension": true,
        "invalid": "NaN"
      },
      {
        "name": "camera_device_id",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 13,
        "isExtension": true
      }
    ]
  },
  {
    "id": 261,
    "name": "STORAGE_INFORMATION",
    "dialect": "common",
    "crcExtra": 179,
    "baseLength": 27,
    "fullLength": 61,
    "fields": [
      {
        "name": "time_boot_ms",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "total_capacity",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "MiB"
      },
      {
        "name": "used_capacity",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "MiB"
      },
      {
        "name": "available_capacity",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "MiB"
      },
      {
        "name": "read_speed",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "MiB/s"
      },
      {
        "name": "write_speed",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "units": "MiB/s"
      },
      {
        "name": "storage_id",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 24,
        "isExtension": false
      },
      {
        "name": "storage_count",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 25,
        "isExtension": false
      },
      {
        "name": "status",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 26,
        "isExtension": false,
        "enumName": "STORAGE_STATUS"
      },
      {
        "name": "type",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 27,
        "isExtension": true,
        "enumName": "STORAGE_TYPE"
      },
      {
        "name": "name",
        "type": "char[32]",
        "baseType": "char",
        "arrayLength": 32,
        "elementSize": 1,
        "byteLength": 32,
        "offset": 28,
        "isExtension": true
      },
      {
        "name": "storage_usage",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 60,
        "isExtension": true,
        "enumName": "STORAGE_USAGE_FLAG"
      }
    ]
  },
  {
    "id": 262,
    "name": "CAMERA_CAPTURE_STATUS",
    "dialect": "common",
    "crcExtra": 12,
    "baseLength": 18,
    "fullLength": 23,
    "fields": [
      {
        "name": "time_boot_ms",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "image_interval",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "s"
      },
      {
        "name": "recording_time_ms",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "available_capacity",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "MiB"
      },
      {
        "name": "image_status",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 16,
        "isExtension": false
      },
      {
        "name": "video_status",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 17,
        "isExtension": false
      },
      {
        "name": "image_count",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 18,
        "isExtension": true
      },
      {
        "name": "camera_device_id",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 22,
        "isExtension": true
      }
    ]
  },
  {
    "id": 263,
    "name": "CAMERA_IMAGE_CAPTURED",
    "dialect": "common",
    "crcExtra": 133,
    "baseLength": 255,
    "fullLength": 255,
    "fields": [
      {
        "name": "time_utc",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "us",
        "invalid": "0"
      },
      {
        "name": "time_boot_ms",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "lat",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "lon",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "alt",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "units": "mm"
      },
      {
        "name": "relative_alt",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false,
        "units": "mm"
      },
      {
        "name": "q",
        "type": "float[4]",
        "baseType": "float",
        "arrayLength": 4,
        "elementSize": 4,
        "byteLength": 16,
        "offset": 28,
        "isExtension": false
      },
      {
        "name": "image_index",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 44,
        "isExtension": false
      },
      {
        "name": "camera_id",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 48,
        "isExtension": false
      },
      {
        "name": "capture_result",
        "type": "int8_t",
        "baseType": "int8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 49,
        "isExtension": false,
        "enumName": "MAV_BOOL"
      },
      {
        "name": "file_url",
        "type": "char[205]",
        "baseType": "char",
        "arrayLength": 205,
        "elementSize": 1,
        "byteLength": 205,
        "offset": 50,
        "isExtension": false
      }
    ]
  },
  {
    "id": 264,
    "name": "FLIGHT_INFORMATION",
    "dialect": "common",
    "crcExtra": 49,
    "baseLength": 28,
    "fullLength": 32,
    "fields": [
      {
        "name": "arming_time_utc",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "us",
        "invalid": "0"
      },
      {
        "name": "takeoff_time_utc",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 8,
        "isExtension": false,
        "units": "us",
        "invalid": "0"
      },
      {
        "name": "flight_uuid",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 16,
        "isExtension": false,
        "invalid": "0"
      },
      {
        "name": "time_boot_ms",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "landing_time",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 28,
        "isExtension": true,
        "units": "ms",
        "invalid": "0"
      }
    ]
  },
  {
    "id": 265,
    "name": "MOUNT_ORIENTATION",
    "dialect": "common",
    "crcExtra": 26,
    "baseLength": 16,
    "fullLength": 20,
    "fields": [
      {
        "name": "time_boot_ms",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "roll",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "deg",
        "invalid": "NaN"
      },
      {
        "name": "pitch",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "deg",
        "invalid": "NaN"
      },
      {
        "name": "yaw",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "deg",
        "invalid": "NaN"
      },
      {
        "name": "yaw_absolute",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": true,
        "units": "deg",
        "invalid": "NaN"
      }
    ]
  },
  {
    "id": 266,
    "name": "LOGGING_DATA",
    "dialect": "common",
    "crcExtra": 193,
    "baseLength": 255,
    "fullLength": 255,
    "fields": [
      {
        "name": "sequence",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 2,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 3,
        "isExtension": false
      },
      {
        "name": "length",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 4,
        "isExtension": false,
        "units": "bytes"
      },
      {
        "name": "first_message_offset",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 5,
        "isExtension": false,
        "units": "bytes",
        "invalid": "UINT8_MAX"
      },
      {
        "name": "data",
        "type": "uint8_t[249]",
        "baseType": "uint8_t",
        "arrayLength": 249,
        "elementSize": 1,
        "byteLength": 249,
        "offset": 6,
        "isExtension": false
      }
    ]
  },
  {
    "id": 267,
    "name": "LOGGING_DATA_ACKED",
    "dialect": "common",
    "crcExtra": 35,
    "baseLength": 255,
    "fullLength": 255,
    "fields": [
      {
        "name": "sequence",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 2,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 3,
        "isExtension": false
      },
      {
        "name": "length",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 4,
        "isExtension": false,
        "units": "bytes"
      },
      {
        "name": "first_message_offset",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 5,
        "isExtension": false,
        "units": "bytes",
        "invalid": "UINT8_MAX"
      },
      {
        "name": "data",
        "type": "uint8_t[249]",
        "baseType": "uint8_t",
        "arrayLength": 249,
        "elementSize": 1,
        "byteLength": 249,
        "offset": 6,
        "isExtension": false
      }
    ]
  },
  {
    "id": 268,
    "name": "LOGGING_ACK",
    "dialect": "common",
    "crcExtra": 14,
    "baseLength": 4,
    "fullLength": 4,
    "fields": [
      {
        "name": "sequence",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 2,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 3,
        "isExtension": false
      }
    ]
  },
  {
    "id": 269,
    "name": "VIDEO_STREAM_INFORMATION",
    "dialect": "common",
    "crcExtra": 109,
    "baseLength": 213,
    "fullLength": 217,
    "fields": [
      {
        "name": "framerate",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "Hz"
      },
      {
        "name": "bitrate",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "bits/s"
      },
      {
        "name": "flags",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 8,
        "isExtension": false,
        "enumName": "VIDEO_STREAM_STATUS_FLAGS"
      },
      {
        "name": "resolution_h",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 10,
        "isExtension": false,
        "units": "pix"
      },
      {
        "name": "resolution_v",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 12,
        "isExtension": false,
        "units": "pix"
      },
      {
        "name": "rotation",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 14,
        "isExtension": false,
        "units": "deg"
      },
      {
        "name": "hfov",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 16,
        "isExtension": false,
        "units": "deg"
      },
      {
        "name": "stream_id",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 18,
        "isExtension": false
      },
      {
        "name": "count",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 19,
        "isExtension": false
      },
      {
        "name": "type",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 20,
        "isExtension": false,
        "enumName": "VIDEO_STREAM_TYPE"
      },
      {
        "name": "name",
        "type": "char[32]",
        "baseType": "char",
        "arrayLength": 32,
        "elementSize": 1,
        "byteLength": 32,
        "offset": 21,
        "isExtension": false
      },
      {
        "name": "uri",
        "type": "char[160]",
        "baseType": "char",
        "arrayLength": 160,
        "elementSize": 1,
        "byteLength": 160,
        "offset": 53,
        "isExtension": false
      },
      {
        "name": "encoding",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 213,
        "isExtension": true,
        "enumName": "VIDEO_STREAM_ENCODING"
      },
      {
        "name": "camera_device_id",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 214,
        "isExtension": true
      },
      {
        "name": "vfov",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 215,
        "isExtension": true,
        "units": "cdeg",
        "invalid": "0"
      }
    ]
  },
  {
    "id": 270,
    "name": "VIDEO_STREAM_STATUS",
    "dialect": "common",
    "crcExtra": 59,
    "baseLength": 19,
    "fullLength": 22,
    "fields": [
      {
        "name": "framerate",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "Hz"
      },
      {
        "name": "bitrate",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "bits/s"
      },
      {
        "name": "flags",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 8,
        "isExtension": false,
        "enumName": "VIDEO_STREAM_STATUS_FLAGS"
      },
      {
        "name": "resolution_h",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 10,
        "isExtension": false,
        "units": "pix"
      },
      {
        "name": "resolution_v",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 12,
        "isExtension": false,
        "units": "pix"
      },
      {
        "name": "rotation",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 14,
        "isExtension": false,
        "units": "deg"
      },
      {
        "name": "hfov",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 16,
        "isExtension": false,
        "units": "deg"
      },
      {
        "name": "stream_id",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 18,
        "isExtension": false
      },
      {
        "name": "camera_device_id",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 19,
        "isExtension": true
      },
      {
        "name": "vfov",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 20,
        "isExtension": true,
        "units": "cdeg",
        "invalid": "0"
      }
    ]
  },
  {
    "id": 271,
    "name": "CAMERA_FOV_STATUS",
    "dialect": "common",
    "crcExtra": 22,
    "baseLength": 52,
    "fullLength": 54,
    "fields": [
      {
        "name": "time_boot_ms",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "lat_camera",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "degE7",
        "invalid": "INT32_MAX"
      },
      {
        "name": "lon_camera",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "degE7",
        "invalid": "INT32_MAX"
      },
      {
        "name": "alt_camera",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "mm",
        "invalid": "INT32_MAX"
      },
      {
        "name": "lat_image",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "degE7",
        "invalid": "INT32_MAX"
      },
      {
        "name": "lon_image",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "units": "degE7",
        "invalid": "INT32_MAX"
      },
      {
        "name": "alt_image",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false,
        "units": "mm",
        "invalid": "INT32_MAX"
      },
      {
        "name": "q",
        "type": "float[4]",
        "baseType": "float",
        "arrayLength": 4,
        "elementSize": 4,
        "byteLength": 16,
        "offset": 28,
        "isExtension": false
      },
      {
        "name": "hfov",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 44,
        "isExtension": false,
        "units": "deg",
        "invalid": "NaN"
      },
      {
        "name": "vfov",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 48,
        "isExtension": false,
        "units": "deg",
        "invalid": "NaN"
      },
      {
        "name": "camera_device_id",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 52,
        "isExtension": true
      },
      {
        "name": "stream_id",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 53,
        "isExtension": true,
        "invalid": "0"
      }
    ]
  },
  {
    "id": 275,
    "name": "CAMERA_TRACKING_IMAGE_STATUS",
    "dialect": "common",
    "crcExtra": 126,
    "baseLength": 31,
    "fullLength": 32,
    "fields": [
      {
        "name": "point_x",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "invalid": "NaN"
      },
      {
        "name": "point_y",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "invalid": "NaN"
      },
      {
        "name": "radius",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "invalid": "NaN"
      },
      {
        "name": "rec_top_x",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "invalid": "NaN"
      },
      {
        "name": "rec_top_y",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "invalid": "NaN"
      },
      {
        "name": "rec_bottom_x",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "invalid": "NaN"
      },
      {
        "name": "rec_bottom_y",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false,
        "invalid": "NaN"
      },
      {
        "name": "tracking_status",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 28,
        "isExtension": false,
        "enumName": "CAMERA_TRACKING_STATUS_FLAGS"
      },
      {
        "name": "tracking_mode",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 29,
        "isExtension": false,
        "enumName": "CAMERA_TRACKING_MODE"
      },
      {
        "name": "target_data",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 30,
        "isExtension": false,
        "enumName": "CAMERA_TRACKING_TARGET_DATA"
      },
      {
        "name": "camera_device_id",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 31,
        "isExtension": true
      }
    ]
  },
  {
    "id": 276,
    "name": "CAMERA_TRACKING_GEO_STATUS",
    "dialect": "common",
    "crcExtra": 18,
    "baseLength": 49,
    "fullLength": 50,
    "fields": [
      {
        "name": "lat",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "lon",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "alt",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "h_acc",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "m",
        "invalid": "NaN"
      },
      {
        "name": "v_acc",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "m",
        "invalid": "NaN"
      },
      {
        "name": "vel_n",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "units": "m/s",
        "invalid": "NaN"
      },
      {
        "name": "vel_e",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false,
        "units": "m/s",
        "invalid": "NaN"
      },
      {
        "name": "vel_d",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 28,
        "isExtension": false,
        "units": "m/s",
        "invalid": "NaN"
      },
      {
        "name": "vel_acc",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 32,
        "isExtension": false,
        "units": "m/s",
        "invalid": "NaN"
      },
      {
        "name": "dist",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 36,
        "isExtension": false,
        "units": "m",
        "invalid": "NaN"
      },
      {
        "name": "hdg",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 40,
        "isExtension": false,
        "units": "rad",
        "invalid": "NaN"
      },
      {
        "name": "hdg_acc",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 44,
        "isExtension": false,
        "units": "rad",
        "invalid": "NaN"
      },
      {
        "name": "tracking_status",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 48,
        "isExtension": false,
        "enumName": "CAMERA_TRACKING_STATUS_FLAGS"
      },
      {
        "name": "camera_device_id",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 49,
        "isExtension": true
      }
    ]
  },
  {
    "id": 277,
    "name": "CAMERA_THERMAL_RANGE",
    "dialect": "common",
    "crcExtra": 62,
    "baseLength": 30,
    "fullLength": 30,
    "fields": [
      {
        "name": "time_boot_ms",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "max",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "degC"
      },
      {
        "name": "max_point_x",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "invalid": "NaN"
      },
      {
        "name": "max_point_y",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "invalid": "NaN"
      },
      {
        "name": "min",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "degC"
      },
      {
        "name": "min_point_x",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "invalid": "NaN"
      },
      {
        "name": "min_point_y",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false,
        "invalid": "NaN"
      },
      {
        "name": "stream_id",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 28,
        "isExtension": false
      },
      {
        "name": "camera_device_id",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 29,
        "isExtension": false
      }
    ]
  },
  {
    "id": 280,
    "name": "GIMBAL_MANAGER_INFORMATION",
    "dialect": "common",
    "crcExtra": 70,
    "baseLength": 33,
    "fullLength": 33,
    "fields": [
      {
        "name": "time_boot_ms",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "cap_flags",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "enumName": "GIMBAL_MANAGER_CAP_FLAGS"
      },
      {
        "name": "roll_min",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "rad"
      },
      {
        "name": "roll_max",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "rad"
      },
      {
        "name": "pitch_min",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "rad"
      },
      {
        "name": "pitch_max",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "units": "rad"
      },
      {
        "name": "yaw_min",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false,
        "units": "rad"
      },
      {
        "name": "yaw_max",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 28,
        "isExtension": false,
        "units": "rad"
      },
      {
        "name": "gimbal_device_id",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 32,
        "isExtension": false
      }
    ]
  },
  {
    "id": 281,
    "name": "GIMBAL_MANAGER_STATUS",
    "dialect": "common",
    "crcExtra": 48,
    "baseLength": 13,
    "fullLength": 13,
    "fields": [
      {
        "name": "time_boot_ms",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "flags",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "enumName": "GIMBAL_MANAGER_FLAGS"
      },
      {
        "name": "gimbal_device_id",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 8,
        "isExtension": false
      },
      {
        "name": "primary_control_sysid",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 9,
        "isExtension": false
      },
      {
        "name": "primary_control_compid",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 10,
        "isExtension": false
      },
      {
        "name": "secondary_control_sysid",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 11,
        "isExtension": false
      },
      {
        "name": "secondary_control_compid",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 12,
        "isExtension": false
      }
    ]
  },
  {
    "id": 282,
    "name": "GIMBAL_MANAGER_SET_ATTITUDE",
    "dialect": "common",
    "crcExtra": 123,
    "baseLength": 35,
    "fullLength": 35,
    "fields": [
      {
        "name": "flags",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "enumName": "GIMBAL_MANAGER_FLAGS"
      },
      {
        "name": "q",
        "type": "float[4]",
        "baseType": "float",
        "arrayLength": 4,
        "elementSize": 4,
        "byteLength": 16,
        "offset": 4,
        "isExtension": false
      },
      {
        "name": "angular_velocity_x",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "units": "rad/s",
        "invalid": "NaN"
      },
      {
        "name": "angular_velocity_y",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false,
        "units": "rad/s",
        "invalid": "NaN"
      },
      {
        "name": "angular_velocity_z",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 28,
        "isExtension": false,
        "units": "rad/s",
        "invalid": "NaN"
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 32,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 33,
        "isExtension": false
      },
      {
        "name": "gimbal_device_id",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 34,
        "isExtension": false
      }
    ]
  },
  {
    "id": 283,
    "name": "GIMBAL_DEVICE_INFORMATION",
    "dialect": "common",
    "crcExtra": 74,
    "baseLength": 144,
    "fullLength": 149,
    "fields": [
      {
        "name": "uid",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "invalid": "0"
      },
      {
        "name": "time_boot_ms",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "firmware_version",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false
      },
      {
        "name": "hardware_version",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false
      },
      {
        "name": "roll_min",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "units": "rad",
        "invalid": "NaN"
      },
      {
        "name": "roll_max",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false,
        "units": "rad",
        "invalid": "NaN"
      },
      {
        "name": "pitch_min",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 28,
        "isExtension": false,
        "units": "rad",
        "invalid": "NaN"
      },
      {
        "name": "pitch_max",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 32,
        "isExtension": false,
        "units": "rad",
        "invalid": "NaN"
      },
      {
        "name": "yaw_min",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 36,
        "isExtension": false,
        "units": "rad",
        "invalid": "NaN"
      },
      {
        "name": "yaw_max",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 40,
        "isExtension": false,
        "units": "rad",
        "invalid": "NaN"
      },
      {
        "name": "cap_flags",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 44,
        "isExtension": false,
        "enumName": "GIMBAL_DEVICE_CAP_FLAGS"
      },
      {
        "name": "custom_cap_flags",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 46,
        "isExtension": false
      },
      {
        "name": "vendor_name",
        "type": "char[32]",
        "baseType": "char",
        "arrayLength": 32,
        "elementSize": 1,
        "byteLength": 32,
        "offset": 48,
        "isExtension": false
      },
      {
        "name": "model_name",
        "type": "char[32]",
        "baseType": "char",
        "arrayLength": 32,
        "elementSize": 1,
        "byteLength": 32,
        "offset": 80,
        "isExtension": false
      },
      {
        "name": "custom_name",
        "type": "char[32]",
        "baseType": "char",
        "arrayLength": 32,
        "elementSize": 1,
        "byteLength": 32,
        "offset": 112,
        "isExtension": false
      },
      {
        "name": "gimbal_device_id",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 144,
        "isExtension": true,
        "invalid": "0"
      },
      {
        "name": "cap_flags2",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 145,
        "isExtension": true,
        "enumName": "GIMBAL_DEVICE_CAP_FLAGS",
        "invalid": "0"
      }
    ]
  },
  {
    "id": 284,
    "name": "GIMBAL_DEVICE_SET_ATTITUDE",
    "dialect": "common",
    "crcExtra": 99,
    "baseLength": 32,
    "fullLength": 32,
    "fields": [
      {
        "name": "q",
        "type": "float[4]",
        "baseType": "float",
        "arrayLength": 4,
        "elementSize": 4,
        "byteLength": 16,
        "offset": 0,
        "isExtension": false,
        "invalid": "[NaN]"
      },
      {
        "name": "angular_velocity_x",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "rad/s",
        "invalid": "NaN"
      },
      {
        "name": "angular_velocity_y",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "units": "rad/s",
        "invalid": "NaN"
      },
      {
        "name": "angular_velocity_z",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false,
        "units": "rad/s",
        "invalid": "NaN"
      },
      {
        "name": "flags",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 28,
        "isExtension": false,
        "enumName": "GIMBAL_DEVICE_FLAGS"
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 30,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 31,
        "isExtension": false
      }
    ]
  },
  {
    "id": 285,
    "name": "GIMBAL_DEVICE_ATTITUDE_STATUS",
    "dialect": "common",
    "crcExtra": 137,
    "baseLength": 40,
    "fullLength": 49,
    "fields": [
      {
        "name": "time_boot_ms",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "q",
        "type": "float[4]",
        "baseType": "float",
        "arrayLength": 4,
        "elementSize": 4,
        "byteLength": 16,
        "offset": 4,
        "isExtension": false
      },
      {
        "name": "angular_velocity_x",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "units": "rad/s",
        "invalid": "NaN"
      },
      {
        "name": "angular_velocity_y",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false,
        "units": "rad/s",
        "invalid": "NaN"
      },
      {
        "name": "angular_velocity_z",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 28,
        "isExtension": false,
        "units": "rad/s",
        "invalid": "NaN"
      },
      {
        "name": "failure_flags",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 32,
        "isExtension": false,
        "enumName": "GIMBAL_DEVICE_ERROR_FLAGS"
      },
      {
        "name": "flags",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 36,
        "isExtension": false,
        "enumName": "GIMBAL_DEVICE_FLAGS"
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 38,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 39,
        "isExtension": false
      },
      {
        "name": "delta_yaw",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 40,
        "isExtension": true,
        "units": "rad",
        "invalid": "NAN"
      },
      {
        "name": "delta_yaw_velocity",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 44,
        "isExtension": true,
        "units": "rad/s",
        "invalid": "NAN"
      },
      {
        "name": "gimbal_device_id",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 48,
        "isExtension": true,
        "invalid": "0"
      }
    ]
  },
  {
    "id": 286,
    "name": "AUTOPILOT_STATE_FOR_GIMBAL_DEVICE",
    "dialect": "common",
    "crcExtra": 210,
    "baseLength": 53,
    "fullLength": 57,
    "fields": [
      {
        "name": "time_boot_us",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "q",
        "type": "float[4]",
        "baseType": "float",
        "arrayLength": 4,
        "elementSize": 4,
        "byteLength": 16,
        "offset": 8,
        "isExtension": false
      },
      {
        "name": "q_estimated_delay_us",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false,
        "units": "us",
        "invalid": "0"
      },
      {
        "name": "vx",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 28,
        "isExtension": false,
        "units": "m/s",
        "invalid": "NaN"
      },
      {
        "name": "vy",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 32,
        "isExtension": false,
        "units": "m/s",
        "invalid": "NaN"
      },
      {
        "name": "vz",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 36,
        "isExtension": false,
        "units": "m/s",
        "invalid": "NaN"
      },
      {
        "name": "v_estimated_delay_us",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 40,
        "isExtension": false,
        "units": "us",
        "invalid": "0"
      },
      {
        "name": "feed_forward_angular_velocity_z",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 44,
        "isExtension": false,
        "units": "rad/s",
        "invalid": "NaN"
      },
      {
        "name": "estimator_status",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 48,
        "isExtension": false,
        "enumName": "ESTIMATOR_STATUS_FLAGS"
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 50,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 51,
        "isExtension": false
      },
      {
        "name": "landed_state",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 52,
        "isExtension": false,
        "enumName": "MAV_LANDED_STATE",
        "invalid": "MAV_LANDED_STATE_UNDEFINED"
      },
      {
        "name": "angular_velocity_z",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 53,
        "isExtension": true,
        "units": "rad/s",
        "invalid": "0"
      }
    ]
  },
  {
    "id": 287,
    "name": "GIMBAL_MANAGER_SET_PITCHYAW",
    "dialect": "common",
    "crcExtra": 1,
    "baseLength": 23,
    "fullLength": 23,
    "fields": [
      {
        "name": "flags",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "enumName": "GIMBAL_MANAGER_FLAGS"
      },
      {
        "name": "pitch",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "rad",
        "invalid": "NaN"
      },
      {
        "name": "yaw",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "rad",
        "invalid": "NaN"
      },
      {
        "name": "pitch_rate",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "rad/s",
        "invalid": "NaN"
      },
      {
        "name": "yaw_rate",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "rad/s",
        "invalid": "NaN"
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 20,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 21,
        "isExtension": false
      },
      {
        "name": "gimbal_device_id",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 22,
        "isExtension": false
      }
    ]
  },
  {
    "id": 288,
    "name": "GIMBAL_MANAGER_SET_MANUAL_CONTROL",
    "dialect": "common",
    "crcExtra": 20,
    "baseLength": 23,
    "fullLength": 23,
    "fields": [
      {
        "name": "flags",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "enumName": "GIMBAL_MANAGER_FLAGS"
      },
      {
        "name": "pitch",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "invalid": "NaN"
      },
      {
        "name": "yaw",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "invalid": "NaN"
      },
      {
        "name": "pitch_rate",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "invalid": "NaN"
      },
      {
        "name": "yaw_rate",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "invalid": "NaN"
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 20,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 21,
        "isExtension": false
      },
      {
        "name": "gimbal_device_id",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 22,
        "isExtension": false
      }
    ]
  },
  {
    "id": 290,
    "name": "ESC_INFO",
    "dialect": "common",
    "crcExtra": 251,
    "baseLength": 46,
    "fullLength": 46,
    "fields": [
      {
        "name": "time_usec",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "error_count",
        "type": "uint32_t[4]",
        "baseType": "uint32_t",
        "arrayLength": 4,
        "elementSize": 4,
        "byteLength": 16,
        "offset": 8,
        "isExtension": false
      },
      {
        "name": "counter",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 24,
        "isExtension": false
      },
      {
        "name": "failure_flags",
        "type": "uint16_t[4]",
        "baseType": "uint16_t",
        "arrayLength": 4,
        "elementSize": 2,
        "byteLength": 8,
        "offset": 26,
        "isExtension": false,
        "enumName": "ESC_FAILURE_FLAGS"
      },
      {
        "name": "temperature",
        "type": "int16_t[4]",
        "baseType": "int16_t",
        "arrayLength": 4,
        "elementSize": 2,
        "byteLength": 8,
        "offset": 34,
        "isExtension": false,
        "units": "cdegC",
        "invalid": "[INT16_MAX]"
      },
      {
        "name": "index",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 42,
        "isExtension": false
      },
      {
        "name": "count",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 43,
        "isExtension": false
      },
      {
        "name": "connection_type",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 44,
        "isExtension": false,
        "enumName": "ESC_CONNECTION_TYPE"
      },
      {
        "name": "info",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 45,
        "isExtension": false
      }
    ]
  },
  {
    "id": 291,
    "name": "ESC_STATUS",
    "dialect": "common",
    "crcExtra": 10,
    "baseLength": 57,
    "fullLength": 57,
    "fields": [
      {
        "name": "time_usec",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "rpm",
        "type": "int32_t[4]",
        "baseType": "int32_t",
        "arrayLength": 4,
        "elementSize": 4,
        "byteLength": 16,
        "offset": 8,
        "isExtension": false,
        "units": "rpm"
      },
      {
        "name": "voltage",
        "type": "float[4]",
        "baseType": "float",
        "arrayLength": 4,
        "elementSize": 4,
        "byteLength": 16,
        "offset": 24,
        "isExtension": false,
        "units": "V"
      },
      {
        "name": "current",
        "type": "float[4]",
        "baseType": "float",
        "arrayLength": 4,
        "elementSize": 4,
        "byteLength": 16,
        "offset": 40,
        "isExtension": false,
        "units": "A"
      },
      {
        "name": "index",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 56,
        "isExtension": false
      }
    ]
  },
  {
    "id": 295,
    "name": "AIRSPEED",
    "dialect": "common",
    "crcExtra": 234,
    "baseLength": 12,
    "fullLength": 12,
    "fields": [
      {
        "name": "airspeed",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "m/s"
      },
      {
        "name": "raw_press",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "hPa",
        "invalid": "NaN"
      },
      {
        "name": "temperature",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 8,
        "isExtension": false,
        "units": "cdegC",
        "invalid": "INT16_MAX"
      },
      {
        "name": "id",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 10,
        "isExtension": false
      },
      {
        "name": "flags",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 11,
        "isExtension": false,
        "enumName": "AIRSPEED_SENSOR_FLAGS"
      }
    ]
  },
  {
    "id": 296,
    "name": "GLOBAL_POSITION_SENSOR",
    "dialect": "common",
    "crcExtra": 158,
    "baseLength": 41,
    "fullLength": 41,
    "fields": [
      {
        "name": "time_usec",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "processing_time",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "lat",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "degE7",
        "invalid": "INT32_MAX"
      },
      {
        "name": "lon",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "degE7",
        "invalid": "INT32_MAX"
      },
      {
        "name": "alt_ellipsoid",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "units": "m",
        "invalid": "NaN"
      },
      {
        "name": "alt",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false,
        "units": "m",
        "invalid": "NaN"
      },
      {
        "name": "eph",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 28,
        "isExtension": false,
        "units": "m",
        "invalid": "NaN"
      },
      {
        "name": "epv",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 32,
        "isExtension": false,
        "units": "m",
        "invalid": "NaN"
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 36,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 37,
        "isExtension": false
      },
      {
        "name": "id",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 38,
        "isExtension": false
      },
      {
        "name": "source",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 39,
        "isExtension": false,
        "enumName": "GLOBAL_POSITION_SRC"
      },
      {
        "name": "flags",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 40,
        "isExtension": false,
        "enumName": "GLOBAL_POSITION_FLAGS"
      }
    ]
  },
  {
    "id": 299,
    "name": "WIFI_CONFIG_AP",
    "dialect": "common",
    "crcExtra": 19,
    "baseLength": 96,
    "fullLength": 98,
    "fields": [
      {
        "name": "ssid",
        "type": "char[32]",
        "baseType": "char",
        "arrayLength": 32,
        "elementSize": 1,
        "byteLength": 32,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "password",
        "type": "char[64]",
        "baseType": "char",
        "arrayLength": 64,
        "elementSize": 1,
        "byteLength": 64,
        "offset": 32,
        "isExtension": false
      },
      {
        "name": "mode",
        "type": "int8_t",
        "baseType": "int8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 96,
        "isExtension": true,
        "enumName": "WIFI_CONFIG_AP_MODE"
      },
      {
        "name": "response",
        "type": "int8_t",
        "baseType": "int8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 97,
        "isExtension": true,
        "enumName": "WIFI_CONFIG_AP_RESPONSE"
      }
    ]
  },
  {
    "id": 300,
    "name": "PROTOCOL_VERSION",
    "dialect": "common",
    "crcExtra": 217,
    "baseLength": 22,
    "fullLength": 22,
    "fields": [
      {
        "name": "version",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "min_version",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 2,
        "isExtension": false
      },
      {
        "name": "max_version",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 4,
        "isExtension": false
      },
      {
        "name": "spec_version_hash",
        "type": "uint8_t[8]",
        "baseType": "uint8_t",
        "arrayLength": 8,
        "elementSize": 1,
        "byteLength": 8,
        "offset": 6,
        "isExtension": false
      },
      {
        "name": "library_version_hash",
        "type": "uint8_t[8]",
        "baseType": "uint8_t",
        "arrayLength": 8,
        "elementSize": 1,
        "byteLength": 8,
        "offset": 14,
        "isExtension": false
      }
    ]
  },
  {
    "id": 301,
    "name": "AIS_VESSEL",
    "dialect": "common",
    "crcExtra": 243,
    "baseLength": 58,
    "fullLength": 58,
    "fields": [
      {
        "name": "MMSI",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "lat",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "degE7",
        "invalid": "INT32_MAX"
      },
      {
        "name": "lon",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "degE7",
        "invalid": "INT32_MAX"
      },
      {
        "name": "COG",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 12,
        "isExtension": false,
        "units": "cdeg",
        "invalid": "UINT16_MAX"
      },
      {
        "name": "heading",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 14,
        "isExtension": false,
        "units": "cdeg",
        "invalid": "UINT16_MAX"
      },
      {
        "name": "velocity",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 16,
        "isExtension": false,
        "units": "cm/s",
        "invalid": "UINT16_MAX"
      },
      {
        "name": "dimension_bow",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 18,
        "isExtension": false,
        "units": "m",
        "invalid": "UINT16_MAX"
      },
      {
        "name": "dimension_stern",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 20,
        "isExtension": false,
        "units": "m",
        "invalid": "UINT16_MAX"
      },
      {
        "name": "tslc",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 22,
        "isExtension": false,
        "units": "s"
      },
      {
        "name": "flags",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 24,
        "isExtension": false,
        "enumName": "AIS_FLAGS"
      },
      {
        "name": "turn_rate",
        "type": "int8_t",
        "baseType": "int8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 26,
        "isExtension": false,
        "units": "ddeg/s",
        "invalid": "INT8_MAX"
      },
      {
        "name": "navigational_status",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 27,
        "isExtension": false,
        "enumName": "AIS_NAV_STATUS"
      },
      {
        "name": "type",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 28,
        "isExtension": false,
        "enumName": "AIS_TYPE"
      },
      {
        "name": "dimension_port",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 29,
        "isExtension": false,
        "units": "m",
        "invalid": "UINT8_MAX"
      },
      {
        "name": "dimension_starboard",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 30,
        "isExtension": false,
        "units": "m",
        "invalid": "UINT8_MAX"
      },
      {
        "name": "callsign",
        "type": "char[7]",
        "baseType": "char",
        "arrayLength": 7,
        "elementSize": 1,
        "byteLength": 7,
        "offset": 31,
        "isExtension": false
      },
      {
        "name": "name",
        "type": "char[20]",
        "baseType": "char",
        "arrayLength": 20,
        "elementSize": 1,
        "byteLength": 20,
        "offset": 38,
        "isExtension": false
      }
    ]
  },
  {
    "id": 310,
    "name": "UAVCAN_NODE_STATUS",
    "dialect": "common",
    "crcExtra": 28,
    "baseLength": 17,
    "fullLength": 17,
    "fields": [
      {
        "name": "time_usec",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "uptime_sec",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "s"
      },
      {
        "name": "vendor_specific_status_code",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 12,
        "isExtension": false
      },
      {
        "name": "health",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 14,
        "isExtension": false,
        "enumName": "UAVCAN_NODE_HEALTH"
      },
      {
        "name": "mode",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 15,
        "isExtension": false,
        "enumName": "UAVCAN_NODE_MODE"
      },
      {
        "name": "sub_mode",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 16,
        "isExtension": false
      }
    ]
  },
  {
    "id": 311,
    "name": "UAVCAN_NODE_INFO",
    "dialect": "common",
    "crcExtra": 95,
    "baseLength": 116,
    "fullLength": 116,
    "fields": [
      {
        "name": "time_usec",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "uptime_sec",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "s"
      },
      {
        "name": "sw_vcs_commit",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "invalid": "0"
      },
      {
        "name": "name",
        "type": "char[80]",
        "baseType": "char",
        "arrayLength": 80,
        "elementSize": 1,
        "byteLength": 80,
        "offset": 16,
        "isExtension": false
      },
      {
        "name": "hw_version_major",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 96,
        "isExtension": false
      },
      {
        "name": "hw_version_minor",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 97,
        "isExtension": false
      },
      {
        "name": "hw_unique_id",
        "type": "uint8_t[16]",
        "baseType": "uint8_t",
        "arrayLength": 16,
        "elementSize": 1,
        "byteLength": 16,
        "offset": 98,
        "isExtension": false
      },
      {
        "name": "sw_version_major",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 114,
        "isExtension": false
      },
      {
        "name": "sw_version_minor",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 115,
        "isExtension": false
      }
    ]
  },
  {
    "id": 320,
    "name": "PARAM_EXT_REQUEST_READ",
    "dialect": "common",
    "crcExtra": 243,
    "baseLength": 20,
    "fullLength": 20,
    "fields": [
      {
        "name": "param_index",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 0,
        "isExtension": false,
        "invalid": "-1"
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 2,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 3,
        "isExtension": false
      },
      {
        "name": "param_id",
        "type": "char[16]",
        "baseType": "char",
        "arrayLength": 16,
        "elementSize": 1,
        "byteLength": 16,
        "offset": 4,
        "isExtension": false
      }
    ]
  },
  {
    "id": 321,
    "name": "PARAM_EXT_REQUEST_LIST",
    "dialect": "common",
    "crcExtra": 88,
    "baseLength": 2,
    "fullLength": 2,
    "fields": [
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 1,
        "isExtension": false
      }
    ]
  },
  {
    "id": 322,
    "name": "PARAM_EXT_VALUE",
    "dialect": "common",
    "crcExtra": 243,
    "baseLength": 149,
    "fullLength": 149,
    "fields": [
      {
        "name": "param_count",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "param_index",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 2,
        "isExtension": false
      },
      {
        "name": "param_id",
        "type": "char[16]",
        "baseType": "char",
        "arrayLength": 16,
        "elementSize": 1,
        "byteLength": 16,
        "offset": 4,
        "isExtension": false
      },
      {
        "name": "param_value",
        "type": "char[128]",
        "baseType": "char",
        "arrayLength": 128,
        "elementSize": 1,
        "byteLength": 128,
        "offset": 20,
        "isExtension": false
      },
      {
        "name": "param_type",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 148,
        "isExtension": false,
        "enumName": "MAV_PARAM_EXT_TYPE"
      }
    ]
  },
  {
    "id": 323,
    "name": "PARAM_EXT_SET",
    "dialect": "common",
    "crcExtra": 78,
    "baseLength": 147,
    "fullLength": 147,
    "fields": [
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 1,
        "isExtension": false
      },
      {
        "name": "param_id",
        "type": "char[16]",
        "baseType": "char",
        "arrayLength": 16,
        "elementSize": 1,
        "byteLength": 16,
        "offset": 2,
        "isExtension": false
      },
      {
        "name": "param_value",
        "type": "char[128]",
        "baseType": "char",
        "arrayLength": 128,
        "elementSize": 1,
        "byteLength": 128,
        "offset": 18,
        "isExtension": false
      },
      {
        "name": "param_type",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 146,
        "isExtension": false,
        "enumName": "MAV_PARAM_EXT_TYPE"
      }
    ]
  },
  {
    "id": 324,
    "name": "PARAM_EXT_ACK",
    "dialect": "common",
    "crcExtra": 132,
    "baseLength": 146,
    "fullLength": 146,
    "fields": [
      {
        "name": "param_id",
        "type": "char[16]",
        "baseType": "char",
        "arrayLength": 16,
        "elementSize": 1,
        "byteLength": 16,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "param_value",
        "type": "char[128]",
        "baseType": "char",
        "arrayLength": 128,
        "elementSize": 1,
        "byteLength": 128,
        "offset": 16,
        "isExtension": false
      },
      {
        "name": "param_type",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 144,
        "isExtension": false,
        "enumName": "MAV_PARAM_EXT_TYPE"
      },
      {
        "name": "param_result",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 145,
        "isExtension": false,
        "enumName": "PARAM_ACK"
      }
    ]
  },
  {
    "id": 330,
    "name": "OBSTACLE_DISTANCE",
    "dialect": "common",
    "crcExtra": 23,
    "baseLength": 158,
    "fullLength": 167,
    "fields": [
      {
        "name": "time_usec",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "distances",
        "type": "uint16_t[72]",
        "baseType": "uint16_t",
        "arrayLength": 72,
        "elementSize": 2,
        "byteLength": 144,
        "offset": 8,
        "isExtension": false,
        "units": "cm",
        "invalid": "[UINT16_MAX]"
      },
      {
        "name": "min_distance",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 152,
        "isExtension": false,
        "units": "cm"
      },
      {
        "name": "max_distance",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 154,
        "isExtension": false,
        "units": "cm"
      },
      {
        "name": "sensor_type",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 156,
        "isExtension": false,
        "enumName": "MAV_DISTANCE_SENSOR"
      },
      {
        "name": "increment",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 157,
        "isExtension": false,
        "units": "deg"
      },
      {
        "name": "increment_f",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 158,
        "isExtension": true,
        "units": "deg"
      },
      {
        "name": "angle_offset",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 162,
        "isExtension": true,
        "units": "deg"
      },
      {
        "name": "frame",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 166,
        "isExtension": true,
        "enumName": "MAV_FRAME"
      }
    ]
  },
  {
    "id": 331,
    "name": "ODOMETRY",
    "dialect": "common",
    "crcExtra": 91,
    "baseLength": 230,
    "fullLength": 233,
    "fields": [
      {
        "name": "time_usec",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "x",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "y",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "z",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "q",
        "type": "float[4]",
        "baseType": "float",
        "arrayLength": 4,
        "elementSize": 4,
        "byteLength": 16,
        "offset": 20,
        "isExtension": false
      },
      {
        "name": "vx",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 36,
        "isExtension": false,
        "units": "m/s"
      },
      {
        "name": "vy",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 40,
        "isExtension": false,
        "units": "m/s"
      },
      {
        "name": "vz",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 44,
        "isExtension": false,
        "units": "m/s"
      },
      {
        "name": "rollspeed",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 48,
        "isExtension": false,
        "units": "rad/s"
      },
      {
        "name": "pitchspeed",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 52,
        "isExtension": false,
        "units": "rad/s"
      },
      {
        "name": "yawspeed",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 56,
        "isExtension": false,
        "units": "rad/s"
      },
      {
        "name": "pose_covariance",
        "type": "float[21]",
        "baseType": "float",
        "arrayLength": 21,
        "elementSize": 4,
        "byteLength": 84,
        "offset": 60,
        "isExtension": false,
        "invalid": "[NaN:]"
      },
      {
        "name": "velocity_covariance",
        "type": "float[21]",
        "baseType": "float",
        "arrayLength": 21,
        "elementSize": 4,
        "byteLength": 84,
        "offset": 144,
        "isExtension": false,
        "invalid": "[NaN:]"
      },
      {
        "name": "frame_id",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 228,
        "isExtension": false,
        "enumName": "MAV_FRAME"
      },
      {
        "name": "child_frame_id",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 229,
        "isExtension": false,
        "enumName": "MAV_FRAME"
      },
      {
        "name": "reset_counter",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 230,
        "isExtension": true
      },
      {
        "name": "estimator_type",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 231,
        "isExtension": true,
        "enumName": "MAV_ESTIMATOR_TYPE"
      },
      {
        "name": "quality",
        "type": "int8_t",
        "baseType": "int8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 232,
        "isExtension": true,
        "units": "%",
        "invalid": "0"
      }
    ]
  },
  {
    "id": 332,
    "name": "TRAJECTORY_REPRESENTATION_WAYPOINTS",
    "dialect": "common",
    "crcExtra": 236,
    "baseLength": 239,
    "fullLength": 239,
    "fields": [
      {
        "name": "time_usec",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "pos_x",
        "type": "float[5]",
        "baseType": "float",
        "arrayLength": 5,
        "elementSize": 4,
        "byteLength": 20,
        "offset": 8,
        "isExtension": false,
        "units": "m",
        "invalid": "[NaN]"
      },
      {
        "name": "pos_y",
        "type": "float[5]",
        "baseType": "float",
        "arrayLength": 5,
        "elementSize": 4,
        "byteLength": 20,
        "offset": 28,
        "isExtension": false,
        "units": "m",
        "invalid": "[NaN]"
      },
      {
        "name": "pos_z",
        "type": "float[5]",
        "baseType": "float",
        "arrayLength": 5,
        "elementSize": 4,
        "byteLength": 20,
        "offset": 48,
        "isExtension": false,
        "units": "m",
        "invalid": "[NaN]"
      },
      {
        "name": "vel_x",
        "type": "float[5]",
        "baseType": "float",
        "arrayLength": 5,
        "elementSize": 4,
        "byteLength": 20,
        "offset": 68,
        "isExtension": false,
        "units": "m/s",
        "invalid": "[NaN]"
      },
      {
        "name": "vel_y",
        "type": "float[5]",
        "baseType": "float",
        "arrayLength": 5,
        "elementSize": 4,
        "byteLength": 20,
        "offset": 88,
        "isExtension": false,
        "units": "m/s",
        "invalid": "[NaN]"
      },
      {
        "name": "vel_z",
        "type": "float[5]",
        "baseType": "float",
        "arrayLength": 5,
        "elementSize": 4,
        "byteLength": 20,
        "offset": 108,
        "isExtension": false,
        "units": "m/s",
        "invalid": "[NaN]"
      },
      {
        "name": "acc_x",
        "type": "float[5]",
        "baseType": "float",
        "arrayLength": 5,
        "elementSize": 4,
        "byteLength": 20,
        "offset": 128,
        "isExtension": false,
        "units": "m/s/s",
        "invalid": "[NaN]"
      },
      {
        "name": "acc_y",
        "type": "float[5]",
        "baseType": "float",
        "arrayLength": 5,
        "elementSize": 4,
        "byteLength": 20,
        "offset": 148,
        "isExtension": false,
        "units": "m/s/s",
        "invalid": "[NaN]"
      },
      {
        "name": "acc_z",
        "type": "float[5]",
        "baseType": "float",
        "arrayLength": 5,
        "elementSize": 4,
        "byteLength": 20,
        "offset": 168,
        "isExtension": false,
        "units": "m/s/s",
        "invalid": "[NaN]"
      },
      {
        "name": "pos_yaw",
        "type": "float[5]",
        "baseType": "float",
        "arrayLength": 5,
        "elementSize": 4,
        "byteLength": 20,
        "offset": 188,
        "isExtension": false,
        "units": "rad",
        "invalid": "[NaN]"
      },
      {
        "name": "vel_yaw",
        "type": "float[5]",
        "baseType": "float",
        "arrayLength": 5,
        "elementSize": 4,
        "byteLength": 20,
        "offset": 208,
        "isExtension": false,
        "units": "rad/s",
        "invalid": "[NaN]"
      },
      {
        "name": "command",
        "type": "uint16_t[5]",
        "baseType": "uint16_t",
        "arrayLength": 5,
        "elementSize": 2,
        "byteLength": 10,
        "offset": 228,
        "isExtension": false,
        "enumName": "MAV_CMD",
        "invalid": "[UINT16_MAX]"
      },
      {
        "name": "valid_points",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 238,
        "isExtension": false
      }
    ]
  },
  {
    "id": 333,
    "name": "TRAJECTORY_REPRESENTATION_BEZIER",
    "dialect": "common",
    "crcExtra": 231,
    "baseLength": 109,
    "fullLength": 109,
    "fields": [
      {
        "name": "time_usec",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "pos_x",
        "type": "float[5]",
        "baseType": "float",
        "arrayLength": 5,
        "elementSize": 4,
        "byteLength": 20,
        "offset": 8,
        "isExtension": false,
        "units": "m",
        "invalid": "[NaN]"
      },
      {
        "name": "pos_y",
        "type": "float[5]",
        "baseType": "float",
        "arrayLength": 5,
        "elementSize": 4,
        "byteLength": 20,
        "offset": 28,
        "isExtension": false,
        "units": "m",
        "invalid": "[NaN]"
      },
      {
        "name": "pos_z",
        "type": "float[5]",
        "baseType": "float",
        "arrayLength": 5,
        "elementSize": 4,
        "byteLength": 20,
        "offset": 48,
        "isExtension": false,
        "units": "m",
        "invalid": "[NaN]"
      },
      {
        "name": "delta",
        "type": "float[5]",
        "baseType": "float",
        "arrayLength": 5,
        "elementSize": 4,
        "byteLength": 20,
        "offset": 68,
        "isExtension": false,
        "units": "s",
        "invalid": "[NaN]"
      },
      {
        "name": "pos_yaw",
        "type": "float[5]",
        "baseType": "float",
        "arrayLength": 5,
        "elementSize": 4,
        "byteLength": 20,
        "offset": 88,
        "isExtension": false,
        "units": "rad",
        "invalid": "[NaN]"
      },
      {
        "name": "valid_points",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 108,
        "isExtension": false
      }
    ]
  },
  {
    "id": 334,
    "name": "CELLULAR_STATUS",
    "dialect": "common",
    "crcExtra": 72,
    "baseLength": 10,
    "fullLength": 53,
    "fields": [
      {
        "name": "mcc",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 0,
        "isExtension": false,
        "invalid": "UINT16_MAX"
      },
      {
        "name": "mnc",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 2,
        "isExtension": false,
        "invalid": "UINT16_MAX"
      },
      {
        "name": "lac",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 4,
        "isExtension": false,
        "invalid": "0"
      },
      {
        "name": "status",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 6,
        "isExtension": false,
        "enumName": "CELLULAR_STATUS_FLAG"
      },
      {
        "name": "failure_reason",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 7,
        "isExtension": false,
        "enumName": "CELLULAR_NETWORK_FAILED_REASON"
      },
      {
        "name": "type",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 8,
        "isExtension": false,
        "enumName": "CELLULAR_NETWORK_RADIO_TYPE"
      },
      {
        "name": "quality",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 9,
        "isExtension": false,
        "invalid": "UINT8_MAX"
      },
      {
        "name": "id",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 10,
        "isExtension": true
      },
      {
        "name": "link_tx_rate",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 11,
        "isExtension": true,
        "units": "KiB/s",
        "invalid": "0"
      },
      {
        "name": "link_rx_rate",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 15,
        "isExtension": true,
        "units": "KiB/s",
        "invalid": "0"
      },
      {
        "name": "cell_tower_id",
        "type": "char[9]",
        "baseType": "char",
        "arrayLength": 9,
        "elementSize": 1,
        "byteLength": 9,
        "offset": 19,
        "isExtension": true,
        "invalid": "0"
      },
      {
        "name": "band_number",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 28,
        "isExtension": true,
        "invalid": "0"
      },
      {
        "name": "band_frequency",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 29,
        "isExtension": true,
        "units": "MHz",
        "invalid": "0"
      },
      {
        "name": "channel_number",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 33,
        "isExtension": true,
        "invalid": "0"
      },
      {
        "name": "rx_level",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 37,
        "isExtension": true,
        "units": "dBm",
        "invalid": "0"
      },
      {
        "name": "tx_level",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 41,
        "isExtension": true,
        "units": "dBm",
        "invalid": "0"
      },
      {
        "name": "rx_quality",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 45,
        "isExtension": true,
        "units": "dBm",
        "invalid": "0"
      },
      {
        "name": "sinr",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 49,
        "isExtension": true,
        "units": "dB",
        "invalid": "0"
      }
    ]
  },
  {
    "id": 335,
    "name": "ISBD_LINK_STATUS",
    "dialect": "common",
    "crcExtra": 225,
    "baseLength": 24,
    "fullLength": 24,
    "fields": [
      {
        "name": "timestamp",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "last_heartbeat",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 8,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "failed_sessions",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 16,
        "isExtension": false
      },
      {
        "name": "successful_sessions",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 18,
        "isExtension": false
      },
      {
        "name": "signal_quality",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 20,
        "isExtension": false
      },
      {
        "name": "ring_pending",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 21,
        "isExtension": false
      },
      {
        "name": "tx_session_pending",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 22,
        "isExtension": false
      },
      {
        "name": "rx_session_pending",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 23,
        "isExtension": false
      }
    ]
  },
  {
    "id": 336,
    "name": "CELLULAR_CONFIG",
    "dialect": "common",
    "crcExtra": 245,
    "baseLength": 84,
    "fullLength": 84,
    "fields": [
      {
        "name": "enable_lte",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "enable_pin",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 1,
        "isExtension": false
      },
      {
        "name": "pin",
        "type": "char[16]",
        "baseType": "char",
        "arrayLength": 16,
        "elementSize": 1,
        "byteLength": 16,
        "offset": 2,
        "isExtension": false
      },
      {
        "name": "new_pin",
        "type": "char[16]",
        "baseType": "char",
        "arrayLength": 16,
        "elementSize": 1,
        "byteLength": 16,
        "offset": 18,
        "isExtension": false
      },
      {
        "name": "apn",
        "type": "char[32]",
        "baseType": "char",
        "arrayLength": 32,
        "elementSize": 1,
        "byteLength": 32,
        "offset": 34,
        "isExtension": false
      },
      {
        "name": "puk",
        "type": "char[16]",
        "baseType": "char",
        "arrayLength": 16,
        "elementSize": 1,
        "byteLength": 16,
        "offset": 66,
        "isExtension": false
      },
      {
        "name": "roaming",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 82,
        "isExtension": false
      },
      {
        "name": "response",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 83,
        "isExtension": false,
        "enumName": "CELLULAR_CONFIG_RESPONSE"
      }
    ]
  },
  {
    "id": 339,
    "name": "RAW_RPM",
    "dialect": "common",
    "crcExtra": 199,
    "baseLength": 5,
    "fullLength": 5,
    "fields": [
      {
        "name": "frequency",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "rpm"
      },
      {
        "name": "index",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 4,
        "isExtension": false
      }
    ]
  },
  {
    "id": 340,
    "name": "UTM_GLOBAL_POSITION",
    "dialect": "common",
    "crcExtra": 99,
    "baseLength": 70,
    "fullLength": 70,
    "fields": [
      {
        "name": "time",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "lat",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "lon",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "alt",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "mm"
      },
      {
        "name": "relative_alt",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "units": "mm"
      },
      {
        "name": "next_lat",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "next_lon",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 28,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "next_alt",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 32,
        "isExtension": false,
        "units": "mm"
      },
      {
        "name": "vx",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 36,
        "isExtension": false,
        "units": "cm/s"
      },
      {
        "name": "vy",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 38,
        "isExtension": false,
        "units": "cm/s"
      },
      {
        "name": "vz",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 40,
        "isExtension": false,
        "units": "cm/s"
      },
      {
        "name": "h_acc",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 42,
        "isExtension": false,
        "units": "mm"
      },
      {
        "name": "v_acc",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 44,
        "isExtension": false,
        "units": "mm"
      },
      {
        "name": "vel_acc",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 46,
        "isExtension": false,
        "units": "cm/s"
      },
      {
        "name": "update_rate",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 48,
        "isExtension": false,
        "units": "cs",
        "invalid": "0"
      },
      {
        "name": "uas_id",
        "type": "uint8_t[18]",
        "baseType": "uint8_t",
        "arrayLength": 18,
        "elementSize": 1,
        "byteLength": 18,
        "offset": 50,
        "isExtension": false
      },
      {
        "name": "flight_state",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 68,
        "isExtension": false,
        "enumName": "UTM_FLIGHT_STATE"
      },
      {
        "name": "flags",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 69,
        "isExtension": false,
        "enumName": "UTM_DATA_AVAIL_FLAGS"
      }
    ]
  },
  {
    "id": 345,
    "name": "PARAM_ERROR",
    "dialect": "common",
    "crcExtra": 209,
    "baseLength": 21,
    "fullLength": 21,
    "fields": [
      {
        "name": "param_index",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 2,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 3,
        "isExtension": false
      },
      {
        "name": "param_id",
        "type": "char[16]",
        "baseType": "char",
        "arrayLength": 16,
        "elementSize": 1,
        "byteLength": 16,
        "offset": 4,
        "isExtension": false
      },
      {
        "name": "error",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 20,
        "isExtension": false,
        "enumName": "MAV_PARAM_ERROR"
      }
    ]
  },
  {
    "id": 350,
    "name": "DEBUG_FLOAT_ARRAY",
    "dialect": "common",
    "crcExtra": 232,
    "baseLength": 20,
    "fullLength": 252,
    "fields": [
      {
        "name": "time_usec",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "array_id",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 8,
        "isExtension": false
      },
      {
        "name": "name",
        "type": "char[10]",
        "baseType": "char",
        "arrayLength": 10,
        "elementSize": 1,
        "byteLength": 10,
        "offset": 10,
        "isExtension": false
      },
      {
        "name": "data",
        "type": "float[58]",
        "baseType": "float",
        "arrayLength": 58,
        "elementSize": 4,
        "byteLength": 232,
        "offset": 20,
        "isExtension": true
      }
    ]
  },
  {
    "id": 360,
    "name": "ORBIT_EXECUTION_STATUS",
    "dialect": "common",
    "crcExtra": 11,
    "baseLength": 25,
    "fullLength": 25,
    "fields": [
      {
        "name": "time_usec",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "radius",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "x",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false
      },
      {
        "name": "y",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false
      },
      {
        "name": "z",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "frame",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 24,
        "isExtension": false,
        "enumName": "MAV_FRAME"
      }
    ]
  },
  {
    "id": 361,
    "name": "FIGURE_EIGHT_EXECUTION_STATUS",
    "dialect": "common",
    "crcExtra": 93,
    "baseLength": 33,
    "fullLength": 33,
    "fields": [
      {
        "name": "time_usec",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "major_radius",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "minor_radius",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "orientation",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "rad"
      },
      {
        "name": "x",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false
      },
      {
        "name": "y",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false
      },
      {
        "name": "z",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 28,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "frame",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 32,
        "isExtension": false,
        "enumName": "MAV_FRAME"
      }
    ]
  },
  {
    "id": 370,
    "name": "SMART_BATTERY_INFO",
    "dialect": "common",
    "crcExtra": 75,
    "baseLength": 87,
    "fullLength": 109,
    "fields": [
      {
        "name": "capacity_full_specification",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "mAh",
        "invalid": "-1"
      },
      {
        "name": "capacity_full",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "mAh",
        "invalid": "-1"
      },
      {
        "name": "cycle_count",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 8,
        "isExtension": false,
        "invalid": "UINT16_MAX"
      },
      {
        "name": "weight",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 10,
        "isExtension": false,
        "units": "g",
        "invalid": "0"
      },
      {
        "name": "discharge_minimum_voltage",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 12,
        "isExtension": false,
        "units": "mV",
        "invalid": "UINT16_MAX"
      },
      {
        "name": "charging_minimum_voltage",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 14,
        "isExtension": false,
        "units": "mV",
        "invalid": "UINT16_MAX"
      },
      {
        "name": "resting_minimum_voltage",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 16,
        "isExtension": false,
        "units": "mV",
        "invalid": "UINT16_MAX"
      },
      {
        "name": "id",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 18,
        "isExtension": false
      },
      {
        "name": "battery_function",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 19,
        "isExtension": false,
        "enumName": "MAV_BATTERY_FUNCTION"
      },
      {
        "name": "type",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 20,
        "isExtension": false,
        "enumName": "MAV_BATTERY_TYPE"
      },
      {
        "name": "serial_number",
        "type": "char[16]",
        "baseType": "char",
        "arrayLength": 16,
        "elementSize": 1,
        "byteLength": 16,
        "offset": 21,
        "isExtension": false,
        "invalid": "[0]"
      },
      {
        "name": "device_name",
        "type": "char[50]",
        "baseType": "char",
        "arrayLength": 50,
        "elementSize": 1,
        "byteLength": 50,
        "offset": 37,
        "isExtension": false,
        "invalid": "[0]"
      },
      {
        "name": "charging_maximum_voltage",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 87,
        "isExtension": true,
        "units": "mV",
        "invalid": "0"
      },
      {
        "name": "cells_in_series",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 89,
        "isExtension": true,
        "invalid": "0"
      },
      {
        "name": "discharge_maximum_current",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 90,
        "isExtension": true,
        "units": "mA",
        "invalid": "0"
      },
      {
        "name": "discharge_maximum_burst_current",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 94,
        "isExtension": true,
        "units": "mA",
        "invalid": "0"
      },
      {
        "name": "manufacture_date",
        "type": "char[11]",
        "baseType": "char",
        "arrayLength": 11,
        "elementSize": 1,
        "byteLength": 11,
        "offset": 98,
        "isExtension": true,
        "invalid": "[0]"
      }
    ]
  },
  {
    "id": 371,
    "name": "FUEL_STATUS",
    "dialect": "common",
    "crcExtra": 10,
    "baseLength": 26,
    "fullLength": 26,
    "fields": [
      {
        "name": "maximum_fuel",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "consumed_fuel",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "invalid": "NaN"
      },
      {
        "name": "remaining_fuel",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "invalid": "NaN"
      },
      {
        "name": "flow_rate",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "invalid": "NaN"
      },
      {
        "name": "temperature",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "K",
        "invalid": "NaN"
      },
      {
        "name": "fuel_type",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "enumName": "MAV_FUEL_TYPE"
      },
      {
        "name": "id",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 24,
        "isExtension": false
      },
      {
        "name": "percent_remaining",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 25,
        "isExtension": false,
        "units": "%",
        "invalid": "UINT8_MAX"
      }
    ]
  },
  {
    "id": 372,
    "name": "BATTERY_INFO",
    "dialect": "common",
    "crcExtra": 26,
    "baseLength": 140,
    "fullLength": 140,
    "fields": [
      {
        "name": "discharge_minimum_voltage",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "V",
        "invalid": "0"
      },
      {
        "name": "charging_minimum_voltage",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "V",
        "invalid": "0"
      },
      {
        "name": "resting_minimum_voltage",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "V",
        "invalid": "0"
      },
      {
        "name": "charging_maximum_voltage",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "V",
        "invalid": "0"
      },
      {
        "name": "charging_maximum_current",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "A",
        "invalid": "0"
      },
      {
        "name": "nominal_voltage",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "units": "V",
        "invalid": "0"
      },
      {
        "name": "discharge_maximum_current",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false,
        "units": "A",
        "invalid": "0"
      },
      {
        "name": "discharge_maximum_burst_current",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 28,
        "isExtension": false,
        "units": "A",
        "invalid": "0"
      },
      {
        "name": "design_capacity",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 32,
        "isExtension": false,
        "units": "Ah",
        "invalid": "0"
      },
      {
        "name": "full_charge_capacity",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 36,
        "isExtension": false,
        "units": "Ah",
        "invalid": "NaN"
      },
      {
        "name": "cycle_count",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 40,
        "isExtension": false,
        "invalid": "UINT16_MAX"
      },
      {
        "name": "weight",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 42,
        "isExtension": false,
        "units": "g",
        "invalid": "0"
      },
      {
        "name": "id",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 44,
        "isExtension": false
      },
      {
        "name": "battery_function",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 45,
        "isExtension": false,
        "enumName": "MAV_BATTERY_FUNCTION"
      },
      {
        "name": "type",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 46,
        "isExtension": false,
        "enumName": "MAV_BATTERY_TYPE"
      },
      {
        "name": "state_of_health",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 47,
        "isExtension": false,
        "units": "%",
        "invalid": "UINT8_MAX"
      },
      {
        "name": "cells_in_series",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 48,
        "isExtension": false,
        "invalid": "0"
      },
      {
        "name": "manufacture_date",
        "type": "char[9]",
        "baseType": "char",
        "arrayLength": 9,
        "elementSize": 1,
        "byteLength": 9,
        "offset": 49,
        "isExtension": false,
        "invalid": "[0]"
      },
      {
        "name": "serial_number",
        "type": "char[32]",
        "baseType": "char",
        "arrayLength": 32,
        "elementSize": 1,
        "byteLength": 32,
        "offset": 58,
        "isExtension": false,
        "invalid": "[0]"
      },
      {
        "name": "name",
        "type": "char[50]",
        "baseType": "char",
        "arrayLength": 50,
        "elementSize": 1,
        "byteLength": 50,
        "offset": 90,
        "isExtension": false,
        "invalid": "[0]"
      }
    ]
  },
  {
    "id": 373,
    "name": "GENERATOR_STATUS",
    "dialect": "common",
    "crcExtra": 117,
    "baseLength": 42,
    "fullLength": 42,
    "fields": [
      {
        "name": "status",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "enumName": "MAV_GENERATOR_STATUS_FLAG"
      },
      {
        "name": "battery_current",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "A",
        "invalid": "NaN"
      },
      {
        "name": "load_current",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "A",
        "invalid": "NaN"
      },
      {
        "name": "power_generated",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "W",
        "invalid": "NaN"
      },
      {
        "name": "bus_voltage",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "units": "V"
      },
      {
        "name": "bat_current_setpoint",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false,
        "units": "A",
        "invalid": "NaN"
      },
      {
        "name": "runtime",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 28,
        "isExtension": false,
        "units": "s",
        "invalid": "UINT32_MAX"
      },
      {
        "name": "time_until_maintenance",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 32,
        "isExtension": false,
        "units": "s",
        "invalid": "INT32_MAX"
      },
      {
        "name": "generator_speed",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 36,
        "isExtension": false,
        "units": "rpm",
        "invalid": "UINT16_MAX"
      },
      {
        "name": "rectifier_temperature",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 38,
        "isExtension": false,
        "units": "degC",
        "invalid": "INT16_MAX"
      },
      {
        "name": "generator_temperature",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 40,
        "isExtension": false,
        "units": "degC",
        "invalid": "INT16_MAX"
      }
    ]
  },
  {
    "id": 375,
    "name": "ACTUATOR_OUTPUT_STATUS",
    "dialect": "common",
    "crcExtra": 251,
    "baseLength": 140,
    "fullLength": 140,
    "fields": [
      {
        "name": "time_usec",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "active",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false
      },
      {
        "name": "actuator",
        "type": "float[32]",
        "baseType": "float",
        "arrayLength": 32,
        "elementSize": 4,
        "byteLength": 128,
        "offset": 12,
        "isExtension": false
      }
    ]
  },
  {
    "id": 376,
    "name": "RELAY_STATUS",
    "dialect": "common",
    "crcExtra": 199,
    "baseLength": 8,
    "fullLength": 8,
    "fields": [
      {
        "name": "time_boot_ms",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "on",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 4,
        "isExtension": false
      },
      {
        "name": "present",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 6,
        "isExtension": false
      }
    ]
  },
  {
    "id": 380,
    "name": "TIME_ESTIMATE_TO_TARGET",
    "dialect": "common",
    "crcExtra": 232,
    "baseLength": 20,
    "fullLength": 20,
    "fields": [
      {
        "name": "safe_return",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "s"
      },
      {
        "name": "land",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "s"
      },
      {
        "name": "mission_next_item",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "s",
        "invalid": "-1"
      },
      {
        "name": "mission_end",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "s",
        "invalid": "-1"
      },
      {
        "name": "commanded_action",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "s",
        "invalid": "-1"
      }
    ]
  },
  {
    "id": 385,
    "name": "TUNNEL",
    "dialect": "common",
    "crcExtra": 147,
    "baseLength": 133,
    "fullLength": 133,
    "fields": [
      {
        "name": "payload_type",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 0,
        "isExtension": false,
        "enumName": "MAV_TUNNEL_PAYLOAD_TYPE"
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 2,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 3,
        "isExtension": false
      },
      {
        "name": "payload_length",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 4,
        "isExtension": false
      },
      {
        "name": "payload",
        "type": "uint8_t[128]",
        "baseType": "uint8_t",
        "arrayLength": 128,
        "elementSize": 1,
        "byteLength": 128,
        "offset": 5,
        "isExtension": false
      }
    ]
  },
  {
    "id": 386,
    "name": "CAN_FRAME",
    "dialect": "common",
    "crcExtra": 132,
    "baseLength": 16,
    "fullLength": 16,
    "fields": [
      {
        "name": "id",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 4,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 5,
        "isExtension": false
      },
      {
        "name": "bus",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 6,
        "isExtension": false
      },
      {
        "name": "len",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 7,
        "isExtension": false
      },
      {
        "name": "data",
        "type": "uint8_t[8]",
        "baseType": "uint8_t",
        "arrayLength": 8,
        "elementSize": 1,
        "byteLength": 8,
        "offset": 8,
        "isExtension": false
      }
    ]
  },
  {
    "id": 387,
    "name": "CANFD_FRAME",
    "dialect": "common",
    "crcExtra": 4,
    "baseLength": 72,
    "fullLength": 72,
    "fields": [
      {
        "name": "id",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 4,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 5,
        "isExtension": false
      },
      {
        "name": "bus",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 6,
        "isExtension": false
      },
      {
        "name": "len",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 7,
        "isExtension": false
      },
      {
        "name": "data",
        "type": "uint8_t[64]",
        "baseType": "uint8_t",
        "arrayLength": 64,
        "elementSize": 1,
        "byteLength": 64,
        "offset": 8,
        "isExtension": false
      }
    ]
  },
  {
    "id": 388,
    "name": "CAN_FILTER_MODIFY",
    "dialect": "common",
    "crcExtra": 8,
    "baseLength": 37,
    "fullLength": 37,
    "fields": [
      {
        "name": "ids",
        "type": "uint16_t[16]",
        "baseType": "uint16_t",
        "arrayLength": 16,
        "elementSize": 2,
        "byteLength": 32,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 32,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 33,
        "isExtension": false
      },
      {
        "name": "bus",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 34,
        "isExtension": false
      },
      {
        "name": "operation",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 35,
        "isExtension": false,
        "enumName": "CAN_FILTER_OP"
      },
      {
        "name": "num_ids",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 36,
        "isExtension": false
      }
    ]
  },
  {
    "id": 390,
    "name": "ONBOARD_COMPUTER_STATUS",
    "dialect": "common",
    "crcExtra": 156,
    "baseLength": 238,
    "fullLength": 240,
    "fields": [
      {
        "name": "time_usec",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "uptime",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "ram_usage",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "MiB",
        "invalid": "UINT32_MAX"
      },
      {
        "name": "ram_total",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "MiB",
        "invalid": "UINT32_MAX"
      },
      {
        "name": "storage_type",
        "type": "uint32_t[4]",
        "baseType": "uint32_t",
        "arrayLength": 4,
        "elementSize": 4,
        "byteLength": 16,
        "offset": 20,
        "isExtension": false,
        "invalid": "[UINT32_MAX]"
      },
      {
        "name": "storage_usage",
        "type": "uint32_t[4]",
        "baseType": "uint32_t",
        "arrayLength": 4,
        "elementSize": 4,
        "byteLength": 16,
        "offset": 36,
        "isExtension": false,
        "units": "MiB",
        "invalid": "[UINT32_MAX]"
      },
      {
        "name": "storage_total",
        "type": "uint32_t[4]",
        "baseType": "uint32_t",
        "arrayLength": 4,
        "elementSize": 4,
        "byteLength": 16,
        "offset": 52,
        "isExtension": false,
        "units": "MiB",
        "invalid": "[UINT32_MAX]"
      },
      {
        "name": "link_type",
        "type": "uint32_t[6]",
        "baseType": "uint32_t",
        "arrayLength": 6,
        "elementSize": 4,
        "byteLength": 24,
        "offset": 68,
        "isExtension": false
      },
      {
        "name": "link_tx_rate",
        "type": "uint32_t[6]",
        "baseType": "uint32_t",
        "arrayLength": 6,
        "elementSize": 4,
        "byteLength": 24,
        "offset": 92,
        "isExtension": false,
        "units": "KiB/s",
        "invalid": "[UINT32_MAX]"
      },
      {
        "name": "link_rx_rate",
        "type": "uint32_t[6]",
        "baseType": "uint32_t",
        "arrayLength": 6,
        "elementSize": 4,
        "byteLength": 24,
        "offset": 116,
        "isExtension": false,
        "units": "KiB/s",
        "invalid": "[UINT32_MAX]"
      },
      {
        "name": "link_tx_max",
        "type": "uint32_t[6]",
        "baseType": "uint32_t",
        "arrayLength": 6,
        "elementSize": 4,
        "byteLength": 24,
        "offset": 140,
        "isExtension": false,
        "units": "KiB/s",
        "invalid": "[UINT32_MAX]"
      },
      {
        "name": "link_rx_max",
        "type": "uint32_t[6]",
        "baseType": "uint32_t",
        "arrayLength": 6,
        "elementSize": 4,
        "byteLength": 24,
        "offset": 164,
        "isExtension": false,
        "units": "KiB/s",
        "invalid": "[UINT32_MAX]"
      },
      {
        "name": "fan_speed",
        "type": "int16_t[4]",
        "baseType": "int16_t",
        "arrayLength": 4,
        "elementSize": 2,
        "byteLength": 8,
        "offset": 188,
        "isExtension": false,
        "units": "rpm",
        "invalid": "[INT16_MAX]"
      },
      {
        "name": "type",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 196,
        "isExtension": false
      },
      {
        "name": "cpu_cores",
        "type": "uint8_t[8]",
        "baseType": "uint8_t",
        "arrayLength": 8,
        "elementSize": 1,
        "byteLength": 8,
        "offset": 197,
        "isExtension": false,
        "invalid": "[UINT8_MAX]"
      },
      {
        "name": "cpu_combined",
        "type": "uint8_t[10]",
        "baseType": "uint8_t",
        "arrayLength": 10,
        "elementSize": 1,
        "byteLength": 10,
        "offset": 205,
        "isExtension": false,
        "invalid": "[UINT8_MAX]"
      },
      {
        "name": "gpu_cores",
        "type": "uint8_t[4]",
        "baseType": "uint8_t",
        "arrayLength": 4,
        "elementSize": 1,
        "byteLength": 4,
        "offset": 215,
        "isExtension": false,
        "invalid": "[UINT8_MAX]"
      },
      {
        "name": "gpu_combined",
        "type": "uint8_t[10]",
        "baseType": "uint8_t",
        "arrayLength": 10,
        "elementSize": 1,
        "byteLength": 10,
        "offset": 219,
        "isExtension": false,
        "invalid": "[UINT8_MAX]"
      },
      {
        "name": "temperature_board",
        "type": "int8_t",
        "baseType": "int8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 229,
        "isExtension": false,
        "units": "degC",
        "invalid": "INT8_MAX"
      },
      {
        "name": "temperature_core",
        "type": "int8_t[8]",
        "baseType": "int8_t",
        "arrayLength": 8,
        "elementSize": 1,
        "byteLength": 8,
        "offset": 230,
        "isExtension": false,
        "units": "degC",
        "invalid": "[INT8_MAX]"
      },
      {
        "name": "status_flags",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 238,
        "isExtension": true,
        "enumName": "COMPUTER_STATUS_FLAGS"
      }
    ]
  },
  {
    "id": 395,
    "name": "COMPONENT_INFORMATION",
    "dialect": "common",
    "crcExtra": 0,
    "baseLength": 212,
    "fullLength": 212,
    "fields": [
      {
        "name": "time_boot_ms",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "general_metadata_file_crc",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false
      },
      {
        "name": "peripherals_metadata_file_crc",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false
      },
      {
        "name": "general_metadata_uri",
        "type": "char[100]",
        "baseType": "char",
        "arrayLength": 100,
        "elementSize": 1,
        "byteLength": 100,
        "offset": 12,
        "isExtension": false
      },
      {
        "name": "peripherals_metadata_uri",
        "type": "char[100]",
        "baseType": "char",
        "arrayLength": 100,
        "elementSize": 1,
        "byteLength": 100,
        "offset": 112,
        "isExtension": false
      }
    ]
  },
  {
    "id": 396,
    "name": "COMPONENT_INFORMATION_BASIC",
    "dialect": "common",
    "crcExtra": 50,
    "baseLength": 160,
    "fullLength": 160,
    "fields": [
      {
        "name": "capabilities",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "enumName": "MAV_PROTOCOL_CAPABILITY"
      },
      {
        "name": "time_boot_ms",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "time_manufacture_s",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "s",
        "invalid": "0"
      },
      {
        "name": "vendor_name",
        "type": "char[32]",
        "baseType": "char",
        "arrayLength": 32,
        "elementSize": 1,
        "byteLength": 32,
        "offset": 16,
        "isExtension": false
      },
      {
        "name": "model_name",
        "type": "char[32]",
        "baseType": "char",
        "arrayLength": 32,
        "elementSize": 1,
        "byteLength": 32,
        "offset": 48,
        "isExtension": false
      },
      {
        "name": "software_version",
        "type": "char[24]",
        "baseType": "char",
        "arrayLength": 24,
        "elementSize": 1,
        "byteLength": 24,
        "offset": 80,
        "isExtension": false
      },
      {
        "name": "hardware_version",
        "type": "char[24]",
        "baseType": "char",
        "arrayLength": 24,
        "elementSize": 1,
        "byteLength": 24,
        "offset": 104,
        "isExtension": false
      },
      {
        "name": "serial_number",
        "type": "char[32]",
        "baseType": "char",
        "arrayLength": 32,
        "elementSize": 1,
        "byteLength": 32,
        "offset": 128,
        "isExtension": false
      }
    ]
  },
  {
    "id": 397,
    "name": "COMPONENT_METADATA",
    "dialect": "common",
    "crcExtra": 182,
    "baseLength": 108,
    "fullLength": 108,
    "fields": [
      {
        "name": "time_boot_ms",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "file_crc",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false
      },
      {
        "name": "uri",
        "type": "char[100]",
        "baseType": "char",
        "arrayLength": 100,
        "elementSize": 1,
        "byteLength": 100,
        "offset": 8,
        "isExtension": false
      }
    ]
  },
  {
    "id": 400,
    "name": "PLAY_TUNE_V2",
    "dialect": "common",
    "crcExtra": 110,
    "baseLength": 254,
    "fullLength": 254,
    "fields": [
      {
        "name": "format",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "enumName": "TUNE_FORMAT"
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 4,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 5,
        "isExtension": false
      },
      {
        "name": "tune",
        "type": "char[248]",
        "baseType": "char",
        "arrayLength": 248,
        "elementSize": 1,
        "byteLength": 248,
        "offset": 6,
        "isExtension": false
      }
    ]
  },
  {
    "id": 401,
    "name": "SUPPORTED_TUNES",
    "dialect": "common",
    "crcExtra": 183,
    "baseLength": 6,
    "fullLength": 6,
    "fields": [
      {
        "name": "format",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "enumName": "TUNE_FORMAT"
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 4,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 5,
        "isExtension": false
      }
    ]
  },
  {
    "id": 410,
    "name": "EVENT",
    "dialect": "common",
    "crcExtra": 160,
    "baseLength": 53,
    "fullLength": 53,
    "fields": [
      {
        "name": "id",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "event_time_boot_ms",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "sequence",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 8,
        "isExtension": false
      },
      {
        "name": "destination_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 10,
        "isExtension": false
      },
      {
        "name": "destination_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 11,
        "isExtension": false
      },
      {
        "name": "log_levels",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 12,
        "isExtension": false
      },
      {
        "name": "arguments",
        "type": "uint8_t[40]",
        "baseType": "uint8_t",
        "arrayLength": 40,
        "elementSize": 1,
        "byteLength": 40,
        "offset": 13,
        "isExtension": false
      }
    ]
  },
  {
    "id": 411,
    "name": "CURRENT_EVENT_SEQUENCE",
    "dialect": "common",
    "crcExtra": 106,
    "baseLength": 3,
    "fullLength": 3,
    "fields": [
      {
        "name": "sequence",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "flags",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 2,
        "isExtension": false,
        "enumName": "MAV_EVENT_CURRENT_SEQUENCE_FLAGS"
      }
    ]
  },
  {
    "id": 412,
    "name": "REQUEST_EVENT",
    "dialect": "common",
    "crcExtra": 33,
    "baseLength": 6,
    "fullLength": 6,
    "fields": [
      {
        "name": "first_sequence",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "last_sequence",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 2,
        "isExtension": false
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 4,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 5,
        "isExtension": false
      }
    ]
  },
  {
    "id": 413,
    "name": "RESPONSE_EVENT_ERROR",
    "dialect": "common",
    "crcExtra": 77,
    "baseLength": 7,
    "fullLength": 7,
    "fields": [
      {
        "name": "sequence",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "sequence_oldest_available",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 2,
        "isExtension": false
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 4,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 5,
        "isExtension": false
      },
      {
        "name": "reason",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 6,
        "isExtension": false,
        "enumName": "MAV_EVENT_ERROR_REASON"
      }
    ]
  },
  {
    "id": 420,
    "name": "RADIO_RC_CHANNELS",
    "dialect": "common",
    "crcExtra": 20,
    "baseLength": 9,
    "fullLength": 73,
    "fields": [
      {
        "name": "time_last_update_ms",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "flags",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 4,
        "isExtension": false,
        "enumName": "RADIO_RC_CHANNELS_FLAGS"
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 6,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 7,
        "isExtension": false
      },
      {
        "name": "count",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 8,
        "isExtension": false
      },
      {
        "name": "channels",
        "type": "int16_t[32]",
        "baseType": "int16_t",
        "arrayLength": 32,
        "elementSize": 2,
        "byteLength": 64,
        "offset": 9,
        "isExtension": true
      }
    ]
  },
  {
    "id": 435,
    "name": "AVAILABLE_MODES",
    "dialect": "common",
    "crcExtra": 134,
    "baseLength": 46,
    "fullLength": 47,
    "fields": [
      {
        "name": "custom_mode",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "properties",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "enumName": "MAV_MODE_PROPERTY"
      },
      {
        "name": "number_modes",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 8,
        "isExtension": false
      },
      {
        "name": "mode_index",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 9,
        "isExtension": false
      },
      {
        "name": "standard_mode",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 10,
        "isExtension": false,
        "enumName": "MAV_STANDARD_MODE"
      },
      {
        "name": "mode_name",
        "type": "char[35]",
        "baseType": "char",
        "arrayLength": 35,
        "elementSize": 1,
        "byteLength": 35,
        "offset": 11,
        "isExtension": false
      },
      {
        "name": "seq",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 46,
        "isExtension": true
      }
    ]
  },
  {
    "id": 436,
    "name": "CURRENT_MODE",
    "dialect": "common",
    "crcExtra": 193,
    "baseLength": 9,
    "fullLength": 9,
    "fields": [
      {
        "name": "custom_mode",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "intended_custom_mode",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "invalid": "0"
      },
      {
        "name": "standard_mode",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 8,
        "isExtension": false,
        "enumName": "MAV_STANDARD_MODE"
      }
    ]
  },
  {
    "id": 437,
    "name": "AVAILABLE_MODES_MONITOR",
    "dialect": "common",
    "crcExtra": 30,
    "baseLength": 1,
    "fullLength": 1,
    "fields": [
      {
        "name": "seq",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 0,
        "isExtension": false
      }
    ]
  },
  {
    "id": 440,
    "name": "ILLUMINATOR_STATUS",
    "dialect": "common",
    "crcExtra": 66,
    "baseLength": 35,
    "fullLength": 35,
    "fields": [
      {
        "name": "uptime_ms",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "error_status",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "enumName": "ILLUMINATOR_ERROR_FLAGS"
      },
      {
        "name": "brightness",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "%"
      },
      {
        "name": "strobe_period",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "s"
      },
      {
        "name": "strobe_duty_cycle",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "%"
      },
      {
        "name": "temp_c",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false
      },
      {
        "name": "min_strobe_period",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false,
        "units": "s"
      },
      {
        "name": "max_strobe_period",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 28,
        "isExtension": false,
        "units": "s"
      },
      {
        "name": "enable",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 32,
        "isExtension": false
      },
      {
        "name": "mode_bitmask",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 33,
        "isExtension": false,
        "enumName": "ILLUMINATOR_MODE"
      },
      {
        "name": "mode",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 34,
        "isExtension": false,
        "enumName": "ILLUMINATOR_MODE"
      }
    ]
  },
  {
    "id": 9000,
    "name": "WHEEL_DISTANCE",
    "dialect": "common",
    "crcExtra": 113,
    "baseLength": 137,
    "fullLength": 137,
    "fields": [
      {
        "name": "time_usec",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "distance",
        "type": "double[16]",
        "baseType": "double",
        "arrayLength": 16,
        "elementSize": 8,
        "byteLength": 128,
        "offset": 8,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "count",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 136,
        "isExtension": false
      }
    ]
  },
  {
    "id": 9005,
    "name": "WINCH_STATUS",
    "dialect": "common",
    "crcExtra": 117,
    "baseLength": 34,
    "fullLength": 34,
    "fields": [
      {
        "name": "time_usec",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "line_length",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "m",
        "invalid": "NaN"
      },
      {
        "name": "speed",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "m/s",
        "invalid": "NaN"
      },
      {
        "name": "tension",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "kg",
        "invalid": "NaN"
      },
      {
        "name": "voltage",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "units": "V",
        "invalid": "NaN"
      },
      {
        "name": "current",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false,
        "units": "A",
        "invalid": "NaN"
      },
      {
        "name": "status",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 28,
        "isExtension": false,
        "enumName": "MAV_WINCH_STATUS_FLAG"
      },
      {
        "name": "temperature",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 32,
        "isExtension": false,
        "units": "degC",
        "invalid": "INT16_MAX"
      }
    ]
  },
  {
    "id": 10001,
    "name": "UAVIONIX_ADSB_OUT_CFG",
    "dialect": "uAvionix",
    "crcExtra": 209,
    "baseLength": 20,
    "fullLength": 20,
    "fields": [
      {
        "name": "ICAO",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "stallSpeed",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 4,
        "isExtension": false,
        "units": "cm/s"
      },
      {
        "name": "callsign",
        "type": "char[9]",
        "baseType": "char",
        "arrayLength": 9,
        "elementSize": 1,
        "byteLength": 9,
        "offset": 6,
        "isExtension": false
      },
      {
        "name": "emitterType",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 15,
        "isExtension": false,
        "enumName": "ADSB_EMITTER_TYPE"
      },
      {
        "name": "aircraftSize",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 16,
        "isExtension": false,
        "enumName": "UAVIONIX_ADSB_OUT_CFG_AIRCRAFT_SIZE"
      },
      {
        "name": "gpsOffsetLat",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 17,
        "isExtension": false,
        "enumName": "UAVIONIX_ADSB_OUT_CFG_GPS_OFFSET_LAT"
      },
      {
        "name": "gpsOffsetLon",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 18,
        "isExtension": false,
        "enumName": "UAVIONIX_ADSB_OUT_CFG_GPS_OFFSET_LON"
      },
      {
        "name": "rfSelect",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 19,
        "isExtension": false,
        "enumName": "UAVIONIX_ADSB_OUT_RF_SELECT"
      }
    ]
  },
  {
    "id": 10002,
    "name": "UAVIONIX_ADSB_OUT_DYNAMIC",
    "dialect": "uAvionix",
    "crcExtra": 186,
    "baseLength": 41,
    "fullLength": 41,
    "fields": [
      {
        "name": "utcTime",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "s"
      },
      {
        "name": "gpsLat",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "gpsLon",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "gpsAlt",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "mm"
      },
      {
        "name": "baroAltMSL",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "mbar"
      },
      {
        "name": "accuracyHor",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "units": "mm"
      },
      {
        "name": "accuracyVert",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 24,
        "isExtension": false,
        "units": "cm"
      },
      {
        "name": "accuracyVel",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 26,
        "isExtension": false,
        "units": "mm/s"
      },
      {
        "name": "velVert",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 28,
        "isExtension": false,
        "units": "cm/s"
      },
      {
        "name": "velNS",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 30,
        "isExtension": false,
        "units": "cm/s"
      },
      {
        "name": "VelEW",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 32,
        "isExtension": false,
        "units": "cm/s"
      },
      {
        "name": "state",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 34,
        "isExtension": false,
        "enumName": "UAVIONIX_ADSB_OUT_DYNAMIC_STATE"
      },
      {
        "name": "squawk",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 36,
        "isExtension": false
      },
      {
        "name": "gpsFix",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 38,
        "isExtension": false,
        "enumName": "UAVIONIX_ADSB_OUT_DYNAMIC_GPS_FIX"
      },
      {
        "name": "numSats",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 39,
        "isExtension": false
      },
      {
        "name": "emergencyStatus",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 40,
        "isExtension": false,
        "enumName": "UAVIONIX_ADSB_EMERGENCY_STATUS"
      }
    ]
  },
  {
    "id": 10003,
    "name": "UAVIONIX_ADSB_TRANSCEIVER_HEALTH_REPORT",
    "dialect": "uAvionix",
    "crcExtra": 4,
    "baseLength": 1,
    "fullLength": 1,
    "fields": [
      {
        "name": "rfHealth",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 0,
        "isExtension": false,
        "enumName": "UAVIONIX_ADSB_RF_HEALTH"
      }
    ]
  },
  {
    "id": 10004,
    "name": "UAVIONIX_ADSB_OUT_CFG_REGISTRATION",
    "dialect": "uAvionix",
    "crcExtra": 133,
    "baseLength": 9,
    "fullLength": 9,
    "fields": [
      {
        "name": "registration",
        "type": "char[9]",
        "baseType": "char",
        "arrayLength": 9,
        "elementSize": 1,
        "byteLength": 9,
        "offset": 0,
        "isExtension": false
      }
    ]
  },
  {
    "id": 10005,
    "name": "UAVIONIX_ADSB_OUT_CFG_FLIGHTID",
    "dialect": "uAvionix",
    "crcExtra": 103,
    "baseLength": 9,
    "fullLength": 9,
    "fields": [
      {
        "name": "flight_id",
        "type": "char[9]",
        "baseType": "char",
        "arrayLength": 9,
        "elementSize": 1,
        "byteLength": 9,
        "offset": 0,
        "isExtension": false
      }
    ]
  },
  {
    "id": 10006,
    "name": "UAVIONIX_ADSB_GET",
    "dialect": "uAvionix",
    "crcExtra": 193,
    "baseLength": 4,
    "fullLength": 4,
    "fields": [
      {
        "name": "ReqMessageId",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false
      }
    ]
  },
  {
    "id": 10007,
    "name": "UAVIONIX_ADSB_OUT_CONTROL",
    "dialect": "uAvionix",
    "crcExtra": 71,
    "baseLength": 17,
    "fullLength": 17,
    "fields": [
      {
        "name": "baroAltMSL",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "mbar"
      },
      {
        "name": "squawk",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 4,
        "isExtension": false
      },
      {
        "name": "state",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 6,
        "isExtension": false,
        "enumName": "UAVIONIX_ADSB_OUT_CONTROL_STATE"
      },
      {
        "name": "emergencyStatus",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 7,
        "isExtension": false,
        "enumName": "UAVIONIX_ADSB_EMERGENCY_STATUS"
      },
      {
        "name": "flight_id",
        "type": "char[8]",
        "baseType": "char",
        "arrayLength": 8,
        "elementSize": 1,
        "byteLength": 8,
        "offset": 8,
        "isExtension": false
      },
      {
        "name": "x_bit",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 16,
        "isExtension": false,
        "enumName": "UAVIONIX_ADSB_XBIT"
      }
    ]
  },
  {
    "id": 10008,
    "name": "UAVIONIX_ADSB_OUT_STATUS",
    "dialect": "uAvionix",
    "crcExtra": 240,
    "baseLength": 14,
    "fullLength": 14,
    "fields": [
      {
        "name": "squawk",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "state",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 2,
        "isExtension": false,
        "enumName": "UAVIONIX_ADSB_OUT_STATUS_STATE"
      },
      {
        "name": "NIC_NACp",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 3,
        "isExtension": false,
        "enumName": "UAVIONIX_ADSB_OUT_STATUS_NIC_NACP"
      },
      {
        "name": "boardTemp",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 4,
        "isExtension": false
      },
      {
        "name": "fault",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 5,
        "isExtension": false,
        "enumName": "UAVIONIX_ADSB_OUT_STATUS_FAULT"
      },
      {
        "name": "flight_id",
        "type": "char[8]",
        "baseType": "char",
        "arrayLength": 8,
        "elementSize": 1,
        "byteLength": 8,
        "offset": 6,
        "isExtension": false
      }
    ]
  },
  {
    "id": 10151,
    "name": "LOWEHEISER_GOV_EFI",
    "dialect": "loweheiser",
    "crcExtra": 195,
    "baseLength": 85,
    "fullLength": 85,
    "fields": [
      {
        "name": "volt_batt",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "V"
      },
      {
        "name": "curr_batt",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "A"
      },
      {
        "name": "curr_gen",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "A"
      },
      {
        "name": "curr_rot",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "A"
      },
      {
        "name": "fuel_level",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "l"
      },
      {
        "name": "throttle",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "units": "%"
      },
      {
        "name": "runtime",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false,
        "units": "s"
      },
      {
        "name": "until_maintenance",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 28,
        "isExtension": false,
        "units": "s"
      },
      {
        "name": "rectifier_temp",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 32,
        "isExtension": false,
        "units": "degC"
      },
      {
        "name": "generator_temp",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 36,
        "isExtension": false,
        "units": "degC"
      },
      {
        "name": "efi_batt",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 40,
        "isExtension": false,
        "units": "V"
      },
      {
        "name": "efi_rpm",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 44,
        "isExtension": false,
        "units": "rpm"
      },
      {
        "name": "efi_pw",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 48,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "efi_fuel_flow",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 52,
        "isExtension": false
      },
      {
        "name": "efi_fuel_consumed",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 56,
        "isExtension": false,
        "units": "l"
      },
      {
        "name": "efi_baro",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 60,
        "isExtension": false,
        "units": "kPa"
      },
      {
        "name": "efi_mat",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 64,
        "isExtension": false,
        "units": "degC"
      },
      {
        "name": "efi_clt",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 68,
        "isExtension": false,
        "units": "degC"
      },
      {
        "name": "efi_tps",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 72,
        "isExtension": false,
        "units": "%"
      },
      {
        "name": "efi_exhaust_gas_temperature",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 76,
        "isExtension": false,
        "units": "degC"
      },
      {
        "name": "generator_status",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 80,
        "isExtension": false
      },
      {
        "name": "efi_status",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 82,
        "isExtension": false
      },
      {
        "name": "efi_index",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 84,
        "isExtension": false
      }
    ]
  },
  {
    "id": 11000,
    "name": "DEVICE_OP_READ",
    "dialect": "ardupilotmega",
    "crcExtra": 134,
    "baseLength": 51,
    "fullLength": 52,
    "fields": [
      {
        "name": "request_id",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 4,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 5,
        "isExtension": false
      },
      {
        "name": "bustype",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 6,
        "isExtension": false,
        "enumName": "DEVICE_OP_BUSTYPE"
      },
      {
        "name": "bus",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 7,
        "isExtension": false
      },
      {
        "name": "address",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 8,
        "isExtension": false
      },
      {
        "name": "busname",
        "type": "char[40]",
        "baseType": "char",
        "arrayLength": 40,
        "elementSize": 1,
        "byteLength": 40,
        "offset": 9,
        "isExtension": false
      },
      {
        "name": "regstart",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 49,
        "isExtension": false
      },
      {
        "name": "count",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 50,
        "isExtension": false
      },
      {
        "name": "bank",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 51,
        "isExtension": true
      }
    ]
  },
  {
    "id": 11001,
    "name": "DEVICE_OP_READ_REPLY",
    "dialect": "ardupilotmega",
    "crcExtra": 15,
    "baseLength": 135,
    "fullLength": 136,
    "fields": [
      {
        "name": "request_id",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "result",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 4,
        "isExtension": false
      },
      {
        "name": "regstart",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 5,
        "isExtension": false
      },
      {
        "name": "count",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 6,
        "isExtension": false
      },
      {
        "name": "data",
        "type": "uint8_t[128]",
        "baseType": "uint8_t",
        "arrayLength": 128,
        "elementSize": 1,
        "byteLength": 128,
        "offset": 7,
        "isExtension": false
      },
      {
        "name": "bank",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 135,
        "isExtension": true
      }
    ]
  },
  {
    "id": 11002,
    "name": "DEVICE_OP_WRITE",
    "dialect": "ardupilotmega",
    "crcExtra": 234,
    "baseLength": 179,
    "fullLength": 180,
    "fields": [
      {
        "name": "request_id",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 4,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 5,
        "isExtension": false
      },
      {
        "name": "bustype",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 6,
        "isExtension": false,
        "enumName": "DEVICE_OP_BUSTYPE"
      },
      {
        "name": "bus",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 7,
        "isExtension": false
      },
      {
        "name": "address",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 8,
        "isExtension": false
      },
      {
        "name": "busname",
        "type": "char[40]",
        "baseType": "char",
        "arrayLength": 40,
        "elementSize": 1,
        "byteLength": 40,
        "offset": 9,
        "isExtension": false
      },
      {
        "name": "regstart",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 49,
        "isExtension": false
      },
      {
        "name": "count",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 50,
        "isExtension": false
      },
      {
        "name": "data",
        "type": "uint8_t[128]",
        "baseType": "uint8_t",
        "arrayLength": 128,
        "elementSize": 1,
        "byteLength": 128,
        "offset": 51,
        "isExtension": false
      },
      {
        "name": "bank",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 179,
        "isExtension": true
      }
    ]
  },
  {
    "id": 11003,
    "name": "DEVICE_OP_WRITE_REPLY",
    "dialect": "ardupilotmega",
    "crcExtra": 64,
    "baseLength": 5,
    "fullLength": 5,
    "fields": [
      {
        "name": "request_id",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "result",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 4,
        "isExtension": false
      }
    ]
  },
  {
    "id": 11004,
    "name": "SECURE_COMMAND",
    "dialect": "ardupilotmega",
    "crcExtra": 11,
    "baseLength": 232,
    "fullLength": 232,
    "fields": [
      {
        "name": "sequence",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "operation",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "enumName": "SECURE_COMMAND_OP"
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 8,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 9,
        "isExtension": false
      },
      {
        "name": "data_length",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 10,
        "isExtension": false
      },
      {
        "name": "sig_length",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 11,
        "isExtension": false
      },
      {
        "name": "data",
        "type": "uint8_t[220]",
        "baseType": "uint8_t",
        "arrayLength": 220,
        "elementSize": 1,
        "byteLength": 220,
        "offset": 12,
        "isExtension": false
      }
    ]
  },
  {
    "id": 11005,
    "name": "SECURE_COMMAND_REPLY",
    "dialect": "ardupilotmega",
    "crcExtra": 93,
    "baseLength": 230,
    "fullLength": 230,
    "fields": [
      {
        "name": "sequence",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "operation",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "enumName": "SECURE_COMMAND_OP"
      },
      {
        "name": "result",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 8,
        "isExtension": false,
        "enumName": "MAV_RESULT"
      },
      {
        "name": "data_length",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 9,
        "isExtension": false
      },
      {
        "name": "data",
        "type": "uint8_t[220]",
        "baseType": "uint8_t",
        "arrayLength": 220,
        "elementSize": 1,
        "byteLength": 220,
        "offset": 10,
        "isExtension": false
      }
    ]
  },
  {
    "id": 11010,
    "name": "ADAP_TUNING",
    "dialect": "ardupilotmega",
    "crcExtra": 46,
    "baseLength": 49,
    "fullLength": 49,
    "fields": [
      {
        "name": "desired",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "deg/s"
      },
      {
        "name": "achieved",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "deg/s"
      },
      {
        "name": "error",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false
      },
      {
        "name": "theta",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false
      },
      {
        "name": "omega",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false
      },
      {
        "name": "sigma",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false
      },
      {
        "name": "theta_dot",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false
      },
      {
        "name": "omega_dot",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 28,
        "isExtension": false
      },
      {
        "name": "sigma_dot",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 32,
        "isExtension": false
      },
      {
        "name": "f",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 36,
        "isExtension": false
      },
      {
        "name": "f_dot",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 40,
        "isExtension": false
      },
      {
        "name": "u",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 44,
        "isExtension": false
      },
      {
        "name": "axis",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 48,
        "isExtension": false,
        "enumName": "PID_TUNING_AXIS"
      }
    ]
  },
  {
    "id": 11011,
    "name": "VISION_POSITION_DELTA",
    "dialect": "ardupilotmega",
    "crcExtra": 106,
    "baseLength": 44,
    "fullLength": 44,
    "fields": [
      {
        "name": "time_usec",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "time_delta_usec",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 8,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "angle_delta",
        "type": "float[3]",
        "baseType": "float",
        "arrayLength": 3,
        "elementSize": 4,
        "byteLength": 12,
        "offset": 16,
        "isExtension": false,
        "units": "rad"
      },
      {
        "name": "position_delta",
        "type": "float[3]",
        "baseType": "float",
        "arrayLength": 3,
        "elementSize": 4,
        "byteLength": 12,
        "offset": 28,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "confidence",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 40,
        "isExtension": false,
        "units": "%"
      }
    ]
  },
  {
    "id": 11020,
    "name": "AOA_SSA",
    "dialect": "ardupilotmega",
    "crcExtra": 205,
    "baseLength": 16,
    "fullLength": 16,
    "fields": [
      {
        "name": "time_usec",
        "type": "uint64_t",
        "baseType": "uint64_t",
        "arrayLength": 0,
        "elementSize": 8,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "us"
      },
      {
        "name": "AOA",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "deg"
      },
      {
        "name": "SSA",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "deg"
      }
    ]
  },
  {
    "id": 11030,
    "name": "ESC_TELEMETRY_1_TO_4",
    "dialect": "ardupilotmega",
    "crcExtra": 144,
    "baseLength": 44,
    "fullLength": 44,
    "fields": [
      {
        "name": "voltage",
        "type": "uint16_t[4]",
        "baseType": "uint16_t",
        "arrayLength": 4,
        "elementSize": 2,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "cV"
      },
      {
        "name": "current",
        "type": "uint16_t[4]",
        "baseType": "uint16_t",
        "arrayLength": 4,
        "elementSize": 2,
        "byteLength": 8,
        "offset": 8,
        "isExtension": false,
        "units": "cA"
      },
      {
        "name": "totalcurrent",
        "type": "uint16_t[4]",
        "baseType": "uint16_t",
        "arrayLength": 4,
        "elementSize": 2,
        "byteLength": 8,
        "offset": 16,
        "isExtension": false,
        "units": "mAh"
      },
      {
        "name": "rpm",
        "type": "uint16_t[4]",
        "baseType": "uint16_t",
        "arrayLength": 4,
        "elementSize": 2,
        "byteLength": 8,
        "offset": 24,
        "isExtension": false,
        "units": "rpm"
      },
      {
        "name": "count",
        "type": "uint16_t[4]",
        "baseType": "uint16_t",
        "arrayLength": 4,
        "elementSize": 2,
        "byteLength": 8,
        "offset": 32,
        "isExtension": false
      },
      {
        "name": "temperature",
        "type": "uint8_t[4]",
        "baseType": "uint8_t",
        "arrayLength": 4,
        "elementSize": 1,
        "byteLength": 4,
        "offset": 40,
        "isExtension": false,
        "units": "degC"
      }
    ]
  },
  {
    "id": 11031,
    "name": "ESC_TELEMETRY_5_TO_8",
    "dialect": "ardupilotmega",
    "crcExtra": 133,
    "baseLength": 44,
    "fullLength": 44,
    "fields": [
      {
        "name": "voltage",
        "type": "uint16_t[4]",
        "baseType": "uint16_t",
        "arrayLength": 4,
        "elementSize": 2,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "cV"
      },
      {
        "name": "current",
        "type": "uint16_t[4]",
        "baseType": "uint16_t",
        "arrayLength": 4,
        "elementSize": 2,
        "byteLength": 8,
        "offset": 8,
        "isExtension": false,
        "units": "cA"
      },
      {
        "name": "totalcurrent",
        "type": "uint16_t[4]",
        "baseType": "uint16_t",
        "arrayLength": 4,
        "elementSize": 2,
        "byteLength": 8,
        "offset": 16,
        "isExtension": false,
        "units": "mAh"
      },
      {
        "name": "rpm",
        "type": "uint16_t[4]",
        "baseType": "uint16_t",
        "arrayLength": 4,
        "elementSize": 2,
        "byteLength": 8,
        "offset": 24,
        "isExtension": false,
        "units": "rpm"
      },
      {
        "name": "count",
        "type": "uint16_t[4]",
        "baseType": "uint16_t",
        "arrayLength": 4,
        "elementSize": 2,
        "byteLength": 8,
        "offset": 32,
        "isExtension": false
      },
      {
        "name": "temperature",
        "type": "uint8_t[4]",
        "baseType": "uint8_t",
        "arrayLength": 4,
        "elementSize": 1,
        "byteLength": 4,
        "offset": 40,
        "isExtension": false,
        "units": "degC"
      }
    ]
  },
  {
    "id": 11032,
    "name": "ESC_TELEMETRY_9_TO_12",
    "dialect": "ardupilotmega",
    "crcExtra": 85,
    "baseLength": 44,
    "fullLength": 44,
    "fields": [
      {
        "name": "voltage",
        "type": "uint16_t[4]",
        "baseType": "uint16_t",
        "arrayLength": 4,
        "elementSize": 2,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "cV"
      },
      {
        "name": "current",
        "type": "uint16_t[4]",
        "baseType": "uint16_t",
        "arrayLength": 4,
        "elementSize": 2,
        "byteLength": 8,
        "offset": 8,
        "isExtension": false,
        "units": "cA"
      },
      {
        "name": "totalcurrent",
        "type": "uint16_t[4]",
        "baseType": "uint16_t",
        "arrayLength": 4,
        "elementSize": 2,
        "byteLength": 8,
        "offset": 16,
        "isExtension": false,
        "units": "mAh"
      },
      {
        "name": "rpm",
        "type": "uint16_t[4]",
        "baseType": "uint16_t",
        "arrayLength": 4,
        "elementSize": 2,
        "byteLength": 8,
        "offset": 24,
        "isExtension": false,
        "units": "rpm"
      },
      {
        "name": "count",
        "type": "uint16_t[4]",
        "baseType": "uint16_t",
        "arrayLength": 4,
        "elementSize": 2,
        "byteLength": 8,
        "offset": 32,
        "isExtension": false
      },
      {
        "name": "temperature",
        "type": "uint8_t[4]",
        "baseType": "uint8_t",
        "arrayLength": 4,
        "elementSize": 1,
        "byteLength": 4,
        "offset": 40,
        "isExtension": false,
        "units": "degC"
      }
    ]
  },
  {
    "id": 11033,
    "name": "OSD_PARAM_CONFIG",
    "dialect": "ardupilotmega",
    "crcExtra": 195,
    "baseLength": 37,
    "fullLength": 37,
    "fields": [
      {
        "name": "request_id",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "min_value",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false
      },
      {
        "name": "max_value",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false
      },
      {
        "name": "increment",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 16,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 17,
        "isExtension": false
      },
      {
        "name": "osd_screen",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 18,
        "isExtension": false
      },
      {
        "name": "osd_index",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 19,
        "isExtension": false
      },
      {
        "name": "param_id",
        "type": "char[16]",
        "baseType": "char",
        "arrayLength": 16,
        "elementSize": 1,
        "byteLength": 16,
        "offset": 20,
        "isExtension": false
      },
      {
        "name": "config_type",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 36,
        "isExtension": false,
        "enumName": "OSD_PARAM_CONFIG_TYPE"
      }
    ]
  },
  {
    "id": 11034,
    "name": "OSD_PARAM_CONFIG_REPLY",
    "dialect": "ardupilotmega",
    "crcExtra": 79,
    "baseLength": 5,
    "fullLength": 5,
    "fields": [
      {
        "name": "request_id",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "result",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 4,
        "isExtension": false,
        "enumName": "OSD_PARAM_CONFIG_ERROR"
      }
    ]
  },
  {
    "id": 11035,
    "name": "OSD_PARAM_SHOW_CONFIG",
    "dialect": "ardupilotmega",
    "crcExtra": 128,
    "baseLength": 8,
    "fullLength": 8,
    "fields": [
      {
        "name": "request_id",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 4,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 5,
        "isExtension": false
      },
      {
        "name": "osd_screen",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 6,
        "isExtension": false
      },
      {
        "name": "osd_index",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 7,
        "isExtension": false
      }
    ]
  },
  {
    "id": 11036,
    "name": "OSD_PARAM_SHOW_CONFIG_REPLY",
    "dialect": "ardupilotmega",
    "crcExtra": 177,
    "baseLength": 34,
    "fullLength": 34,
    "fields": [
      {
        "name": "request_id",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "min_value",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false
      },
      {
        "name": "max_value",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false
      },
      {
        "name": "increment",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false
      },
      {
        "name": "result",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 16,
        "isExtension": false,
        "enumName": "OSD_PARAM_CONFIG_ERROR"
      },
      {
        "name": "param_id",
        "type": "char[16]",
        "baseType": "char",
        "arrayLength": 16,
        "elementSize": 1,
        "byteLength": 16,
        "offset": 17,
        "isExtension": false
      },
      {
        "name": "config_type",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 33,
        "isExtension": false,
        "enumName": "OSD_PARAM_CONFIG_TYPE"
      }
    ]
  },
  {
    "id": 11037,
    "name": "OBSTACLE_DISTANCE_3D",
    "dialect": "ardupilotmega",
    "crcExtra": 130,
    "baseLength": 28,
    "fullLength": 28,
    "fields": [
      {
        "name": "time_boot_ms",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "x",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "y",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "z",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "min_distance",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "max_distance",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "obstacle_id",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 24,
        "isExtension": false
      },
      {
        "name": "sensor_type",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 26,
        "isExtension": false,
        "enumName": "MAV_DISTANCE_SENSOR"
      },
      {
        "name": "frame",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 27,
        "isExtension": false,
        "enumName": "MAV_FRAME"
      }
    ]
  },
  {
    "id": 11038,
    "name": "WATER_DEPTH",
    "dialect": "ardupilotmega",
    "crcExtra": 47,
    "baseLength": 38,
    "fullLength": 38,
    "fields": [
      {
        "name": "time_boot_ms",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "lat",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "lng",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "degE7"
      },
      {
        "name": "alt",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "roll",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "rad"
      },
      {
        "name": "pitch",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "units": "rad"
      },
      {
        "name": "yaw",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false,
        "units": "rad"
      },
      {
        "name": "distance",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 28,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "temperature",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 32,
        "isExtension": false,
        "units": "degC"
      },
      {
        "name": "id",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 36,
        "isExtension": false
      },
      {
        "name": "healthy",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 37,
        "isExtension": false
      }
    ]
  },
  {
    "id": 11039,
    "name": "MCU_STATUS",
    "dialect": "ardupilotmega",
    "crcExtra": 142,
    "baseLength": 9,
    "fullLength": 9,
    "fields": [
      {
        "name": "MCU_temperature",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 0,
        "isExtension": false,
        "units": "cdegC"
      },
      {
        "name": "MCU_voltage",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 2,
        "isExtension": false,
        "units": "mV"
      },
      {
        "name": "MCU_voltage_min",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 4,
        "isExtension": false,
        "units": "mV"
      },
      {
        "name": "MCU_voltage_max",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 6,
        "isExtension": false,
        "units": "mV"
      },
      {
        "name": "id",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 8,
        "isExtension": false
      }
    ]
  },
  {
    "id": 11040,
    "name": "ESC_TELEMETRY_13_TO_16",
    "dialect": "ardupilotmega",
    "crcExtra": 132,
    "baseLength": 44,
    "fullLength": 44,
    "fields": [
      {
        "name": "voltage",
        "type": "uint16_t[4]",
        "baseType": "uint16_t",
        "arrayLength": 4,
        "elementSize": 2,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "cV"
      },
      {
        "name": "current",
        "type": "uint16_t[4]",
        "baseType": "uint16_t",
        "arrayLength": 4,
        "elementSize": 2,
        "byteLength": 8,
        "offset": 8,
        "isExtension": false,
        "units": "cA"
      },
      {
        "name": "totalcurrent",
        "type": "uint16_t[4]",
        "baseType": "uint16_t",
        "arrayLength": 4,
        "elementSize": 2,
        "byteLength": 8,
        "offset": 16,
        "isExtension": false,
        "units": "mAh"
      },
      {
        "name": "rpm",
        "type": "uint16_t[4]",
        "baseType": "uint16_t",
        "arrayLength": 4,
        "elementSize": 2,
        "byteLength": 8,
        "offset": 24,
        "isExtension": false,
        "units": "rpm"
      },
      {
        "name": "count",
        "type": "uint16_t[4]",
        "baseType": "uint16_t",
        "arrayLength": 4,
        "elementSize": 2,
        "byteLength": 8,
        "offset": 32,
        "isExtension": false
      },
      {
        "name": "temperature",
        "type": "uint8_t[4]",
        "baseType": "uint8_t",
        "arrayLength": 4,
        "elementSize": 1,
        "byteLength": 4,
        "offset": 40,
        "isExtension": false,
        "units": "degC"
      }
    ]
  },
  {
    "id": 11041,
    "name": "ESC_TELEMETRY_17_TO_20",
    "dialect": "ardupilotmega",
    "crcExtra": 208,
    "baseLength": 44,
    "fullLength": 44,
    "fields": [
      {
        "name": "voltage",
        "type": "uint16_t[4]",
        "baseType": "uint16_t",
        "arrayLength": 4,
        "elementSize": 2,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "cV"
      },
      {
        "name": "current",
        "type": "uint16_t[4]",
        "baseType": "uint16_t",
        "arrayLength": 4,
        "elementSize": 2,
        "byteLength": 8,
        "offset": 8,
        "isExtension": false,
        "units": "cA"
      },
      {
        "name": "totalcurrent",
        "type": "uint16_t[4]",
        "baseType": "uint16_t",
        "arrayLength": 4,
        "elementSize": 2,
        "byteLength": 8,
        "offset": 16,
        "isExtension": false,
        "units": "mAh"
      },
      {
        "name": "rpm",
        "type": "uint16_t[4]",
        "baseType": "uint16_t",
        "arrayLength": 4,
        "elementSize": 2,
        "byteLength": 8,
        "offset": 24,
        "isExtension": false,
        "units": "rpm"
      },
      {
        "name": "count",
        "type": "uint16_t[4]",
        "baseType": "uint16_t",
        "arrayLength": 4,
        "elementSize": 2,
        "byteLength": 8,
        "offset": 32,
        "isExtension": false
      },
      {
        "name": "temperature",
        "type": "uint8_t[4]",
        "baseType": "uint8_t",
        "arrayLength": 4,
        "elementSize": 1,
        "byteLength": 4,
        "offset": 40,
        "isExtension": false,
        "units": "degC"
      }
    ]
  },
  {
    "id": 11042,
    "name": "ESC_TELEMETRY_21_TO_24",
    "dialect": "ardupilotmega",
    "crcExtra": 201,
    "baseLength": 44,
    "fullLength": 44,
    "fields": [
      {
        "name": "voltage",
        "type": "uint16_t[4]",
        "baseType": "uint16_t",
        "arrayLength": 4,
        "elementSize": 2,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "cV"
      },
      {
        "name": "current",
        "type": "uint16_t[4]",
        "baseType": "uint16_t",
        "arrayLength": 4,
        "elementSize": 2,
        "byteLength": 8,
        "offset": 8,
        "isExtension": false,
        "units": "cA"
      },
      {
        "name": "totalcurrent",
        "type": "uint16_t[4]",
        "baseType": "uint16_t",
        "arrayLength": 4,
        "elementSize": 2,
        "byteLength": 8,
        "offset": 16,
        "isExtension": false,
        "units": "mAh"
      },
      {
        "name": "rpm",
        "type": "uint16_t[4]",
        "baseType": "uint16_t",
        "arrayLength": 4,
        "elementSize": 2,
        "byteLength": 8,
        "offset": 24,
        "isExtension": false,
        "units": "rpm"
      },
      {
        "name": "count",
        "type": "uint16_t[4]",
        "baseType": "uint16_t",
        "arrayLength": 4,
        "elementSize": 2,
        "byteLength": 8,
        "offset": 32,
        "isExtension": false
      },
      {
        "name": "temperature",
        "type": "uint8_t[4]",
        "baseType": "uint8_t",
        "arrayLength": 4,
        "elementSize": 1,
        "byteLength": 4,
        "offset": 40,
        "isExtension": false,
        "units": "degC"
      }
    ]
  },
  {
    "id": 11043,
    "name": "ESC_TELEMETRY_25_TO_28",
    "dialect": "ardupilotmega",
    "crcExtra": 193,
    "baseLength": 44,
    "fullLength": 44,
    "fields": [
      {
        "name": "voltage",
        "type": "uint16_t[4]",
        "baseType": "uint16_t",
        "arrayLength": 4,
        "elementSize": 2,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "cV"
      },
      {
        "name": "current",
        "type": "uint16_t[4]",
        "baseType": "uint16_t",
        "arrayLength": 4,
        "elementSize": 2,
        "byteLength": 8,
        "offset": 8,
        "isExtension": false,
        "units": "cA"
      },
      {
        "name": "totalcurrent",
        "type": "uint16_t[4]",
        "baseType": "uint16_t",
        "arrayLength": 4,
        "elementSize": 2,
        "byteLength": 8,
        "offset": 16,
        "isExtension": false,
        "units": "mAh"
      },
      {
        "name": "rpm",
        "type": "uint16_t[4]",
        "baseType": "uint16_t",
        "arrayLength": 4,
        "elementSize": 2,
        "byteLength": 8,
        "offset": 24,
        "isExtension": false,
        "units": "rpm"
      },
      {
        "name": "count",
        "type": "uint16_t[4]",
        "baseType": "uint16_t",
        "arrayLength": 4,
        "elementSize": 2,
        "byteLength": 8,
        "offset": 32,
        "isExtension": false
      },
      {
        "name": "temperature",
        "type": "uint8_t[4]",
        "baseType": "uint8_t",
        "arrayLength": 4,
        "elementSize": 1,
        "byteLength": 4,
        "offset": 40,
        "isExtension": false,
        "units": "degC"
      }
    ]
  },
  {
    "id": 11044,
    "name": "ESC_TELEMETRY_29_TO_32",
    "dialect": "ardupilotmega",
    "crcExtra": 189,
    "baseLength": 44,
    "fullLength": 44,
    "fields": [
      {
        "name": "voltage",
        "type": "uint16_t[4]",
        "baseType": "uint16_t",
        "arrayLength": 4,
        "elementSize": 2,
        "byteLength": 8,
        "offset": 0,
        "isExtension": false,
        "units": "cV"
      },
      {
        "name": "current",
        "type": "uint16_t[4]",
        "baseType": "uint16_t",
        "arrayLength": 4,
        "elementSize": 2,
        "byteLength": 8,
        "offset": 8,
        "isExtension": false,
        "units": "cA"
      },
      {
        "name": "totalcurrent",
        "type": "uint16_t[4]",
        "baseType": "uint16_t",
        "arrayLength": 4,
        "elementSize": 2,
        "byteLength": 8,
        "offset": 16,
        "isExtension": false,
        "units": "mAh"
      },
      {
        "name": "rpm",
        "type": "uint16_t[4]",
        "baseType": "uint16_t",
        "arrayLength": 4,
        "elementSize": 2,
        "byteLength": 8,
        "offset": 24,
        "isExtension": false,
        "units": "rpm"
      },
      {
        "name": "count",
        "type": "uint16_t[4]",
        "baseType": "uint16_t",
        "arrayLength": 4,
        "elementSize": 2,
        "byteLength": 8,
        "offset": 32,
        "isExtension": false
      },
      {
        "name": "temperature",
        "type": "uint8_t[4]",
        "baseType": "uint8_t",
        "arrayLength": 4,
        "elementSize": 1,
        "byteLength": 4,
        "offset": 40,
        "isExtension": false,
        "units": "degC"
      }
    ]
  },
  {
    "id": 11060,
    "name": "NAMED_VALUE_STRING",
    "dialect": "ardupilotmega",
    "crcExtra": 162,
    "baseLength": 78,
    "fullLength": 78,
    "fields": [
      {
        "name": "time_boot_ms",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "ms"
      },
      {
        "name": "name",
        "type": "char[10]",
        "baseType": "char",
        "arrayLength": 10,
        "elementSize": 1,
        "byteLength": 10,
        "offset": 4,
        "isExtension": false
      },
      {
        "name": "value",
        "type": "char[64]",
        "baseType": "char",
        "arrayLength": 64,
        "elementSize": 1,
        "byteLength": 64,
        "offset": 14,
        "isExtension": false
      }
    ]
  },
  {
    "id": 12900,
    "name": "OPEN_DRONE_ID_BASIC_ID",
    "dialect": "common",
    "crcExtra": 114,
    "baseLength": 44,
    "fullLength": 44,
    "fields": [
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 1,
        "isExtension": false
      },
      {
        "name": "id_or_mac",
        "type": "uint8_t[20]",
        "baseType": "uint8_t",
        "arrayLength": 20,
        "elementSize": 1,
        "byteLength": 20,
        "offset": 2,
        "isExtension": false
      },
      {
        "name": "id_type",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 22,
        "isExtension": false,
        "enumName": "MAV_ODID_ID_TYPE"
      },
      {
        "name": "ua_type",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 23,
        "isExtension": false,
        "enumName": "MAV_ODID_UA_TYPE"
      },
      {
        "name": "uas_id",
        "type": "uint8_t[20]",
        "baseType": "uint8_t",
        "arrayLength": 20,
        "elementSize": 1,
        "byteLength": 20,
        "offset": 24,
        "isExtension": false
      }
    ]
  },
  {
    "id": 12901,
    "name": "OPEN_DRONE_ID_LOCATION",
    "dialect": "common",
    "crcExtra": 254,
    "baseLength": 59,
    "fullLength": 59,
    "fields": [
      {
        "name": "latitude",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "degE7",
        "invalid": "0"
      },
      {
        "name": "longitude",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "degE7",
        "invalid": "0"
      },
      {
        "name": "altitude_barometric",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "m",
        "invalid": "-1000"
      },
      {
        "name": "altitude_geodetic",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "m",
        "invalid": "-1000"
      },
      {
        "name": "height",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "m",
        "invalid": "-1000"
      },
      {
        "name": "timestamp",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "units": "s",
        "invalid": "0xFFFF"
      },
      {
        "name": "direction",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 24,
        "isExtension": false,
        "units": "cdeg",
        "invalid": "36100"
      },
      {
        "name": "speed_horizontal",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 26,
        "isExtension": false,
        "units": "cm/s"
      },
      {
        "name": "speed_vertical",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 28,
        "isExtension": false,
        "units": "cm/s"
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 30,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 31,
        "isExtension": false
      },
      {
        "name": "id_or_mac",
        "type": "uint8_t[20]",
        "baseType": "uint8_t",
        "arrayLength": 20,
        "elementSize": 1,
        "byteLength": 20,
        "offset": 32,
        "isExtension": false
      },
      {
        "name": "status",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 52,
        "isExtension": false,
        "enumName": "MAV_ODID_STATUS"
      },
      {
        "name": "height_reference",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 53,
        "isExtension": false,
        "enumName": "MAV_ODID_HEIGHT_REF"
      },
      {
        "name": "horizontal_accuracy",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 54,
        "isExtension": false,
        "enumName": "MAV_ODID_HOR_ACC"
      },
      {
        "name": "vertical_accuracy",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 55,
        "isExtension": false,
        "enumName": "MAV_ODID_VER_ACC"
      },
      {
        "name": "barometer_accuracy",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 56,
        "isExtension": false,
        "enumName": "MAV_ODID_VER_ACC"
      },
      {
        "name": "speed_accuracy",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 57,
        "isExtension": false,
        "enumName": "MAV_ODID_SPEED_ACC"
      },
      {
        "name": "timestamp_accuracy",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 58,
        "isExtension": false,
        "enumName": "MAV_ODID_TIME_ACC"
      }
    ]
  },
  {
    "id": 12902,
    "name": "OPEN_DRONE_ID_AUTHENTICATION",
    "dialect": "common",
    "crcExtra": 140,
    "baseLength": 53,
    "fullLength": 53,
    "fields": [
      {
        "name": "timestamp",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "s"
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 4,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 5,
        "isExtension": false
      },
      {
        "name": "id_or_mac",
        "type": "uint8_t[20]",
        "baseType": "uint8_t",
        "arrayLength": 20,
        "elementSize": 1,
        "byteLength": 20,
        "offset": 6,
        "isExtension": false
      },
      {
        "name": "authentication_type",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 26,
        "isExtension": false,
        "enumName": "MAV_ODID_AUTH_TYPE"
      },
      {
        "name": "data_page",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 27,
        "isExtension": false
      },
      {
        "name": "last_page_index",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 28,
        "isExtension": false
      },
      {
        "name": "length",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 29,
        "isExtension": false,
        "units": "bytes"
      },
      {
        "name": "authentication_data",
        "type": "uint8_t[23]",
        "baseType": "uint8_t",
        "arrayLength": 23,
        "elementSize": 1,
        "byteLength": 23,
        "offset": 30,
        "isExtension": false
      }
    ]
  },
  {
    "id": 12903,
    "name": "OPEN_DRONE_ID_SELF_ID",
    "dialect": "common",
    "crcExtra": 249,
    "baseLength": 46,
    "fullLength": 46,
    "fields": [
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 1,
        "isExtension": false
      },
      {
        "name": "id_or_mac",
        "type": "uint8_t[20]",
        "baseType": "uint8_t",
        "arrayLength": 20,
        "elementSize": 1,
        "byteLength": 20,
        "offset": 2,
        "isExtension": false
      },
      {
        "name": "description_type",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 22,
        "isExtension": false,
        "enumName": "MAV_ODID_DESC_TYPE"
      },
      {
        "name": "description",
        "type": "char[23]",
        "baseType": "char",
        "arrayLength": 23,
        "elementSize": 1,
        "byteLength": 23,
        "offset": 23,
        "isExtension": false
      }
    ]
  },
  {
    "id": 12904,
    "name": "OPEN_DRONE_ID_SYSTEM",
    "dialect": "common",
    "crcExtra": 77,
    "baseLength": 54,
    "fullLength": 54,
    "fields": [
      {
        "name": "operator_latitude",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "degE7",
        "invalid": "0"
      },
      {
        "name": "operator_longitude",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "degE7",
        "invalid": "0"
      },
      {
        "name": "area_ceiling",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "m",
        "invalid": "-1000"
      },
      {
        "name": "area_floor",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "m",
        "invalid": "-1000"
      },
      {
        "name": "operator_altitude_geo",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "m",
        "invalid": "-1000"
      },
      {
        "name": "timestamp",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "units": "s"
      },
      {
        "name": "area_count",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 24,
        "isExtension": false
      },
      {
        "name": "area_radius",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 26,
        "isExtension": false,
        "units": "m"
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 28,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 29,
        "isExtension": false
      },
      {
        "name": "id_or_mac",
        "type": "uint8_t[20]",
        "baseType": "uint8_t",
        "arrayLength": 20,
        "elementSize": 1,
        "byteLength": 20,
        "offset": 30,
        "isExtension": false
      },
      {
        "name": "operator_location_type",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 50,
        "isExtension": false,
        "enumName": "MAV_ODID_OPERATOR_LOCATION_TYPE"
      },
      {
        "name": "classification_type",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 51,
        "isExtension": false,
        "enumName": "MAV_ODID_CLASSIFICATION_TYPE"
      },
      {
        "name": "category_eu",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 52,
        "isExtension": false,
        "enumName": "MAV_ODID_CATEGORY_EU"
      },
      {
        "name": "class_eu",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 53,
        "isExtension": false,
        "enumName": "MAV_ODID_CLASS_EU"
      }
    ]
  },
  {
    "id": 12905,
    "name": "OPEN_DRONE_ID_OPERATOR_ID",
    "dialect": "common",
    "crcExtra": 49,
    "baseLength": 43,
    "fullLength": 43,
    "fields": [
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 1,
        "isExtension": false
      },
      {
        "name": "id_or_mac",
        "type": "uint8_t[20]",
        "baseType": "uint8_t",
        "arrayLength": 20,
        "elementSize": 1,
        "byteLength": 20,
        "offset": 2,
        "isExtension": false
      },
      {
        "name": "operator_id_type",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 22,
        "isExtension": false,
        "enumName": "MAV_ODID_OPERATOR_ID_TYPE"
      },
      {
        "name": "operator_id",
        "type": "char[20]",
        "baseType": "char",
        "arrayLength": 20,
        "elementSize": 1,
        "byteLength": 20,
        "offset": 23,
        "isExtension": false
      }
    ]
  },
  {
    "id": 12915,
    "name": "OPEN_DRONE_ID_MESSAGE_PACK",
    "dialect": "common",
    "crcExtra": 94,
    "baseLength": 249,
    "fullLength": 249,
    "fields": [
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 1,
        "isExtension": false
      },
      {
        "name": "id_or_mac",
        "type": "uint8_t[20]",
        "baseType": "uint8_t",
        "arrayLength": 20,
        "elementSize": 1,
        "byteLength": 20,
        "offset": 2,
        "isExtension": false
      },
      {
        "name": "single_message_size",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 22,
        "isExtension": false,
        "units": "bytes"
      },
      {
        "name": "msg_pack_size",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 23,
        "isExtension": false
      },
      {
        "name": "messages",
        "type": "uint8_t[225]",
        "baseType": "uint8_t",
        "arrayLength": 225,
        "elementSize": 1,
        "byteLength": 225,
        "offset": 24,
        "isExtension": false
      }
    ]
  },
  {
    "id": 12918,
    "name": "OPEN_DRONE_ID_ARM_STATUS",
    "dialect": "common",
    "crcExtra": 139,
    "baseLength": 51,
    "fullLength": 51,
    "fields": [
      {
        "name": "status",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 0,
        "isExtension": false,
        "enumName": "MAV_ODID_ARM_STATUS"
      },
      {
        "name": "error",
        "type": "char[50]",
        "baseType": "char",
        "arrayLength": 50,
        "elementSize": 1,
        "byteLength": 50,
        "offset": 1,
        "isExtension": false
      }
    ]
  },
  {
    "id": 12919,
    "name": "OPEN_DRONE_ID_SYSTEM_UPDATE",
    "dialect": "common",
    "crcExtra": 7,
    "baseLength": 18,
    "fullLength": 18,
    "fields": [
      {
        "name": "operator_latitude",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "degE7",
        "invalid": "0"
      },
      {
        "name": "operator_longitude",
        "type": "int32_t",
        "baseType": "int32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "degE7",
        "invalid": "0"
      },
      {
        "name": "operator_altitude_geo",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "m",
        "invalid": "-1000"
      },
      {
        "name": "timestamp",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "s"
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 16,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 17,
        "isExtension": false
      }
    ]
  },
  {
    "id": 12920,
    "name": "HYGROMETER_SENSOR",
    "dialect": "common",
    "crcExtra": 20,
    "baseLength": 5,
    "fullLength": 5,
    "fields": [
      {
        "name": "temperature",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 0,
        "isExtension": false,
        "units": "cdegC"
      },
      {
        "name": "humidity",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 2,
        "isExtension": false,
        "units": "c%"
      },
      {
        "name": "id",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 4,
        "isExtension": false
      }
    ]
  },
  {
    "id": 42000,
    "name": "ICAROUS_HEARTBEAT",
    "dialect": "icarous",
    "crcExtra": 227,
    "baseLength": 1,
    "fullLength": 1,
    "fields": [
      {
        "name": "status",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 0,
        "isExtension": false,
        "enumName": "ICAROUS_FMS_STATE"
      }
    ]
  },
  {
    "id": 42001,
    "name": "ICAROUS_KINEMATIC_BANDS",
    "dialect": "icarous",
    "crcExtra": 239,
    "baseLength": 46,
    "fullLength": 46,
    "fields": [
      {
        "name": "min1",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "deg"
      },
      {
        "name": "max1",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "deg"
      },
      {
        "name": "min2",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false,
        "units": "deg"
      },
      {
        "name": "max2",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 12,
        "isExtension": false,
        "units": "deg"
      },
      {
        "name": "min3",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 16,
        "isExtension": false,
        "units": "deg"
      },
      {
        "name": "max3",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 20,
        "isExtension": false,
        "units": "deg"
      },
      {
        "name": "min4",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 24,
        "isExtension": false,
        "units": "deg"
      },
      {
        "name": "max4",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 28,
        "isExtension": false,
        "units": "deg"
      },
      {
        "name": "min5",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 32,
        "isExtension": false,
        "units": "deg"
      },
      {
        "name": "max5",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 36,
        "isExtension": false,
        "units": "deg"
      },
      {
        "name": "numBands",
        "type": "int8_t",
        "baseType": "int8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 40,
        "isExtension": false
      },
      {
        "name": "type1",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 41,
        "isExtension": false,
        "enumName": "ICAROUS_TRACK_BAND_TYPES"
      },
      {
        "name": "type2",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 42,
        "isExtension": false,
        "enumName": "ICAROUS_TRACK_BAND_TYPES"
      },
      {
        "name": "type3",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 43,
        "isExtension": false,
        "enumName": "ICAROUS_TRACK_BAND_TYPES"
      },
      {
        "name": "type4",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 44,
        "isExtension": false,
        "enumName": "ICAROUS_TRACK_BAND_TYPES"
      },
      {
        "name": "type5",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 45,
        "isExtension": false,
        "enumName": "ICAROUS_TRACK_BAND_TYPES"
      }
    ]
  },
  {
    "id": 50001,
    "name": "CUBEPILOT_RAW_RC",
    "dialect": "cubepilot",
    "crcExtra": 246,
    "baseLength": 32,
    "fullLength": 32,
    "fields": [
      {
        "name": "rc_raw",
        "type": "uint8_t[32]",
        "baseType": "uint8_t",
        "arrayLength": 32,
        "elementSize": 1,
        "byteLength": 32,
        "offset": 0,
        "isExtension": false
      }
    ]
  },
  {
    "id": 50002,
    "name": "HERELINK_VIDEO_STREAM_INFORMATION",
    "dialect": "cubepilot",
    "crcExtra": 181,
    "baseLength": 246,
    "fullLength": 246,
    "fields": [
      {
        "name": "framerate",
        "type": "float",
        "baseType": "float",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "Hz"
      },
      {
        "name": "bitrate",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false,
        "units": "bits/s"
      },
      {
        "name": "resolution_h",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 8,
        "isExtension": false,
        "units": "pix"
      },
      {
        "name": "resolution_v",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 10,
        "isExtension": false,
        "units": "pix"
      },
      {
        "name": "rotation",
        "type": "uint16_t",
        "baseType": "uint16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 12,
        "isExtension": false,
        "units": "deg"
      },
      {
        "name": "camera_id",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 14,
        "isExtension": false
      },
      {
        "name": "status",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 15,
        "isExtension": false
      },
      {
        "name": "uri",
        "type": "char[230]",
        "baseType": "char",
        "arrayLength": 230,
        "elementSize": 1,
        "byteLength": 230,
        "offset": 16,
        "isExtension": false
      }
    ]
  },
  {
    "id": 50003,
    "name": "HERELINK_TELEM",
    "dialect": "cubepilot",
    "crcExtra": 62,
    "baseLength": 19,
    "fullLength": 19,
    "fields": [
      {
        "name": "rf_freq",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "link_bw",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false
      },
      {
        "name": "link_rate",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 8,
        "isExtension": false
      },
      {
        "name": "snr",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 12,
        "isExtension": false
      },
      {
        "name": "cpu_temp",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 14,
        "isExtension": false
      },
      {
        "name": "board_temp",
        "type": "int16_t",
        "baseType": "int16_t",
        "arrayLength": 0,
        "elementSize": 2,
        "byteLength": 2,
        "offset": 16,
        "isExtension": false
      },
      {
        "name": "rssi",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 18,
        "isExtension": false
      }
    ]
  },
  {
    "id": 50004,
    "name": "CUBEPILOT_FIRMWARE_UPDATE_START",
    "dialect": "cubepilot",
    "crcExtra": 240,
    "baseLength": 10,
    "fullLength": 10,
    "fields": [
      {
        "name": "size",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "bytes"
      },
      {
        "name": "crc",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 4,
        "isExtension": false
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 8,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 9,
        "isExtension": false
      }
    ]
  },
  {
    "id": 50005,
    "name": "CUBEPILOT_FIRMWARE_UPDATE_RESP",
    "dialect": "cubepilot",
    "crcExtra": 152,
    "baseLength": 6,
    "fullLength": 6,
    "fields": [
      {
        "name": "offset",
        "type": "uint32_t",
        "baseType": "uint32_t",
        "arrayLength": 0,
        "elementSize": 4,
        "byteLength": 4,
        "offset": 0,
        "isExtension": false,
        "units": "bytes"
      },
      {
        "name": "target_system",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 4,
        "isExtension": false
      },
      {
        "name": "target_component",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 5,
        "isExtension": false
      }
    ]
  },
  {
    "id": 52000,
    "name": "AIRLINK_AUTH",
    "dialect": "csAirLink",
    "crcExtra": 13,
    "baseLength": 100,
    "fullLength": 100,
    "fields": [
      {
        "name": "login",
        "type": "char[50]",
        "baseType": "char",
        "arrayLength": 50,
        "elementSize": 1,
        "byteLength": 50,
        "offset": 0,
        "isExtension": false
      },
      {
        "name": "password",
        "type": "char[50]",
        "baseType": "char",
        "arrayLength": 50,
        "elementSize": 1,
        "byteLength": 50,
        "offset": 50,
        "isExtension": false
      }
    ]
  },
  {
    "id": 52001,
    "name": "AIRLINK_AUTH_RESPONSE",
    "dialect": "csAirLink",
    "crcExtra": 239,
    "baseLength": 1,
    "fullLength": 1,
    "fields": [
      {
        "name": "resp_type",
        "type": "uint8_t",
        "baseType": "uint8_t",
        "arrayLength": 0,
        "elementSize": 1,
        "byteLength": 1,
        "offset": 0,
        "isExtension": false,
        "enumName": "AIRLINK_AUTH_RESPONSE_TYPE"
      }
    ]
  }
] as const;

export const GENERATED_ENUMS = {
  "ACCELCAL_VEHICLE_POS": {
    "ACCELCAL_VEHICLE_POS_LEVEL": 1,
    "ACCELCAL_VEHICLE_POS_LEFT": 2,
    "ACCELCAL_VEHICLE_POS_RIGHT": 3,
    "ACCELCAL_VEHICLE_POS_NOSEDOWN": 4,
    "ACCELCAL_VEHICLE_POS_NOSEUP": 5,
    "ACCELCAL_VEHICLE_POS_BACK": 6,
    "ACCELCAL_VEHICLE_POS_SUCCESS": 16777215,
    "ACCELCAL_VEHICLE_POS_FAILED": 16777216
  },
  "ACTUATOR_CONFIGURATION": {
    "ACTUATOR_CONFIGURATION_NONE": 0,
    "ACTUATOR_CONFIGURATION_BEEP": 1,
    "ACTUATOR_CONFIGURATION_3D_MODE_ON": 2,
    "ACTUATOR_CONFIGURATION_3D_MODE_OFF": 3,
    "ACTUATOR_CONFIGURATION_SPIN_DIRECTION1": 4,
    "ACTUATOR_CONFIGURATION_SPIN_DIRECTION2": 5
  },
  "ACTUATOR_OUTPUT_FUNCTION": {
    "ACTUATOR_OUTPUT_FUNCTION_NONE": 0,
    "ACTUATOR_OUTPUT_FUNCTION_MOTOR1": 1,
    "ACTUATOR_OUTPUT_FUNCTION_MOTOR2": 2,
    "ACTUATOR_OUTPUT_FUNCTION_MOTOR3": 3,
    "ACTUATOR_OUTPUT_FUNCTION_MOTOR4": 4,
    "ACTUATOR_OUTPUT_FUNCTION_MOTOR5": 5,
    "ACTUATOR_OUTPUT_FUNCTION_MOTOR6": 6,
    "ACTUATOR_OUTPUT_FUNCTION_MOTOR7": 7,
    "ACTUATOR_OUTPUT_FUNCTION_MOTOR8": 8,
    "ACTUATOR_OUTPUT_FUNCTION_MOTOR9": 9,
    "ACTUATOR_OUTPUT_FUNCTION_MOTOR10": 10,
    "ACTUATOR_OUTPUT_FUNCTION_MOTOR11": 11,
    "ACTUATOR_OUTPUT_FUNCTION_MOTOR12": 12,
    "ACTUATOR_OUTPUT_FUNCTION_MOTOR13": 13,
    "ACTUATOR_OUTPUT_FUNCTION_MOTOR14": 14,
    "ACTUATOR_OUTPUT_FUNCTION_MOTOR15": 15,
    "ACTUATOR_OUTPUT_FUNCTION_MOTOR16": 16,
    "ACTUATOR_OUTPUT_FUNCTION_SERVO1": 33,
    "ACTUATOR_OUTPUT_FUNCTION_SERVO2": 34,
    "ACTUATOR_OUTPUT_FUNCTION_SERVO3": 35,
    "ACTUATOR_OUTPUT_FUNCTION_SERVO4": 36,
    "ACTUATOR_OUTPUT_FUNCTION_SERVO5": 37,
    "ACTUATOR_OUTPUT_FUNCTION_SERVO6": 38,
    "ACTUATOR_OUTPUT_FUNCTION_SERVO7": 39,
    "ACTUATOR_OUTPUT_FUNCTION_SERVO8": 40,
    "ACTUATOR_OUTPUT_FUNCTION_SERVO9": 41,
    "ACTUATOR_OUTPUT_FUNCTION_SERVO10": 42,
    "ACTUATOR_OUTPUT_FUNCTION_SERVO11": 43,
    "ACTUATOR_OUTPUT_FUNCTION_SERVO12": 44,
    "ACTUATOR_OUTPUT_FUNCTION_SERVO13": 45,
    "ACTUATOR_OUTPUT_FUNCTION_SERVO14": 46,
    "ACTUATOR_OUTPUT_FUNCTION_SERVO15": 47,
    "ACTUATOR_OUTPUT_FUNCTION_SERVO16": 48
  },
  "ADSB_ALTITUDE_TYPE": {
    "ADSB_ALTITUDE_TYPE_PRESSURE_QNH": 0,
    "ADSB_ALTITUDE_TYPE_GEOMETRIC": 1
  },
  "ADSB_EMITTER_TYPE": {
    "ADSB_EMITTER_TYPE_NO_INFO": 0,
    "ADSB_EMITTER_TYPE_LIGHT": 1,
    "ADSB_EMITTER_TYPE_SMALL": 2,
    "ADSB_EMITTER_TYPE_LARGE": 3,
    "ADSB_EMITTER_TYPE_HIGH_VORTEX_LARGE": 4,
    "ADSB_EMITTER_TYPE_HEAVY": 5,
    "ADSB_EMITTER_TYPE_HIGHLY_MANUV": 6,
    "ADSB_EMITTER_TYPE_ROTOCRAFT": 7,
    "ADSB_EMITTER_TYPE_UNASSIGNED": 8,
    "ADSB_EMITTER_TYPE_GLIDER": 9,
    "ADSB_EMITTER_TYPE_LIGHTER_AIR": 10,
    "ADSB_EMITTER_TYPE_PARACHUTE": 11,
    "ADSB_EMITTER_TYPE_ULTRA_LIGHT": 12,
    "ADSB_EMITTER_TYPE_UNASSIGNED2": 13,
    "ADSB_EMITTER_TYPE_UAV": 14,
    "ADSB_EMITTER_TYPE_SPACE": 15,
    "ADSB_EMITTER_TYPE_UNASSGINED3": 16,
    "ADSB_EMITTER_TYPE_EMERGENCY_SURFACE": 17,
    "ADSB_EMITTER_TYPE_SERVICE_SURFACE": 18,
    "ADSB_EMITTER_TYPE_POINT_OBSTACLE": 19
  },
  "ADSB_FLAGS": {
    "ADSB_FLAGS_VALID_COORDS": 1,
    "ADSB_FLAGS_VALID_ALTITUDE": 2,
    "ADSB_FLAGS_VALID_HEADING": 4,
    "ADSB_FLAGS_VALID_VELOCITY": 8,
    "ADSB_FLAGS_VALID_CALLSIGN": 16,
    "ADSB_FLAGS_VALID_SQUAWK": 32,
    "ADSB_FLAGS_SIMULATED": 64,
    "ADSB_FLAGS_VERTICAL_VELOCITY_VALID": 128,
    "ADSB_FLAGS_BARO_VALID": 256,
    "ADSB_FLAGS_SOURCE_UAT": 32768
  },
  "AIRLINK_AUTH_RESPONSE_TYPE": {
    "AIRLINK_ERROR_LOGIN_OR_PASS": 0,
    "AIRLINK_AUTH_OK": 1
  },
  "AIRSPEED_SENSOR_FLAGS": {
    "AIRSPEED_SENSOR_UNHEALTHY": 1,
    "AIRSPEED_SENSOR_USING": 2
  },
  "AIS_FLAGS": {
    "AIS_FLAGS_POSITION_ACCURACY": 1,
    "AIS_FLAGS_VALID_COG": 2,
    "AIS_FLAGS_VALID_VELOCITY": 4,
    "AIS_FLAGS_HIGH_VELOCITY": 8,
    "AIS_FLAGS_VALID_TURN_RATE": 16,
    "AIS_FLAGS_TURN_RATE_SIGN_ONLY": 32,
    "AIS_FLAGS_VALID_DIMENSIONS": 64,
    "AIS_FLAGS_LARGE_BOW_DIMENSION": 128,
    "AIS_FLAGS_LARGE_STERN_DIMENSION": 256,
    "AIS_FLAGS_LARGE_PORT_DIMENSION": 512,
    "AIS_FLAGS_LARGE_STARBOARD_DIMENSION": 1024,
    "AIS_FLAGS_VALID_CALLSIGN": 2048,
    "AIS_FLAGS_VALID_NAME": 4096
  },
  "AIS_NAV_STATUS": {
    "AIS_NAV_STATUS_UNDER_WAY": 0,
    "AIS_NAV_STATUS_ANCHORED": 1,
    "AIS_NAV_STATUS_UN_COMMANDED": 2,
    "AIS_NAV_STATUS_RESTRICTED_MANOEUVERABILITY": 3,
    "AIS_NAV_STATUS_DRAUGHT_CONSTRAINED": 4,
    "AIS_NAV_STATUS_MOORED": 5,
    "AIS_NAV_STATUS_AGROUND": 6,
    "AIS_NAV_STATUS_FISHING": 7,
    "AIS_NAV_STATUS_SAILING": 8,
    "AIS_NAV_STATUS_RESERVED_HSC": 9,
    "AIS_NAV_STATUS_RESERVED_WIG": 10,
    "AIS_NAV_STATUS_RESERVED_1": 11,
    "AIS_NAV_STATUS_RESERVED_2": 12,
    "AIS_NAV_STATUS_RESERVED_3": 13,
    "AIS_NAV_STATUS_AIS_SART": 14,
    "AIS_NAV_STATUS_UNKNOWN": 15
  },
  "AIS_TYPE": {
    "AIS_TYPE_UNKNOWN": 0,
    "AIS_TYPE_RESERVED_1": 1,
    "AIS_TYPE_RESERVED_2": 2,
    "AIS_TYPE_RESERVED_3": 3,
    "AIS_TYPE_RESERVED_4": 4,
    "AIS_TYPE_RESERVED_5": 5,
    "AIS_TYPE_RESERVED_6": 6,
    "AIS_TYPE_RESERVED_7": 7,
    "AIS_TYPE_RESERVED_8": 8,
    "AIS_TYPE_RESERVED_9": 9,
    "AIS_TYPE_RESERVED_10": 10,
    "AIS_TYPE_RESERVED_11": 11,
    "AIS_TYPE_RESERVED_12": 12,
    "AIS_TYPE_RESERVED_13": 13,
    "AIS_TYPE_RESERVED_14": 14,
    "AIS_TYPE_RESERVED_15": 15,
    "AIS_TYPE_RESERVED_16": 16,
    "AIS_TYPE_RESERVED_17": 17,
    "AIS_TYPE_RESERVED_18": 18,
    "AIS_TYPE_RESERVED_19": 19,
    "AIS_TYPE_WIG": 20,
    "AIS_TYPE_WIG_HAZARDOUS_A": 21,
    "AIS_TYPE_WIG_HAZARDOUS_B": 22,
    "AIS_TYPE_WIG_HAZARDOUS_C": 23,
    "AIS_TYPE_WIG_HAZARDOUS_D": 24,
    "AIS_TYPE_WIG_RESERVED_1": 25,
    "AIS_TYPE_WIG_RESERVED_2": 26,
    "AIS_TYPE_WIG_RESERVED_3": 27,
    "AIS_TYPE_WIG_RESERVED_4": 28,
    "AIS_TYPE_WIG_RESERVED_5": 29,
    "AIS_TYPE_FISHING": 30,
    "AIS_TYPE_TOWING": 31,
    "AIS_TYPE_TOWING_LARGE": 32,
    "AIS_TYPE_DREDGING": 33,
    "AIS_TYPE_DIVING": 34,
    "AIS_TYPE_MILITARY": 35,
    "AIS_TYPE_SAILING": 36,
    "AIS_TYPE_PLEASURE": 37,
    "AIS_TYPE_RESERVED_20": 38,
    "AIS_TYPE_RESERVED_21": 39,
    "AIS_TYPE_HSC": 40,
    "AIS_TYPE_HSC_HAZARDOUS_A": 41,
    "AIS_TYPE_HSC_HAZARDOUS_B": 42,
    "AIS_TYPE_HSC_HAZARDOUS_C": 43,
    "AIS_TYPE_HSC_HAZARDOUS_D": 44,
    "AIS_TYPE_HSC_RESERVED_1": 45,
    "AIS_TYPE_HSC_RESERVED_2": 46,
    "AIS_TYPE_HSC_RESERVED_3": 47,
    "AIS_TYPE_HSC_RESERVED_4": 48,
    "AIS_TYPE_HSC_UNKNOWN": 49,
    "AIS_TYPE_PILOT": 50,
    "AIS_TYPE_SAR": 51,
    "AIS_TYPE_TUG": 52,
    "AIS_TYPE_PORT_TENDER": 53,
    "AIS_TYPE_ANTI_POLLUTION": 54,
    "AIS_TYPE_LAW_ENFORCEMENT": 55,
    "AIS_TYPE_SPARE_LOCAL_1": 56,
    "AIS_TYPE_SPARE_LOCAL_2": 57,
    "AIS_TYPE_MEDICAL_TRANSPORT": 58,
    "AIS_TYPE_NONECOMBATANT": 59,
    "AIS_TYPE_PASSENGER": 60,
    "AIS_TYPE_PASSENGER_HAZARDOUS_A": 61,
    "AIS_TYPE_PASSENGER_HAZARDOUS_B": 62,
    "AIS_TYPE_PASSENGER_HAZARDOUS_C": 63,
    "AIS_TYPE_PASSENGER_HAZARDOUS_D": 64,
    "AIS_TYPE_PASSENGER_RESERVED_1": 65,
    "AIS_TYPE_PASSENGER_RESERVED_2": 66,
    "AIS_TYPE_PASSENGER_RESERVED_3": 67,
    "AIS_TYPE_PASSENGER_RESERVED_4": 68,
    "AIS_TYPE_PASSENGER_UNKNOWN": 69,
    "AIS_TYPE_CARGO": 70,
    "AIS_TYPE_CARGO_HAZARDOUS_A": 71,
    "AIS_TYPE_CARGO_HAZARDOUS_B": 72,
    "AIS_TYPE_CARGO_HAZARDOUS_C": 73,
    "AIS_TYPE_CARGO_HAZARDOUS_D": 74,
    "AIS_TYPE_CARGO_RESERVED_1": 75,
    "AIS_TYPE_CARGO_RESERVED_2": 76,
    "AIS_TYPE_CARGO_RESERVED_3": 77,
    "AIS_TYPE_CARGO_RESERVED_4": 78,
    "AIS_TYPE_CARGO_UNKNOWN": 79,
    "AIS_TYPE_TANKER": 80,
    "AIS_TYPE_TANKER_HAZARDOUS_A": 81,
    "AIS_TYPE_TANKER_HAZARDOUS_B": 82,
    "AIS_TYPE_TANKER_HAZARDOUS_C": 83,
    "AIS_TYPE_TANKER_HAZARDOUS_D": 84,
    "AIS_TYPE_TANKER_RESERVED_1": 85,
    "AIS_TYPE_TANKER_RESERVED_2": 86,
    "AIS_TYPE_TANKER_RESERVED_3": 87,
    "AIS_TYPE_TANKER_RESERVED_4": 88,
    "AIS_TYPE_TANKER_UNKNOWN": 89,
    "AIS_TYPE_OTHER": 90,
    "AIS_TYPE_OTHER_HAZARDOUS_A": 91,
    "AIS_TYPE_OTHER_HAZARDOUS_B": 92,
    "AIS_TYPE_OTHER_HAZARDOUS_C": 93,
    "AIS_TYPE_OTHER_HAZARDOUS_D": 94,
    "AIS_TYPE_OTHER_RESERVED_1": 95,
    "AIS_TYPE_OTHER_RESERVED_2": 96,
    "AIS_TYPE_OTHER_RESERVED_3": 97,
    "AIS_TYPE_OTHER_RESERVED_4": 98,
    "AIS_TYPE_OTHER_UNKNOWN": 99
  },
  "ATTITUDE_TARGET_TYPEMASK": {
    "ATTITUDE_TARGET_TYPEMASK_BODY_ROLL_RATE_IGNORE": 1,
    "ATTITUDE_TARGET_TYPEMASK_BODY_PITCH_RATE_IGNORE": 2,
    "ATTITUDE_TARGET_TYPEMASK_BODY_YAW_RATE_IGNORE": 4,
    "ATTITUDE_TARGET_TYPEMASK_THRUST_BODY_SET": 32,
    "ATTITUDE_TARGET_TYPEMASK_THROTTLE_IGNORE": 64,
    "ATTITUDE_TARGET_TYPEMASK_ATTITUDE_IGNORE": 128
  },
  "AUTOTUNE_AXIS": {
    "AUTOTUNE_AXIS_ROLL": 1,
    "AUTOTUNE_AXIS_PITCH": 2,
    "AUTOTUNE_AXIS_YAW": 4
  },
  "CAMERA_CAP_FLAGS": {
    "CAMERA_CAP_FLAGS_CAPTURE_VIDEO": 1,
    "CAMERA_CAP_FLAGS_CAPTURE_IMAGE": 2,
    "CAMERA_CAP_FLAGS_HAS_MODES": 4,
    "CAMERA_CAP_FLAGS_CAN_CAPTURE_IMAGE_IN_VIDEO_MODE": 8,
    "CAMERA_CAP_FLAGS_CAN_CAPTURE_VIDEO_IN_IMAGE_MODE": 16,
    "CAMERA_CAP_FLAGS_HAS_IMAGE_SURVEY_MODE": 32,
    "CAMERA_CAP_FLAGS_HAS_BASIC_ZOOM": 64,
    "CAMERA_CAP_FLAGS_HAS_BASIC_FOCUS": 128,
    "CAMERA_CAP_FLAGS_HAS_VIDEO_STREAM": 256,
    "CAMERA_CAP_FLAGS_HAS_TRACKING_POINT": 512,
    "CAMERA_CAP_FLAGS_HAS_TRACKING_RECTANGLE": 1024,
    "CAMERA_CAP_FLAGS_HAS_TRACKING_GEO_STATUS": 2048,
    "CAMERA_CAP_FLAGS_HAS_THERMAL_RANGE": 4096,
    "CAMERA_CAP_FLAGS_HAS_MTI": 8192
  },
  "CAMERA_FEEDBACK_FLAGS": {
    "CAMERA_FEEDBACK_PHOTO": 0,
    "CAMERA_FEEDBACK_VIDEO": 1,
    "CAMERA_FEEDBACK_BADEXPOSURE": 2,
    "CAMERA_FEEDBACK_CLOSEDLOOP": 3,
    "CAMERA_FEEDBACK_OPENLOOP": 4
  },
  "CAMERA_MODE": {
    "CAMERA_MODE_IMAGE": 0,
    "CAMERA_MODE_VIDEO": 1,
    "CAMERA_MODE_IMAGE_SURVEY": 2
  },
  "CAMERA_SOURCE": {
    "CAMERA_SOURCE_DEFAULT": 0,
    "CAMERA_SOURCE_RGB": 1,
    "CAMERA_SOURCE_IR": 2,
    "CAMERA_SOURCE_NDVI": 3
  },
  "CAMERA_STATUS_TYPES": {
    "CAMERA_STATUS_TYPE_HEARTBEAT": 0,
    "CAMERA_STATUS_TYPE_TRIGGER": 1,
    "CAMERA_STATUS_TYPE_DISCONNECT": 2,
    "CAMERA_STATUS_TYPE_ERROR": 3,
    "CAMERA_STATUS_TYPE_LOWBATT": 4,
    "CAMERA_STATUS_TYPE_LOWSTORE": 5,
    "CAMERA_STATUS_TYPE_LOWSTOREV": 6
  },
  "CAMERA_TRACKING_MODE": {
    "CAMERA_TRACKING_MODE_NONE": 0,
    "CAMERA_TRACKING_MODE_POINT": 1,
    "CAMERA_TRACKING_MODE_RECTANGLE": 2
  },
  "CAMERA_TRACKING_STATUS_FLAGS": {
    "CAMERA_TRACKING_STATUS_FLAGS_IDLE": 0,
    "CAMERA_TRACKING_STATUS_FLAGS_ACTIVE": 1,
    "CAMERA_TRACKING_STATUS_FLAGS_ERROR": 2,
    "CAMERA_TRACKING_STATUS_FLAGS_MTI": 4,
    "CAMERA_TRACKING_STATUS_FLAGS_COASTING": 8
  },
  "CAMERA_TRACKING_TARGET_DATA": {
    "CAMERA_TRACKING_TARGET_DATA_EMBEDDED": 1,
    "CAMERA_TRACKING_TARGET_DATA_RENDERED": 2,
    "CAMERA_TRACKING_TARGET_DATA_IN_STATUS": 4
  },
  "CAMERA_ZOOM_TYPE": {
    "ZOOM_TYPE_STEP": 0,
    "ZOOM_TYPE_CONTINUOUS": 1,
    "ZOOM_TYPE_RANGE": 2,
    "ZOOM_TYPE_FOCAL_LENGTH": 3,
    "ZOOM_TYPE_HORIZONTAL_FOV": 4
  },
  "CAN_FILTER_OP": {
    "CAN_FILTER_REPLACE": 0,
    "CAN_FILTER_ADD": 1,
    "CAN_FILTER_REMOVE": 2
  },
  "CELLULAR_CONFIG_RESPONSE": {
    "CELLULAR_CONFIG_RESPONSE_ACCEPTED": 0,
    "CELLULAR_CONFIG_RESPONSE_APN_ERROR": 1,
    "CELLULAR_CONFIG_RESPONSE_PIN_ERROR": 2,
    "CELLULAR_CONFIG_RESPONSE_REJECTED": 3,
    "CELLULAR_CONFIG_BLOCKED_PUK_REQUIRED": 4
  },
  "CELLULAR_NETWORK_FAILED_REASON": {
    "CELLULAR_NETWORK_FAILED_REASON_NONE": 0,
    "CELLULAR_NETWORK_FAILED_REASON_UNKNOWN": 1,
    "CELLULAR_NETWORK_FAILED_REASON_SIM_MISSING": 2,
    "CELLULAR_NETWORK_FAILED_REASON_SIM_ERROR": 3
  },
  "CELLULAR_NETWORK_RADIO_TYPE": {
    "CELLULAR_NETWORK_RADIO_TYPE_NONE": 0,
    "CELLULAR_NETWORK_RADIO_TYPE_GSM": 1,
    "CELLULAR_NETWORK_RADIO_TYPE_CDMA": 2,
    "CELLULAR_NETWORK_RADIO_TYPE_WCDMA": 3,
    "CELLULAR_NETWORK_RADIO_TYPE_LTE": 4
  },
  "CELLULAR_STATUS_FLAG": {
    "CELLULAR_STATUS_FLAG_UNKNOWN": 0,
    "CELLULAR_STATUS_FLAG_FAILED": 1,
    "CELLULAR_STATUS_FLAG_INITIALIZING": 2,
    "CELLULAR_STATUS_FLAG_LOCKED": 3,
    "CELLULAR_STATUS_FLAG_DISABLED": 4,
    "CELLULAR_STATUS_FLAG_DISABLING": 5,
    "CELLULAR_STATUS_FLAG_ENABLING": 6,
    "CELLULAR_STATUS_FLAG_ENABLED": 7,
    "CELLULAR_STATUS_FLAG_SEARCHING": 8,
    "CELLULAR_STATUS_FLAG_REGISTERED": 9,
    "CELLULAR_STATUS_FLAG_DISCONNECTING": 10,
    "CELLULAR_STATUS_FLAG_CONNECTING": 11,
    "CELLULAR_STATUS_FLAG_CONNECTED": 12
  },
  "COMP_METADATA_TYPE": {
    "COMP_METADATA_TYPE_GENERAL": 0,
    "COMP_METADATA_TYPE_PARAMETER": 1,
    "COMP_METADATA_TYPE_COMMANDS": 2,
    "COMP_METADATA_TYPE_PERIPHERALS": 3,
    "COMP_METADATA_TYPE_EVENTS": 4,
    "COMP_METADATA_TYPE_ACTUATORS": 5
  },
  "COMPUTER_STATUS_FLAGS": {
    "COMPUTER_STATUS_FLAGS_UNDER_VOLTAGE": 1,
    "COMPUTER_STATUS_FLAGS_CPU_THROTTLE": 2,
    "COMPUTER_STATUS_FLAGS_THERMAL_THROTTLE": 4,
    "COMPUTER_STATUS_FLAGS_DISK_FULL": 8
  },
  "COPTER_MODE": {
    "COPTER_MODE_STABILIZE": 0,
    "COPTER_MODE_ACRO": 1,
    "COPTER_MODE_ALT_HOLD": 2,
    "COPTER_MODE_AUTO": 3,
    "COPTER_MODE_GUIDED": 4,
    "COPTER_MODE_LOITER": 5,
    "COPTER_MODE_RTL": 6,
    "COPTER_MODE_CIRCLE": 7,
    "COPTER_MODE_LAND": 9,
    "COPTER_MODE_DRIFT": 11,
    "COPTER_MODE_SPORT": 13,
    "COPTER_MODE_FLIP": 14,
    "COPTER_MODE_AUTOTUNE": 15,
    "COPTER_MODE_POSHOLD": 16,
    "COPTER_MODE_BRAKE": 17,
    "COPTER_MODE_THROW": 18,
    "COPTER_MODE_AVOID_ADSB": 19,
    "COPTER_MODE_GUIDED_NOGPS": 20,
    "COPTER_MODE_SMART_RTL": 21,
    "COPTER_MODE_FLOWHOLD": 22,
    "COPTER_MODE_FOLLOW": 23,
    "COPTER_MODE_ZIGZAG": 24,
    "COPTER_MODE_SYSTEMID": 25,
    "COPTER_MODE_AUTOROTATE": 26,
    "COPTER_MODE_AUTO_RTL": 27,
    "COPTER_MODE_TURTLE": 28
  },
  "DEEPSTALL_STAGE": {
    "DEEPSTALL_STAGE_FLY_TO_LANDING": 0,
    "DEEPSTALL_STAGE_ESTIMATE_WIND": 1,
    "DEEPSTALL_STAGE_WAIT_FOR_BREAKOUT": 2,
    "DEEPSTALL_STAGE_FLY_TO_ARC": 3,
    "DEEPSTALL_STAGE_ARC": 4,
    "DEEPSTALL_STAGE_APPROACH": 5,
    "DEEPSTALL_STAGE_LAND": 6
  },
  "DEVICE_OP_BUSTYPE": {
    "DEVICE_OP_BUSTYPE_I2C": 0,
    "DEVICE_OP_BUSTYPE_SPI": 1
  },
  "EKF_STATUS_FLAGS": {
    "EKF_ATTITUDE": 1,
    "EKF_VELOCITY_HORIZ": 2,
    "EKF_VELOCITY_VERT": 4,
    "EKF_POS_HORIZ_REL": 8,
    "EKF_POS_HORIZ_ABS": 16,
    "EKF_POS_VERT_ABS": 32,
    "EKF_POS_VERT_AGL": 64,
    "EKF_CONST_POS_MODE": 128,
    "EKF_PRED_POS_HORIZ_REL": 256,
    "EKF_PRED_POS_HORIZ_ABS": 512,
    "EKF_GPS_GLITCHING": 32768,
    "EKF_UNINITIALIZED": 1024
  },
  "ENGINE_CONTROL_OPTIONS": {
    "ENGINE_CONTROL_OPTIONS_ALLOW_START_WHILE_DISARMED": 1
  },
  "ESC_CONNECTION_TYPE": {
    "ESC_CONNECTION_TYPE_PPM": 0,
    "ESC_CONNECTION_TYPE_SERIAL": 1,
    "ESC_CONNECTION_TYPE_ONESHOT": 2,
    "ESC_CONNECTION_TYPE_I2C": 3,
    "ESC_CONNECTION_TYPE_CAN": 4,
    "ESC_CONNECTION_TYPE_DSHOT": 5
  },
  "ESC_FAILURE_FLAGS": {
    "ESC_FAILURE_OVER_CURRENT": 1,
    "ESC_FAILURE_OVER_VOLTAGE": 2,
    "ESC_FAILURE_OVER_TEMPERATURE": 4,
    "ESC_FAILURE_OVER_RPM": 8,
    "ESC_FAILURE_INCONSISTENT_CMD": 16,
    "ESC_FAILURE_MOTOR_STUCK": 32,
    "ESC_FAILURE_GENERIC": 64
  },
  "ESTIMATOR_STATUS_FLAGS": {
    "ESTIMATOR_ATTITUDE": 1,
    "ESTIMATOR_VELOCITY_HORIZ": 2,
    "ESTIMATOR_VELOCITY_VERT": 4,
    "ESTIMATOR_POS_HORIZ_REL": 8,
    "ESTIMATOR_POS_HORIZ_ABS": 16,
    "ESTIMATOR_POS_VERT_ABS": 32,
    "ESTIMATOR_POS_VERT_AGL": 64,
    "ESTIMATOR_CONST_POS_MODE": 128,
    "ESTIMATOR_PRED_POS_HORIZ_REL": 256,
    "ESTIMATOR_PRED_POS_HORIZ_ABS": 512,
    "ESTIMATOR_GPS_GLITCH": 1024,
    "ESTIMATOR_ACCEL_ERROR": 2048,
    "ESTIMATOR_UNINITIALIZED": 4096
  },
  "FAILURE_TYPE": {
    "FAILURE_TYPE_OK": 0,
    "FAILURE_TYPE_OFF": 1,
    "FAILURE_TYPE_STUCK": 2,
    "FAILURE_TYPE_GARBAGE": 3,
    "FAILURE_TYPE_WRONG": 4,
    "FAILURE_TYPE_SLOW": 5,
    "FAILURE_TYPE_DELAYED": 6,
    "FAILURE_TYPE_INTERMITTENT": 7,
    "FAILURE_TYPE_DRIFT": 8
  },
  "FAILURE_UNIT": {
    "FAILURE_UNIT_SENSOR_GYRO": 0,
    "FAILURE_UNIT_SENSOR_ACCEL": 1,
    "FAILURE_UNIT_SENSOR_MAG": 2,
    "FAILURE_UNIT_SENSOR_BARO": 3,
    "FAILURE_UNIT_SENSOR_GPS": 4,
    "FAILURE_UNIT_SENSOR_OPTICAL_FLOW": 5,
    "FAILURE_UNIT_SENSOR_VIO": 6,
    "FAILURE_UNIT_SENSOR_DISTANCE_SENSOR": 7,
    "FAILURE_UNIT_SENSOR_AIRSPEED": 8,
    "FAILURE_UNIT_SYSTEM_BATTERY": 100,
    "FAILURE_UNIT_SYSTEM_MOTOR": 101,
    "FAILURE_UNIT_SYSTEM_SERVO": 102,
    "FAILURE_UNIT_SYSTEM_AVOIDANCE": 103,
    "FAILURE_UNIT_SYSTEM_RC_SIGNAL": 104,
    "FAILURE_UNIT_SYSTEM_MAVLINK_SIGNAL": 105,
    "FAILURE_UNIT_SYSTEM_ESC": 106,
    "FAILURE_UNIT_SYSTEM_TRAFFIC_AVOIDANCE": 107,
    "FAILURE_UNIT_SYSTEM_WINCH": 108,
    "FAILURE_UNIT_DATALINK_LTE": 150,
    "FAILURE_UNIT_DATALINK_WIFI": 151,
    "FAILURE_UNIT_DATALINK_TELEM_RADIO": 152,
    "FAILURE_UNIT_BUS_CAN": 200,
    "FAILURE_UNIT_BUS_I2C": 201
  },
  "FENCE_BREACH": {
    "FENCE_BREACH_NONE": 0,
    "FENCE_BREACH_MINALT": 1,
    "FENCE_BREACH_MAXALT": 2,
    "FENCE_BREACH_BOUNDARY": 3
  },
  "FENCE_MITIGATE": {
    "FENCE_MITIGATE_UNKNOWN": 0,
    "FENCE_MITIGATE_NONE": 1,
    "FENCE_MITIGATE_VEL_LIMIT": 2
  },
  "FENCE_TYPE": {
    "FENCE_TYPE_ALT_MAX": 1,
    "FENCE_TYPE_CIRCLE": 2,
    "FENCE_TYPE_POLYGON": 4,
    "FENCE_TYPE_ALT_MIN": 8
  },
  "FIRMWARE_VERSION_TYPE": {
    "FIRMWARE_VERSION_TYPE_DEV": 0,
    "FIRMWARE_VERSION_TYPE_ALPHA": 64,
    "FIRMWARE_VERSION_TYPE_BETA": 128,
    "FIRMWARE_VERSION_TYPE_RC": 192,
    "FIRMWARE_VERSION_TYPE_OFFICIAL": 255
  },
  "FOLLOW_TARGET_CAP_FLAGS": {
    "FOLLOW_TARGET_CAP_FLAGS_POS": 1,
    "FOLLOW_TARGET_CAP_FLAGS_VEL": 2,
    "FOLLOW_TARGET_CAP_FLAGS_ACCEL": 4,
    "FOLLOW_TARGET_CAP_FLAGS_ATT_RATES": 8
  },
  "GIMBAL_AXIS": {
    "GIMBAL_AXIS_YAW": 0,
    "GIMBAL_AXIS_PITCH": 1,
    "GIMBAL_AXIS_ROLL": 2
  },
  "GIMBAL_AXIS_CALIBRATION_REQUIRED": {
    "GIMBAL_AXIS_CALIBRATION_REQUIRED_UNKNOWN": 0,
    "GIMBAL_AXIS_CALIBRATION_REQUIRED_TRUE": 1,
    "GIMBAL_AXIS_CALIBRATION_REQUIRED_FALSE": 2
  },
  "GIMBAL_AXIS_CALIBRATION_STATUS": {
    "GIMBAL_AXIS_CALIBRATION_STATUS_IN_PROGRESS": 0,
    "GIMBAL_AXIS_CALIBRATION_STATUS_SUCCEEDED": 1,
    "GIMBAL_AXIS_CALIBRATION_STATUS_FAILED": 2
  },
  "GIMBAL_DEVICE_CAP_FLAGS": {
    "GIMBAL_DEVICE_CAP_FLAGS_HAS_RETRACT": 1,
    "GIMBAL_DEVICE_CAP_FLAGS_HAS_NEUTRAL": 2,
    "GIMBAL_DEVICE_CAP_FLAGS_HAS_ROLL_AXIS": 4,
    "GIMBAL_DEVICE_CAP_FLAGS_HAS_ROLL_FOLLOW": 8,
    "GIMBAL_DEVICE_CAP_FLAGS_HAS_ROLL_LOCK": 16,
    "GIMBAL_DEVICE_CAP_FLAGS_HAS_PITCH_AXIS": 32,
    "GIMBAL_DEVICE_CAP_FLAGS_HAS_PITCH_FOLLOW": 64,
    "GIMBAL_DEVICE_CAP_FLAGS_HAS_PITCH_LOCK": 128,
    "GIMBAL_DEVICE_CAP_FLAGS_HAS_YAW_AXIS": 256,
    "GIMBAL_DEVICE_CAP_FLAGS_HAS_YAW_FOLLOW": 512,
    "GIMBAL_DEVICE_CAP_FLAGS_HAS_YAW_LOCK": 1024,
    "GIMBAL_DEVICE_CAP_FLAGS_SUPPORTS_INFINITE_YAW": 2048,
    "GIMBAL_DEVICE_CAP_FLAGS_SUPPORTS_YAW_IN_EARTH_FRAME": 4096,
    "GIMBAL_DEVICE_CAP_FLAGS_HAS_RC_INPUTS": 8192,
    "GIMBAL_DEVICE_CAP_FLAGS_CAN_POINT_LOCATION_LOCAL": 65536,
    "GIMBAL_DEVICE_CAP_FLAGS_CAN_POINT_LOCATION_GLOBAL": 131072
  },
  "GIMBAL_DEVICE_ERROR_FLAGS": {
    "GIMBAL_DEVICE_ERROR_FLAGS_AT_ROLL_LIMIT": 1,
    "GIMBAL_DEVICE_ERROR_FLAGS_AT_PITCH_LIMIT": 2,
    "GIMBAL_DEVICE_ERROR_FLAGS_AT_YAW_LIMIT": 4,
    "GIMBAL_DEVICE_ERROR_FLAGS_ENCODER_ERROR": 8,
    "GIMBAL_DEVICE_ERROR_FLAGS_POWER_ERROR": 16,
    "GIMBAL_DEVICE_ERROR_FLAGS_MOTOR_ERROR": 32,
    "GIMBAL_DEVICE_ERROR_FLAGS_SOFTWARE_ERROR": 64,
    "GIMBAL_DEVICE_ERROR_FLAGS_COMMS_ERROR": 128,
    "GIMBAL_DEVICE_ERROR_FLAGS_CALIBRATION_RUNNING": 256,
    "GIMBAL_DEVICE_ERROR_FLAGS_NO_MANAGER": 512
  },
  "GIMBAL_DEVICE_FLAGS": {
    "GIMBAL_DEVICE_FLAGS_RETRACT": 1,
    "GIMBAL_DEVICE_FLAGS_NEUTRAL": 2,
    "GIMBAL_DEVICE_FLAGS_ROLL_LOCK": 4,
    "GIMBAL_DEVICE_FLAGS_PITCH_LOCK": 8,
    "GIMBAL_DEVICE_FLAGS_YAW_LOCK": 16,
    "GIMBAL_DEVICE_FLAGS_YAW_IN_VEHICLE_FRAME": 32,
    "GIMBAL_DEVICE_FLAGS_YAW_IN_EARTH_FRAME": 64,
    "GIMBAL_DEVICE_FLAGS_ACCEPTS_YAW_IN_EARTH_FRAME": 128,
    "GIMBAL_DEVICE_FLAGS_RC_EXCLUSIVE": 256,
    "GIMBAL_DEVICE_FLAGS_RC_MIXED": 512
  },
  "GIMBAL_MANAGER_CAP_FLAGS": {
    "GIMBAL_MANAGER_CAP_FLAGS_HAS_RETRACT": 1,
    "GIMBAL_MANAGER_CAP_FLAGS_HAS_NEUTRAL": 2,
    "GIMBAL_MANAGER_CAP_FLAGS_HAS_ROLL_AXIS": 4,
    "GIMBAL_MANAGER_CAP_FLAGS_HAS_ROLL_FOLLOW": 8,
    "GIMBAL_MANAGER_CAP_FLAGS_HAS_ROLL_LOCK": 16,
    "GIMBAL_MANAGER_CAP_FLAGS_HAS_PITCH_AXIS": 32,
    "GIMBAL_MANAGER_CAP_FLAGS_HAS_PITCH_FOLLOW": 64,
    "GIMBAL_MANAGER_CAP_FLAGS_HAS_PITCH_LOCK": 128,
    "GIMBAL_MANAGER_CAP_FLAGS_HAS_YAW_AXIS": 256,
    "GIMBAL_MANAGER_CAP_FLAGS_HAS_YAW_FOLLOW": 512,
    "GIMBAL_MANAGER_CAP_FLAGS_HAS_YAW_LOCK": 1024,
    "GIMBAL_MANAGER_CAP_FLAGS_SUPPORTS_INFINITE_YAW": 2048,
    "GIMBAL_MANAGER_CAP_FLAGS_SUPPORTS_YAW_IN_EARTH_FRAME": 4096,
    "GIMBAL_MANAGER_CAP_FLAGS_HAS_RC_INPUTS": 8192,
    "GIMBAL_MANAGER_CAP_FLAGS_CAN_POINT_LOCATION_LOCAL": 65536,
    "GIMBAL_MANAGER_CAP_FLAGS_CAN_POINT_LOCATION_GLOBAL": 131072
  },
  "GIMBAL_MANAGER_FLAGS": {
    "GIMBAL_MANAGER_FLAGS_RETRACT": 1,
    "GIMBAL_MANAGER_FLAGS_NEUTRAL": 2,
    "GIMBAL_MANAGER_FLAGS_ROLL_LOCK": 4,
    "GIMBAL_MANAGER_FLAGS_PITCH_LOCK": 8,
    "GIMBAL_MANAGER_FLAGS_YAW_LOCK": 16,
    "GIMBAL_MANAGER_FLAGS_YAW_IN_VEHICLE_FRAME": 32,
    "GIMBAL_MANAGER_FLAGS_YAW_IN_EARTH_FRAME": 64,
    "GIMBAL_MANAGER_FLAGS_ACCEPTS_YAW_IN_EARTH_FRAME": 128,
    "GIMBAL_MANAGER_FLAGS_RC_EXCLUSIVE": 256,
    "GIMBAL_MANAGER_FLAGS_RC_MIXED": 512
  },
  "GLOBAL_POSITION_FLAGS": {
    "GLOBAL_POSITION_UNHEALTHY": 1,
    "GLOBAL_POSITION_PRIMARY": 2
  },
  "GLOBAL_POSITION_SRC": {
    "GLOBAL_POSITION_SRC_UNKNOWN": 0,
    "GLOBAL_POSITION_SRC_GNSS": 1,
    "GLOBAL_POSITION_SRC_VISION": 2,
    "GLOBAL_POSITION_SRC_PSEUDOLITES": 3,
    "GLOBAL_POSITION_SRC_TERRAIN": 4,
    "GLOBAL_POSITION_SRC_MAGNETIC": 5,
    "GLOBAL_POSITION_SRC_ESTIMATOR": 6,
    "GLOBAL_POSITION_SRC_LEO": 7
  },
  "GOPRO_BURST_RATE": {
    "GOPRO_BURST_RATE_3_IN_1_SECOND": 0,
    "GOPRO_BURST_RATE_5_IN_1_SECOND": 1,
    "GOPRO_BURST_RATE_10_IN_1_SECOND": 2,
    "GOPRO_BURST_RATE_10_IN_2_SECOND": 3,
    "GOPRO_BURST_RATE_10_IN_3_SECOND": 4,
    "GOPRO_BURST_RATE_30_IN_1_SECOND": 5,
    "GOPRO_BURST_RATE_30_IN_2_SECOND": 6,
    "GOPRO_BURST_RATE_30_IN_3_SECOND": 7,
    "GOPRO_BURST_RATE_30_IN_6_SECOND": 8
  },
  "GOPRO_CAPTURE_MODE": {
    "GOPRO_CAPTURE_MODE_VIDEO": 0,
    "GOPRO_CAPTURE_MODE_PHOTO": 1,
    "GOPRO_CAPTURE_MODE_BURST": 2,
    "GOPRO_CAPTURE_MODE_TIME_LAPSE": 3,
    "GOPRO_CAPTURE_MODE_MULTI_SHOT": 4,
    "GOPRO_CAPTURE_MODE_PLAYBACK": 5,
    "GOPRO_CAPTURE_MODE_SETUP": 6,
    "GOPRO_CAPTURE_MODE_UNKNOWN": 255
  },
  "GOPRO_CHARGING": {
    "GOPRO_CHARGING_DISABLED": 0,
    "GOPRO_CHARGING_ENABLED": 1
  },
  "GOPRO_COMMAND": {
    "GOPRO_COMMAND_POWER": 0,
    "GOPRO_COMMAND_CAPTURE_MODE": 1,
    "GOPRO_COMMAND_SHUTTER": 2,
    "GOPRO_COMMAND_BATTERY": 3,
    "GOPRO_COMMAND_MODEL": 4,
    "GOPRO_COMMAND_VIDEO_SETTINGS": 5,
    "GOPRO_COMMAND_LOW_LIGHT": 6,
    "GOPRO_COMMAND_PHOTO_RESOLUTION": 7,
    "GOPRO_COMMAND_PHOTO_BURST_RATE": 8,
    "GOPRO_COMMAND_PROTUNE": 9,
    "GOPRO_COMMAND_PROTUNE_WHITE_BALANCE": 10,
    "GOPRO_COMMAND_PROTUNE_COLOUR": 11,
    "GOPRO_COMMAND_PROTUNE_GAIN": 12,
    "GOPRO_COMMAND_PROTUNE_SHARPNESS": 13,
    "GOPRO_COMMAND_PROTUNE_EXPOSURE": 14,
    "GOPRO_COMMAND_TIME": 15,
    "GOPRO_COMMAND_CHARGING": 16
  },
  "GOPRO_FIELD_OF_VIEW": {
    "GOPRO_FIELD_OF_VIEW_WIDE": 0,
    "GOPRO_FIELD_OF_VIEW_MEDIUM": 1,
    "GOPRO_FIELD_OF_VIEW_NARROW": 2
  },
  "GOPRO_FRAME_RATE": {
    "GOPRO_FRAME_RATE_12": 0,
    "GOPRO_FRAME_RATE_15": 1,
    "GOPRO_FRAME_RATE_24": 2,
    "GOPRO_FRAME_RATE_25": 3,
    "GOPRO_FRAME_RATE_30": 4,
    "GOPRO_FRAME_RATE_48": 5,
    "GOPRO_FRAME_RATE_50": 6,
    "GOPRO_FRAME_RATE_60": 7,
    "GOPRO_FRAME_RATE_80": 8,
    "GOPRO_FRAME_RATE_90": 9,
    "GOPRO_FRAME_RATE_100": 10,
    "GOPRO_FRAME_RATE_120": 11,
    "GOPRO_FRAME_RATE_240": 12,
    "GOPRO_FRAME_RATE_12_5": 13
  },
  "GOPRO_HEARTBEAT_FLAGS": {
    "GOPRO_FLAG_RECORDING": 1
  },
  "GOPRO_HEARTBEAT_STATUS": {
    "GOPRO_HEARTBEAT_STATUS_DISCONNECTED": 0,
    "GOPRO_HEARTBEAT_STATUS_INCOMPATIBLE": 1,
    "GOPRO_HEARTBEAT_STATUS_CONNECTED": 2,
    "GOPRO_HEARTBEAT_STATUS_ERROR": 3
  },
  "GOPRO_MODEL": {
    "GOPRO_MODEL_UNKNOWN": 0,
    "GOPRO_MODEL_HERO_3_PLUS_SILVER": 1,
    "GOPRO_MODEL_HERO_3_PLUS_BLACK": 2,
    "GOPRO_MODEL_HERO_4_SILVER": 3,
    "GOPRO_MODEL_HERO_4_BLACK": 4
  },
  "GOPRO_PHOTO_RESOLUTION": {
    "GOPRO_PHOTO_RESOLUTION_5MP_MEDIUM": 0,
    "GOPRO_PHOTO_RESOLUTION_7MP_MEDIUM": 1,
    "GOPRO_PHOTO_RESOLUTION_7MP_WIDE": 2,
    "GOPRO_PHOTO_RESOLUTION_10MP_WIDE": 3,
    "GOPRO_PHOTO_RESOLUTION_12MP_WIDE": 4
  },
  "GOPRO_PROTUNE_COLOUR": {
    "GOPRO_PROTUNE_COLOUR_STANDARD": 0,
    "GOPRO_PROTUNE_COLOUR_NEUTRAL": 1
  },
  "GOPRO_PROTUNE_EXPOSURE": {
    "GOPRO_PROTUNE_EXPOSURE_NEG_5_0": 0,
    "GOPRO_PROTUNE_EXPOSURE_NEG_4_5": 1,
    "GOPRO_PROTUNE_EXPOSURE_NEG_4_0": 2,
    "GOPRO_PROTUNE_EXPOSURE_NEG_3_5": 3,
    "GOPRO_PROTUNE_EXPOSURE_NEG_3_0": 4,
    "GOPRO_PROTUNE_EXPOSURE_NEG_2_5": 5,
    "GOPRO_PROTUNE_EXPOSURE_NEG_2_0": 6,
    "GOPRO_PROTUNE_EXPOSURE_NEG_1_5": 7,
    "GOPRO_PROTUNE_EXPOSURE_NEG_1_0": 8,
    "GOPRO_PROTUNE_EXPOSURE_NEG_0_5": 9,
    "GOPRO_PROTUNE_EXPOSURE_ZERO": 10,
    "GOPRO_PROTUNE_EXPOSURE_POS_0_5": 11,
    "GOPRO_PROTUNE_EXPOSURE_POS_1_0": 12,
    "GOPRO_PROTUNE_EXPOSURE_POS_1_5": 13,
    "GOPRO_PROTUNE_EXPOSURE_POS_2_0": 14,
    "GOPRO_PROTUNE_EXPOSURE_POS_2_5": 15,
    "GOPRO_PROTUNE_EXPOSURE_POS_3_0": 16,
    "GOPRO_PROTUNE_EXPOSURE_POS_3_5": 17,
    "GOPRO_PROTUNE_EXPOSURE_POS_4_0": 18,
    "GOPRO_PROTUNE_EXPOSURE_POS_4_5": 19,
    "GOPRO_PROTUNE_EXPOSURE_POS_5_0": 20
  },
  "GOPRO_PROTUNE_GAIN": {
    "GOPRO_PROTUNE_GAIN_400": 0,
    "GOPRO_PROTUNE_GAIN_800": 1,
    "GOPRO_PROTUNE_GAIN_1600": 2,
    "GOPRO_PROTUNE_GAIN_3200": 3,
    "GOPRO_PROTUNE_GAIN_6400": 4
  },
  "GOPRO_PROTUNE_SHARPNESS": {
    "GOPRO_PROTUNE_SHARPNESS_LOW": 0,
    "GOPRO_PROTUNE_SHARPNESS_MEDIUM": 1,
    "GOPRO_PROTUNE_SHARPNESS_HIGH": 2
  },
  "GOPRO_PROTUNE_WHITE_BALANCE": {
    "GOPRO_PROTUNE_WHITE_BALANCE_AUTO": 0,
    "GOPRO_PROTUNE_WHITE_BALANCE_3000K": 1,
    "GOPRO_PROTUNE_WHITE_BALANCE_5500K": 2,
    "GOPRO_PROTUNE_WHITE_BALANCE_6500K": 3,
    "GOPRO_PROTUNE_WHITE_BALANCE_RAW": 4
  },
  "GOPRO_REQUEST_STATUS": {
    "GOPRO_REQUEST_SUCCESS": 0,
    "GOPRO_REQUEST_FAILED": 1
  },
  "GOPRO_RESOLUTION": {
    "GOPRO_RESOLUTION_480p": 0,
    "GOPRO_RESOLUTION_720p": 1,
    "GOPRO_RESOLUTION_960p": 2,
    "GOPRO_RESOLUTION_1080p": 3,
    "GOPRO_RESOLUTION_1440p": 4,
    "GOPRO_RESOLUTION_2_7k_17_9": 5,
    "GOPRO_RESOLUTION_2_7k_16_9": 6,
    "GOPRO_RESOLUTION_2_7k_4_3": 7,
    "GOPRO_RESOLUTION_4k_16_9": 8,
    "GOPRO_RESOLUTION_4k_17_9": 9,
    "GOPRO_RESOLUTION_720p_SUPERVIEW": 10,
    "GOPRO_RESOLUTION_1080p_SUPERVIEW": 11,
    "GOPRO_RESOLUTION_2_7k_SUPERVIEW": 12,
    "GOPRO_RESOLUTION_4k_SUPERVIEW": 13
  },
  "GOPRO_VIDEO_SETTINGS_FLAGS": {
    "GOPRO_VIDEO_SETTINGS_TV_MODE": 1
  },
  "GPS_FIX_TYPE": {
    "GPS_FIX_TYPE_NO_GPS": 0,
    "GPS_FIX_TYPE_NO_FIX": 1,
    "GPS_FIX_TYPE_2D_FIX": 2,
    "GPS_FIX_TYPE_3D_FIX": 3,
    "GPS_FIX_TYPE_DGPS": 4,
    "GPS_FIX_TYPE_RTK_FLOAT": 5,
    "GPS_FIX_TYPE_RTK_FIXED": 6,
    "GPS_FIX_TYPE_STATIC": 7,
    "GPS_FIX_TYPE_PPP": 8
  },
  "GPS_INPUT_IGNORE_FLAGS": {
    "GPS_INPUT_IGNORE_FLAG_ALT": 1,
    "GPS_INPUT_IGNORE_FLAG_HDOP": 2,
    "GPS_INPUT_IGNORE_FLAG_VDOP": 4,
    "GPS_INPUT_IGNORE_FLAG_VEL_HORIZ": 8,
    "GPS_INPUT_IGNORE_FLAG_VEL_VERT": 16,
    "GPS_INPUT_IGNORE_FLAG_SPEED_ACCURACY": 32,
    "GPS_INPUT_IGNORE_FLAG_HORIZONTAL_ACCURACY": 64,
    "GPS_INPUT_IGNORE_FLAG_VERTICAL_ACCURACY": 128
  },
  "GRIPPER_ACTIONS": {
    "GRIPPER_ACTION_RELEASE": 0,
    "GRIPPER_ACTION_GRAB": 1,
    "GRIPPER_ACTION_HOLD": 2
  },
  "HEADING_TYPE": {
    "HEADING_TYPE_COURSE_OVER_GROUND": 0,
    "HEADING_TYPE_HEADING": 1,
    "HEADING_TYPE_DEFAULT": 2
  },
  "HIGHRES_IMU_UPDATED_FLAGS": {
    "HIGHRES_IMU_UPDATED_XACC": 1,
    "HIGHRES_IMU_UPDATED_YACC": 2,
    "HIGHRES_IMU_UPDATED_ZACC": 4,
    "HIGHRES_IMU_UPDATED_XGYRO": 8,
    "HIGHRES_IMU_UPDATED_YGYRO": 16,
    "HIGHRES_IMU_UPDATED_ZGYRO": 32,
    "HIGHRES_IMU_UPDATED_XMAG": 64,
    "HIGHRES_IMU_UPDATED_YMAG": 128,
    "HIGHRES_IMU_UPDATED_ZMAG": 256,
    "HIGHRES_IMU_UPDATED_ABS_PRESSURE": 512,
    "HIGHRES_IMU_UPDATED_DIFF_PRESSURE": 1024,
    "HIGHRES_IMU_UPDATED_PRESSURE_ALT": 2048,
    "HIGHRES_IMU_UPDATED_TEMPERATURE": 4096
  },
  "HIL_ACTUATOR_CONTROLS_FLAGS": {
    "HIL_ACTUATOR_CONTROLS_FLAGS_LOCKSTEP": 1
  },
  "HIL_SENSOR_UPDATED_FLAGS": {
    "HIL_SENSOR_UPDATED_XACC": 1,
    "HIL_SENSOR_UPDATED_YACC": 2,
    "HIL_SENSOR_UPDATED_ZACC": 4,
    "HIL_SENSOR_UPDATED_XGYRO": 8,
    "HIL_SENSOR_UPDATED_YGYRO": 16,
    "HIL_SENSOR_UPDATED_ZGYRO": 32,
    "HIL_SENSOR_UPDATED_XMAG": 64,
    "HIL_SENSOR_UPDATED_YMAG": 128,
    "HIL_SENSOR_UPDATED_ZMAG": 256,
    "HIL_SENSOR_UPDATED_ABS_PRESSURE": 512,
    "HIL_SENSOR_UPDATED_DIFF_PRESSURE": 1024,
    "HIL_SENSOR_UPDATED_PRESSURE_ALT": 2048,
    "HIL_SENSOR_UPDATED_TEMPERATURE": 4096,
    "HIL_SENSOR_UPDATED_RESET": 2147483648
  },
  "HL_FAILURE_FLAG": {
    "HL_FAILURE_FLAG_GPS": 1,
    "HL_FAILURE_FLAG_DIFFERENTIAL_PRESSURE": 2,
    "HL_FAILURE_FLAG_ABSOLUTE_PRESSURE": 4,
    "HL_FAILURE_FLAG_3D_ACCEL": 8,
    "HL_FAILURE_FLAG_3D_GYRO": 16,
    "HL_FAILURE_FLAG_3D_MAG": 32,
    "HL_FAILURE_FLAG_TERRAIN": 64,
    "HL_FAILURE_FLAG_BATTERY": 128,
    "HL_FAILURE_FLAG_RC_RECEIVER": 256,
    "HL_FAILURE_FLAG_OFFBOARD_LINK": 512,
    "HL_FAILURE_FLAG_ENGINE": 1024,
    "HL_FAILURE_FLAG_GEOFENCE": 2048,
    "HL_FAILURE_FLAG_ESTIMATOR": 4096,
    "HL_FAILURE_FLAG_MISSION": 8192
  },
  "ICAROUS_FMS_STATE": {
    "ICAROUS_FMS_STATE_IDLE": 0,
    "ICAROUS_FMS_STATE_TAKEOFF": 1,
    "ICAROUS_FMS_STATE_CLIMB": 2,
    "ICAROUS_FMS_STATE_CRUISE": 3,
    "ICAROUS_FMS_STATE_APPROACH": 4,
    "ICAROUS_FMS_STATE_LAND": 5
  },
  "ICAROUS_TRACK_BAND_TYPES": {
    "ICAROUS_TRACK_BAND_TYPE_NONE": 0,
    "ICAROUS_TRACK_BAND_TYPE_NEAR": 1,
    "ICAROUS_TRACK_BAND_TYPE_RECOVERY": 2
  },
  "ILLUMINATOR_ERROR_FLAGS": {
    "ILLUMINATOR_ERROR_FLAGS_THERMAL_THROTTLING": 1,
    "ILLUMINATOR_ERROR_FLAGS_OVER_TEMPERATURE_SHUTDOWN": 2,
    "ILLUMINATOR_ERROR_FLAGS_THERMISTOR_FAILURE": 4
  },
  "ILLUMINATOR_MODE": {
    "ILLUMINATOR_MODE_UNKNOWN": 0,
    "ILLUMINATOR_MODE_INTERNAL_CONTROL": 1,
    "ILLUMINATOR_MODE_EXTERNAL_SYNC": 2
  },
  "LANDING_TARGET_TYPE": {
    "LANDING_TARGET_TYPE_LIGHT_BEACON": 0,
    "LANDING_TARGET_TYPE_RADIO_BEACON": 1,
    "LANDING_TARGET_TYPE_VISION_FIDUCIAL": 2,
    "LANDING_TARGET_TYPE_VISION_OTHER": 3
  },
  "LED_CONTROL_PATTERN": {
    "LED_CONTROL_PATTERN_OFF": 0,
    "LED_CONTROL_PATTERN_FIRMWAREUPDATE": 1,
    "LED_CONTROL_PATTERN_CUSTOM": 255
  },
  "LIMIT_MODULE": {
    "LIMIT_GPSLOCK": 1,
    "LIMIT_GEOFENCE": 2,
    "LIMIT_ALTITUDE": 4
  },
  "LIMITS_STATE": {
    "LIMITS_INIT": 0,
    "LIMITS_DISABLED": 1,
    "LIMITS_ENABLED": 2,
    "LIMITS_TRIGGERED": 3,
    "LIMITS_RECOVERING": 4,
    "LIMITS_RECOVERED": 5
  },
  "MAG_CAL_STATUS": {
    "MAG_CAL_NOT_STARTED": 0,
    "MAG_CAL_WAITING_TO_START": 1,
    "MAG_CAL_RUNNING_STEP_ONE": 2,
    "MAG_CAL_RUNNING_STEP_TWO": 3,
    "MAG_CAL_SUCCESS": 4,
    "MAG_CAL_FAILED": 5,
    "MAG_CAL_FAILED_ORIENTATION": 6,
    "MAG_CAL_FAILED_RADIUS": 7,
    "MAG_CAL_FAILED_OFFSETS": 8,
    "MAG_CAL_FAILED_DIAG_SCALING": 9,
    "MAG_CAL_FAILED_RESIDUALS_HIGH": 10
  },
  "MAV_ARM_AUTH_DENIED_REASON": {
    "MAV_ARM_AUTH_DENIED_REASON_GENERIC": 0,
    "MAV_ARM_AUTH_DENIED_REASON_NONE": 1,
    "MAV_ARM_AUTH_DENIED_REASON_INVALID_WAYPOINT": 2,
    "MAV_ARM_AUTH_DENIED_REASON_TIMEOUT": 3,
    "MAV_ARM_AUTH_DENIED_REASON_AIRSPACE_IN_USE": 4,
    "MAV_ARM_AUTH_DENIED_REASON_BAD_WEATHER": 5
  },
  "MAV_AUTOPILOT": {
    "MAV_AUTOPILOT_GENERIC": 0,
    "MAV_AUTOPILOT_RESERVED": 1,
    "MAV_AUTOPILOT_SLUGS": 2,
    "MAV_AUTOPILOT_ARDUPILOTMEGA": 3,
    "MAV_AUTOPILOT_OPENPILOT": 4,
    "MAV_AUTOPILOT_GENERIC_WAYPOINTS_ONLY": 5,
    "MAV_AUTOPILOT_GENERIC_WAYPOINTS_AND_SIMPLE_NAVIGATION_ONLY": 6,
    "MAV_AUTOPILOT_GENERIC_MISSION_FULL": 7,
    "MAV_AUTOPILOT_INVALID": 8,
    "MAV_AUTOPILOT_PPZ": 9,
    "MAV_AUTOPILOT_UDB": 10,
    "MAV_AUTOPILOT_FP": 11,
    "MAV_AUTOPILOT_PX4": 12,
    "MAV_AUTOPILOT_SMACCMPILOT": 13,
    "MAV_AUTOPILOT_AUTOQUAD": 14,
    "MAV_AUTOPILOT_ARMAZILA": 15,
    "MAV_AUTOPILOT_AEROB": 16,
    "MAV_AUTOPILOT_ASLUAV": 17,
    "MAV_AUTOPILOT_SMARTAP": 18,
    "MAV_AUTOPILOT_AIRRAILS": 19,
    "MAV_AUTOPILOT_REFLEX": 20,
    "MAV_AUTOPILOT_FLIX": 21,
    "MAV_AUTOPILOT_BETAFLIGHT": 22
  },
  "MAV_BATTERY_CHARGE_STATE": {
    "MAV_BATTERY_CHARGE_STATE_UNDEFINED": 0,
    "MAV_BATTERY_CHARGE_STATE_OK": 1,
    "MAV_BATTERY_CHARGE_STATE_LOW": 2,
    "MAV_BATTERY_CHARGE_STATE_CRITICAL": 3,
    "MAV_BATTERY_CHARGE_STATE_EMERGENCY": 4,
    "MAV_BATTERY_CHARGE_STATE_FAILED": 5,
    "MAV_BATTERY_CHARGE_STATE_UNHEALTHY": 6,
    "MAV_BATTERY_CHARGE_STATE_CHARGING": 7
  },
  "MAV_BATTERY_FAULT": {
    "MAV_BATTERY_FAULT_DEEP_DISCHARGE": 1,
    "MAV_BATTERY_FAULT_SPIKES": 2,
    "MAV_BATTERY_FAULT_CELL_FAIL": 4,
    "MAV_BATTERY_FAULT_OVER_CURRENT": 8,
    "MAV_BATTERY_FAULT_OVER_TEMPERATURE": 16,
    "MAV_BATTERY_FAULT_UNDER_TEMPERATURE": 32,
    "MAV_BATTERY_FAULT_INCOMPATIBLE_VOLTAGE": 64,
    "MAV_BATTERY_FAULT_INCOMPATIBLE_FIRMWARE": 128,
    "BATTERY_FAULT_INCOMPATIBLE_CELLS_CONFIGURATION": 256
  },
  "MAV_BATTERY_FUNCTION": {
    "MAV_BATTERY_FUNCTION_UNKNOWN": 0,
    "MAV_BATTERY_FUNCTION_ALL": 1,
    "MAV_BATTERY_FUNCTION_PROPULSION": 2,
    "MAV_BATTERY_FUNCTION_AVIONICS": 3,
    "MAV_BATTERY_FUNCTION_PAYLOAD": 4
  },
  "MAV_BATTERY_MODE": {
    "MAV_BATTERY_MODE_UNKNOWN": 0,
    "MAV_BATTERY_MODE_AUTO_DISCHARGING": 1,
    "MAV_BATTERY_MODE_HOT_SWAP": 2
  },
  "MAV_BATTERY_TYPE": {
    "MAV_BATTERY_TYPE_UNKNOWN": 0,
    "MAV_BATTERY_TYPE_LIPO": 1,
    "MAV_BATTERY_TYPE_LIFE": 2,
    "MAV_BATTERY_TYPE_LION": 3,
    "MAV_BATTERY_TYPE_NIMH": 4
  },
  "MAV_BOOL": {
    "MAV_BOOL_FALSE": 0,
    "MAV_BOOL_TRUE": 1
  },
  "MAV_CMD": {
    "MAV_CMD_NAV_WAYPOINT": 16,
    "MAV_CMD_NAV_LOITER_UNLIM": 17,
    "MAV_CMD_NAV_LOITER_TURNS": 18,
    "MAV_CMD_NAV_LOITER_TIME": 19,
    "MAV_CMD_NAV_RETURN_TO_LAUNCH": 20,
    "MAV_CMD_NAV_LAND": 21,
    "MAV_CMD_NAV_TAKEOFF": 22,
    "MAV_CMD_NAV_LAND_LOCAL": 23,
    "MAV_CMD_NAV_TAKEOFF_LOCAL": 24,
    "MAV_CMD_NAV_CONTINUE_AND_CHANGE_ALT": 30,
    "MAV_CMD_NAV_LOITER_TO_ALT": 31,
    "MAV_CMD_DO_FOLLOW": 32,
    "MAV_CMD_DO_FOLLOW_REPOSITION": 33,
    "MAV_CMD_DO_ORBIT": 34,
    "MAV_CMD_DO_FIGURE_EIGHT": 35,
    "MAV_CMD_NAV_ARC_WAYPOINT": 36,
    "MAV_CMD_NAV_ROI": 80,
    "MAV_CMD_NAV_PATHPLANNING": 81,
    "MAV_CMD_NAV_SPLINE_WAYPOINT": 82,
    "MAV_CMD_NAV_VTOL_TAKEOFF": 84,
    "MAV_CMD_NAV_VTOL_LAND": 85,
    "MAV_CMD_NAV_GUIDED_ENABLE": 92,
    "MAV_CMD_NAV_DELAY": 93,
    "MAV_CMD_NAV_PAYLOAD_PLACE": 94,
    "MAV_CMD_NAV_LAST": 95,
    "MAV_CMD_CONDITION_DELAY": 112,
    "MAV_CMD_CONDITION_CHANGE_ALT": 113,
    "MAV_CMD_CONDITION_DISTANCE": 114,
    "MAV_CMD_CONDITION_YAW": 115,
    "MAV_CMD_CONDITION_LAST": 159,
    "MAV_CMD_DO_SET_MODE": 176,
    "MAV_CMD_DO_JUMP": 177,
    "MAV_CMD_DO_CHANGE_SPEED": 178,
    "MAV_CMD_DO_SET_HOME": 179,
    "MAV_CMD_DO_SET_PARAMETER": 180,
    "MAV_CMD_DO_SET_RELAY": 181,
    "MAV_CMD_DO_REPEAT_RELAY": 182,
    "MAV_CMD_DO_SET_SERVO": 183,
    "MAV_CMD_DO_REPEAT_SERVO": 184,
    "MAV_CMD_DO_FLIGHTTERMINATION": 185,
    "MAV_CMD_DO_CHANGE_ALTITUDE": 186,
    "MAV_CMD_DO_SET_ACTUATOR": 187,
    "MAV_CMD_DO_RETURN_PATH_START": 188,
    "MAV_CMD_DO_LAND_START": 189,
    "MAV_CMD_DO_RALLY_LAND": 190,
    "MAV_CMD_DO_GO_AROUND": 191,
    "MAV_CMD_DO_REPOSITION": 192,
    "MAV_CMD_DO_PAUSE_CONTINUE": 193,
    "MAV_CMD_DO_SET_REVERSE": 194,
    "MAV_CMD_DO_SET_ROI_LOCATION": 195,
    "MAV_CMD_DO_SET_ROI_WPNEXT_OFFSET": 196,
    "MAV_CMD_DO_SET_ROI_NONE": 197,
    "MAV_CMD_DO_SET_ROI_SYSID": 198,
    "MAV_CMD_DO_CONTROL_VIDEO": 200,
    "MAV_CMD_DO_SET_ROI": 201,
    "MAV_CMD_DO_DIGICAM_CONFIGURE": 202,
    "MAV_CMD_DO_DIGICAM_CONTROL": 203,
    "MAV_CMD_DO_MOUNT_CONFIGURE": 204,
    "MAV_CMD_DO_MOUNT_CONTROL": 205,
    "MAV_CMD_DO_SET_CAM_TRIGG_DIST": 206,
    "MAV_CMD_DO_FENCE_ENABLE": 207,
    "MAV_CMD_DO_PARACHUTE": 208,
    "MAV_CMD_DO_MOTOR_TEST": 209,
    "MAV_CMD_DO_INVERTED_FLIGHT": 210,
    "MAV_CMD_DO_GRIPPER": 211,
    "MAV_CMD_DO_AUTOTUNE_ENABLE": 212,
    "MAV_CMD_NAV_SET_YAW_SPEED": 213,
    "MAV_CMD_DO_SET_CAM_TRIGG_INTERVAL": 214,
    "MAV_CMD_DO_MOUNT_CONTROL_QUAT": 220,
    "MAV_CMD_DO_GUIDED_MASTER": 221,
    "MAV_CMD_DO_GUIDED_LIMITS": 222,
    "MAV_CMD_DO_ENGINE_CONTROL": 223,
    "MAV_CMD_DO_SET_MISSION_CURRENT": 224,
    "MAV_CMD_DO_LAST": 240,
    "MAV_CMD_PREFLIGHT_CALIBRATION": 241,
    "MAV_CMD_PREFLIGHT_SET_SENSOR_OFFSETS": 242,
    "MAV_CMD_PREFLIGHT_UAVCAN": 243,
    "MAV_CMD_PREFLIGHT_STORAGE": 245,
    "MAV_CMD_PREFLIGHT_REBOOT_SHUTDOWN": 246,
    "MAV_CMD_OBLIQUE_SURVEY": 260,
    "MAV_CMD_DO_SET_STANDARD_MODE": 262,
    "MAV_CMD_MISSION_START": 300,
    "MAV_CMD_ACTUATOR_TEST": 310,
    "MAV_CMD_CONFIGURE_ACTUATOR": 311,
    "MAV_CMD_COMPONENT_ARM_DISARM": 400,
    "MAV_CMD_RUN_PREARM_CHECKS": 401,
    "MAV_CMD_ILLUMINATOR_ON_OFF": 405,
    "MAV_CMD_DO_ILLUMINATOR_CONFIGURE": 406,
    "MAV_CMD_GET_HOME_POSITION": 410,
    "MAV_CMD_INJECT_FAILURE": 420,
    "MAV_CMD_START_RX_PAIR": 500,
    "MAV_CMD_GET_MESSAGE_INTERVAL": 510,
    "MAV_CMD_SET_MESSAGE_INTERVAL": 511,
    "MAV_CMD_REQUEST_MESSAGE": 512,
    "MAV_CMD_REQUEST_PROTOCOL_VERSION": 519,
    "MAV_CMD_REQUEST_AUTOPILOT_CAPABILITIES": 520,
    "MAV_CMD_REQUEST_CAMERA_INFORMATION": 521,
    "MAV_CMD_REQUEST_CAMERA_SETTINGS": 522,
    "MAV_CMD_REQUEST_STORAGE_INFORMATION": 525,
    "MAV_CMD_STORAGE_FORMAT": 526,
    "MAV_CMD_REQUEST_CAMERA_CAPTURE_STATUS": 527,
    "MAV_CMD_REQUEST_FLIGHT_INFORMATION": 528,
    "MAV_CMD_RESET_CAMERA_SETTINGS": 529,
    "MAV_CMD_SET_CAMERA_MODE": 530,
    "MAV_CMD_SET_CAMERA_ZOOM": 531,
    "MAV_CMD_SET_CAMERA_FOCUS": 532,
    "MAV_CMD_SET_STORAGE_USAGE": 533,
    "MAV_CMD_SET_CAMERA_SOURCE": 534,
    "MAV_CMD_JUMP_TAG": 600,
    "MAV_CMD_DO_JUMP_TAG": 601,
    "MAV_CMD_DO_SET_GLOBAL_ORIGIN": 611,
    "MAV_CMD_DO_GIMBAL_MANAGER_PITCHYAW": 1000,
    "MAV_CMD_DO_GIMBAL_MANAGER_CONFIGURE": 1001,
    "MAV_CMD_IMAGE_START_CAPTURE": 2000,
    "MAV_CMD_IMAGE_STOP_CAPTURE": 2001,
    "MAV_CMD_REQUEST_CAMERA_IMAGE_CAPTURE": 2002,
    "MAV_CMD_DO_TRIGGER_CONTROL": 2003,
    "MAV_CMD_CAMERA_TRACK_POINT": 2004,
    "MAV_CMD_CAMERA_TRACK_RECTANGLE": 2005,
    "MAV_CMD_CAMERA_STOP_TRACKING": 2010,
    "MAV_CMD_VIDEO_START_CAPTURE": 2500,
    "MAV_CMD_VIDEO_STOP_CAPTURE": 2501,
    "MAV_CMD_VIDEO_START_STREAMING": 2502,
    "MAV_CMD_VIDEO_STOP_STREAMING": 2503,
    "MAV_CMD_REQUEST_VIDEO_STREAM_INFORMATION": 2504,
    "MAV_CMD_REQUEST_VIDEO_STREAM_STATUS": 2505,
    "MAV_CMD_LOGGING_START": 2510,
    "MAV_CMD_LOGGING_STOP": 2511,
    "MAV_CMD_AIRFRAME_CONFIGURATION": 2520,
    "MAV_CMD_CONTROL_HIGH_LATENCY": 2600,
    "MAV_CMD_PANORAMA_CREATE": 2800,
    "MAV_CMD_DO_VTOL_TRANSITION": 3000,
    "MAV_CMD_ARM_AUTHORIZATION_REQUEST": 3001,
    "MAV_CMD_SET_GUIDED_SUBMODE_STANDARD": 4000,
    "MAV_CMD_SET_GUIDED_SUBMODE_CIRCLE": 4001,
    "MAV_CMD_CONDITION_GATE": 4501,
    "MAV_CMD_NAV_FENCE_RETURN_POINT": 5000,
    "MAV_CMD_NAV_FENCE_POLYGON_VERTEX_INCLUSION": 5001,
    "MAV_CMD_NAV_FENCE_POLYGON_VERTEX_EXCLUSION": 5002,
    "MAV_CMD_NAV_FENCE_CIRCLE_INCLUSION": 5003,
    "MAV_CMD_NAV_FENCE_CIRCLE_EXCLUSION": 5004,
    "MAV_CMD_NAV_FENCE_HOME_CIRCLE_INCLUSION": 5005,
    "MAV_CMD_NAV_RALLY_POINT": 5100,
    "MAV_CMD_UAVCAN_GET_NODE_INFO": 5200,
    "MAV_CMD_DO_SET_SAFETY_SWITCH_STATE": 5300,
    "MAV_CMD_DO_ADSB_OUT_IDENT": 10001,
    "MAV_CMD_PAYLOAD_PREPARE_DEPLOY": 30001,
    "MAV_CMD_PAYLOAD_CONTROL_DEPLOY": 30002,
    "MAV_CMD_FIXED_MAG_CAL_YAW": 42006,
    "MAV_CMD_DO_WINCH": 42600,
    "MAV_CMD_GUIDED_CHANGE_SPEED": 43000,
    "MAV_CMD_GUIDED_CHANGE_ALTITUDE": 43001,
    "MAV_CMD_GUIDED_CHANGE_HEADING": 43002,
    "MAV_CMD_EXTERNAL_POSITION_ESTIMATE": 43003,
    "MAV_CMD_EXTERNAL_WIND_ESTIMATE": 43004,
    "MAV_CMD_WAYPOINT_USER_1": 31000,
    "MAV_CMD_WAYPOINT_USER_2": 31001,
    "MAV_CMD_WAYPOINT_USER_3": 31002,
    "MAV_CMD_WAYPOINT_USER_4": 31003,
    "MAV_CMD_WAYPOINT_USER_5": 31004,
    "MAV_CMD_SPATIAL_USER_1": 31005,
    "MAV_CMD_SPATIAL_USER_2": 31006,
    "MAV_CMD_SPATIAL_USER_3": 31007,
    "MAV_CMD_SPATIAL_USER_4": 31008,
    "MAV_CMD_SPATIAL_USER_5": 31009,
    "MAV_CMD_USER_1": 31010,
    "MAV_CMD_USER_2": 31011,
    "MAV_CMD_USER_3": 31012,
    "MAV_CMD_USER_4": 31013,
    "MAV_CMD_USER_5": 31014,
    "MAV_CMD_CAN_FORWARD": 32000,
    "MAV_CMD_LOWEHEISER_SET_STATE": 10151,
    "MAV_CMD_DO_SET_RESUME_REPEAT_DIST": 215,
    "MAV_CMD_DO_SPRAYER": 216,
    "MAV_CMD_DO_SEND_SCRIPT_MESSAGE": 217,
    "MAV_CMD_DO_AUX_FUNCTION": 218,
    "MAV_CMD_NAV_ALTITUDE_WAIT": 83,
    "MAV_CMD_POWER_OFF_INITIATED": 42000,
    "MAV_CMD_SOLO_BTN_FLY_CLICK": 42001,
    "MAV_CMD_SOLO_BTN_FLY_HOLD": 42002,
    "MAV_CMD_SOLO_BTN_PAUSE_CLICK": 42003,
    "MAV_CMD_FIXED_MAG_CAL": 42004,
    "MAV_CMD_FIXED_MAG_CAL_FIELD": 42005,
    "MAV_CMD_SET_EKF_SOURCE_SET": 42007,
    "MAV_CMD_DO_START_MAG_CAL": 42424,
    "MAV_CMD_DO_ACCEPT_MAG_CAL": 42425,
    "MAV_CMD_DO_CANCEL_MAG_CAL": 42426,
    "MAV_CMD_ACCELCAL_VEHICLE_POS": 42429,
    "MAV_CMD_DO_SEND_BANNER": 42428,
    "MAV_CMD_SET_FACTORY_TEST_MODE": 42427,
    "MAV_CMD_GIMBAL_RESET": 42501,
    "MAV_CMD_GIMBAL_AXIS_CALIBRATION_STATUS": 42502,
    "MAV_CMD_GIMBAL_REQUEST_AXIS_CALIBRATION": 42503,
    "MAV_CMD_GIMBAL_FULL_RESET": 42505,
    "MAV_CMD_FLASH_BOOTLOADER": 42650,
    "MAV_CMD_BATTERY_RESET": 42651,
    "MAV_CMD_DEBUG_TRAP": 42700,
    "MAV_CMD_SCRIPTING": 42701,
    "MAV_CMD_NAV_SCRIPT_TIME": 42702,
    "MAV_CMD_NAV_ATTITUDE_TIME": 42703,
    "MAV_CMD_SET_HAGL": 43005
  },
  "MAV_CMD_DO_AUX_FUNCTION_SWITCH_LEVEL": {
    "MAV_CMD_DO_AUX_FUNCTION_SWITCH_LEVEL_LOW": 0,
    "MAV_CMD_DO_AUX_FUNCTION_SWITCH_LEVEL_MIDDLE": 1,
    "MAV_CMD_DO_AUX_FUNCTION_SWITCH_LEVEL_HIGH": 2
  },
  "MAV_COLLISION_ACTION": {
    "MAV_COLLISION_ACTION_NONE": 0,
    "MAV_COLLISION_ACTION_REPORT": 1,
    "MAV_COLLISION_ACTION_ASCEND_OR_DESCEND": 2,
    "MAV_COLLISION_ACTION_MOVE_HORIZONTALLY": 3,
    "MAV_COLLISION_ACTION_MOVE_PERPENDICULAR": 4,
    "MAV_COLLISION_ACTION_RTL": 5,
    "MAV_COLLISION_ACTION_HOVER": 6
  },
  "MAV_COLLISION_SRC": {
    "MAV_COLLISION_SRC_ADSB": 0,
    "MAV_COLLISION_SRC_MAVLINK_GPS_GLOBAL_INT": 1
  },
  "MAV_COLLISION_THREAT_LEVEL": {
    "MAV_COLLISION_THREAT_LEVEL_NONE": 0,
    "MAV_COLLISION_THREAT_LEVEL_LOW": 1,
    "MAV_COLLISION_THREAT_LEVEL_HIGH": 2
  },
  "MAV_COMPONENT": {
    "MAV_COMP_ID_ALL": 0,
    "MAV_COMP_ID_AUTOPILOT1": 1,
    "MAV_COMP_ID_USER1": 25,
    "MAV_COMP_ID_USER2": 26,
    "MAV_COMP_ID_USER3": 27,
    "MAV_COMP_ID_USER4": 28,
    "MAV_COMP_ID_USER5": 29,
    "MAV_COMP_ID_USER6": 30,
    "MAV_COMP_ID_USER7": 31,
    "MAV_COMP_ID_USER8": 32,
    "MAV_COMP_ID_USER9": 33,
    "MAV_COMP_ID_USER10": 34,
    "MAV_COMP_ID_USER11": 35,
    "MAV_COMP_ID_USER12": 36,
    "MAV_COMP_ID_USER13": 37,
    "MAV_COMP_ID_USER14": 38,
    "MAV_COMP_ID_USER15": 39,
    "MAV_COMP_ID_USER16": 40,
    "MAV_COMP_ID_USER17": 41,
    "MAV_COMP_ID_USER18": 42,
    "MAV_COMP_ID_USER19": 43,
    "MAV_COMP_ID_USER20": 44,
    "MAV_COMP_ID_USER21": 45,
    "MAV_COMP_ID_USER22": 46,
    "MAV_COMP_ID_USER23": 47,
    "MAV_COMP_ID_USER24": 48,
    "MAV_COMP_ID_USER25": 49,
    "MAV_COMP_ID_USER26": 50,
    "MAV_COMP_ID_USER27": 51,
    "MAV_COMP_ID_USER28": 52,
    "MAV_COMP_ID_USER29": 53,
    "MAV_COMP_ID_USER30": 54,
    "MAV_COMP_ID_USER31": 55,
    "MAV_COMP_ID_USER32": 56,
    "MAV_COMP_ID_USER33": 57,
    "MAV_COMP_ID_USER34": 58,
    "MAV_COMP_ID_USER35": 59,
    "MAV_COMP_ID_USER36": 60,
    "MAV_COMP_ID_USER37": 61,
    "MAV_COMP_ID_USER38": 62,
    "MAV_COMP_ID_USER39": 63,
    "MAV_COMP_ID_USER40": 64,
    "MAV_COMP_ID_USER41": 65,
    "MAV_COMP_ID_USER42": 66,
    "MAV_COMP_ID_USER43": 67,
    "MAV_COMP_ID_TELEMETRY_RADIO": 68,
    "MAV_COMP_ID_USER45": 69,
    "MAV_COMP_ID_USER46": 70,
    "MAV_COMP_ID_USER47": 71,
    "MAV_COMP_ID_USER48": 72,
    "MAV_COMP_ID_USER49": 73,
    "MAV_COMP_ID_USER50": 74,
    "MAV_COMP_ID_USER51": 75,
    "MAV_COMP_ID_USER52": 76,
    "MAV_COMP_ID_USER53": 77,
    "MAV_COMP_ID_USER54": 78,
    "MAV_COMP_ID_USER55": 79,
    "MAV_COMP_ID_USER56": 80,
    "MAV_COMP_ID_USER57": 81,
    "MAV_COMP_ID_USER58": 82,
    "MAV_COMP_ID_USER59": 83,
    "MAV_COMP_ID_USER60": 84,
    "MAV_COMP_ID_USER61": 85,
    "MAV_COMP_ID_USER62": 86,
    "MAV_COMP_ID_USER63": 87,
    "MAV_COMP_ID_USER64": 88,
    "MAV_COMP_ID_USER65": 89,
    "MAV_COMP_ID_USER66": 90,
    "MAV_COMP_ID_USER67": 91,
    "MAV_COMP_ID_USER68": 92,
    "MAV_COMP_ID_USER69": 93,
    "MAV_COMP_ID_USER70": 94,
    "MAV_COMP_ID_USER71": 95,
    "MAV_COMP_ID_USER72": 96,
    "MAV_COMP_ID_USER73": 97,
    "MAV_COMP_ID_USER74": 98,
    "MAV_COMP_ID_USER75": 99,
    "MAV_COMP_ID_CAMERA": 100,
    "MAV_COMP_ID_CAMERA2": 101,
    "MAV_COMP_ID_CAMERA3": 102,
    "MAV_COMP_ID_CAMERA4": 103,
    "MAV_COMP_ID_CAMERA5": 104,
    "MAV_COMP_ID_CAMERA6": 105,
    "MAV_COMP_ID_RADIO": 110,
    "MAV_COMP_ID_RADIO2": 111,
    "MAV_COMP_ID_RADIO3": 112,
    "MAV_COMP_ID_SERVO1": 140,
    "MAV_COMP_ID_SERVO2": 141,
    "MAV_COMP_ID_SERVO3": 142,
    "MAV_COMP_ID_SERVO4": 143,
    "MAV_COMP_ID_SERVO5": 144,
    "MAV_COMP_ID_SERVO6": 145,
    "MAV_COMP_ID_SERVO7": 146,
    "MAV_COMP_ID_SERVO8": 147,
    "MAV_COMP_ID_SERVO9": 148,
    "MAV_COMP_ID_SERVO10": 149,
    "MAV_COMP_ID_SERVO11": 150,
    "MAV_COMP_ID_SERVO12": 151,
    "MAV_COMP_ID_SERVO13": 152,
    "MAV_COMP_ID_SERVO14": 153,
    "MAV_COMP_ID_GIMBAL": 154,
    "MAV_COMP_ID_LOG": 155,
    "MAV_COMP_ID_ADSB": 156,
    "MAV_COMP_ID_OSD": 157,
    "MAV_COMP_ID_PERIPHERAL": 158,
    "MAV_COMP_ID_QX1_GIMBAL": 159,
    "MAV_COMP_ID_FLARM": 160,
    "MAV_COMP_ID_PARACHUTE": 161,
    "MAV_COMP_ID_WINCH": 169,
    "MAV_COMP_ID_GIMBAL2": 171,
    "MAV_COMP_ID_GIMBAL3": 172,
    "MAV_COMP_ID_GIMBAL4": 173,
    "MAV_COMP_ID_GIMBAL5": 174,
    "MAV_COMP_ID_GIMBAL6": 175,
    "MAV_COMP_ID_BATTERY": 180,
    "MAV_COMP_ID_BATTERY2": 181,
    "MAV_COMP_ID_MAVCAN": 189,
    "MAV_COMP_ID_MISSIONPLANNER": 190,
    "MAV_COMP_ID_ONBOARD_COMPUTER": 191,
    "MAV_COMP_ID_ONBOARD_COMPUTER2": 192,
    "MAV_COMP_ID_ONBOARD_COMPUTER3": 193,
    "MAV_COMP_ID_ONBOARD_COMPUTER4": 194,
    "MAV_COMP_ID_PATHPLANNER": 195,
    "MAV_COMP_ID_OBSTACLE_AVOIDANCE": 196,
    "MAV_COMP_ID_VISUAL_INERTIAL_ODOMETRY": 197,
    "MAV_COMP_ID_PAIRING_MANAGER": 198,
    "MAV_COMP_ID_IMU": 200,
    "MAV_COMP_ID_IMU_2": 201,
    "MAV_COMP_ID_IMU_3": 202,
    "MAV_COMP_ID_GPS": 220,
    "MAV_COMP_ID_GPS2": 221,
    "MAV_COMP_ID_ODID_TXRX_1": 236,
    "MAV_COMP_ID_ODID_TXRX_2": 237,
    "MAV_COMP_ID_ODID_TXRX_3": 238,
    "MAV_COMP_ID_UDP_BRIDGE": 240,
    "MAV_COMP_ID_UART_BRIDGE": 241,
    "MAV_COMP_ID_TUNNEL_NODE": 242,
    "MAV_COMP_ID_ILLUMINATOR": 243,
    "MAV_COMP_ID_SYSTEM_CONTROL": 250
  },
  "MAV_DATA_STREAM": {
    "MAV_DATA_STREAM_ALL": 0,
    "MAV_DATA_STREAM_RAW_SENSORS": 1,
    "MAV_DATA_STREAM_EXTENDED_STATUS": 2,
    "MAV_DATA_STREAM_RC_CHANNELS": 3,
    "MAV_DATA_STREAM_RAW_CONTROLLER": 4,
    "MAV_DATA_STREAM_POSITION": 6,
    "MAV_DATA_STREAM_EXTRA1": 10,
    "MAV_DATA_STREAM_EXTRA2": 11,
    "MAV_DATA_STREAM_EXTRA3": 12
  },
  "MAV_DISTANCE_SENSOR": {
    "MAV_DISTANCE_SENSOR_LASER": 0,
    "MAV_DISTANCE_SENSOR_ULTRASOUND": 1,
    "MAV_DISTANCE_SENSOR_INFRARED": 2,
    "MAV_DISTANCE_SENSOR_RADAR": 3,
    "MAV_DISTANCE_SENSOR_UNKNOWN": 4
  },
  "MAV_DO_REPOSITION_FLAGS": {
    "MAV_DO_REPOSITION_FLAGS_CHANGE_MODE": 1,
    "MAV_DO_REPOSITION_FLAGS_RELATIVE_YAW": 2
  },
  "MAV_ESTIMATOR_TYPE": {
    "MAV_ESTIMATOR_TYPE_UNKNOWN": 0,
    "MAV_ESTIMATOR_TYPE_NAIVE": 1,
    "MAV_ESTIMATOR_TYPE_VISION": 2,
    "MAV_ESTIMATOR_TYPE_VIO": 3,
    "MAV_ESTIMATOR_TYPE_GPS": 4,
    "MAV_ESTIMATOR_TYPE_GPS_INS": 5,
    "MAV_ESTIMATOR_TYPE_MOCAP": 6,
    "MAV_ESTIMATOR_TYPE_LIDAR": 7,
    "MAV_ESTIMATOR_TYPE_AUTOPILOT": 8
  },
  "MAV_EVENT_CURRENT_SEQUENCE_FLAGS": {
    "MAV_EVENT_CURRENT_SEQUENCE_FLAGS_RESET": 1
  },
  "MAV_EVENT_ERROR_REASON": {
    "MAV_EVENT_ERROR_REASON_UNAVAILABLE": 0
  },
  "MAV_FRAME": {
    "MAV_FRAME_GLOBAL": 0,
    "MAV_FRAME_LOCAL_NED": 1,
    "MAV_FRAME_MISSION": 2,
    "MAV_FRAME_GLOBAL_RELATIVE_ALT": 3,
    "MAV_FRAME_LOCAL_ENU": 4,
    "MAV_FRAME_GLOBAL_INT": 5,
    "MAV_FRAME_GLOBAL_RELATIVE_ALT_INT": 6,
    "MAV_FRAME_LOCAL_OFFSET_NED": 7,
    "MAV_FRAME_BODY_NED": 8,
    "MAV_FRAME_BODY_OFFSET_NED": 9,
    "MAV_FRAME_GLOBAL_TERRAIN_ALT": 10,
    "MAV_FRAME_GLOBAL_TERRAIN_ALT_INT": 11,
    "MAV_FRAME_BODY_FRD": 12,
    "MAV_FRAME_RESERVED_13": 13,
    "MAV_FRAME_RESERVED_14": 14,
    "MAV_FRAME_RESERVED_15": 15,
    "MAV_FRAME_RESERVED_16": 16,
    "MAV_FRAME_RESERVED_17": 17,
    "MAV_FRAME_RESERVED_18": 18,
    "MAV_FRAME_RESERVED_19": 19,
    "MAV_FRAME_LOCAL_FRD": 20,
    "MAV_FRAME_LOCAL_FLU": 21
  },
  "MAV_FTP_ERR": {
    "MAV_FTP_ERR_NONE": 0,
    "MAV_FTP_ERR_FAIL": 1,
    "MAV_FTP_ERR_FAILERRNO": 2,
    "MAV_FTP_ERR_INVALIDDATASIZE": 3,
    "MAV_FTP_ERR_INVALIDSESSION": 4,
    "MAV_FTP_ERR_NOSESSIONSAVAILABLE": 5,
    "MAV_FTP_ERR_EOF": 6,
    "MAV_FTP_ERR_UNKNOWNCOMMAND": 7,
    "MAV_FTP_ERR_FILEEXISTS": 8,
    "MAV_FTP_ERR_FILEPROTECTED": 9,
    "MAV_FTP_ERR_FILENOTFOUND": 10
  },
  "MAV_FTP_OPCODE": {
    "MAV_FTP_OPCODE_NONE": 0,
    "MAV_FTP_OPCODE_TERMINATESESSION": 1,
    "MAV_FTP_OPCODE_RESETSESSION": 2,
    "MAV_FTP_OPCODE_LISTDIRECTORY": 3,
    "MAV_FTP_OPCODE_OPENFILERO": 4,
    "MAV_FTP_OPCODE_READFILE": 5,
    "MAV_FTP_OPCODE_CREATEFILE": 6,
    "MAV_FTP_OPCODE_WRITEFILE": 7,
    "MAV_FTP_OPCODE_REMOVEFILE": 8,
    "MAV_FTP_OPCODE_CREATEDIRECTORY": 9,
    "MAV_FTP_OPCODE_REMOVEDIRECTORY": 10,
    "MAV_FTP_OPCODE_OPENFILEWO": 11,
    "MAV_FTP_OPCODE_TRUNCATEFILE": 12,
    "MAV_FTP_OPCODE_RENAME": 13,
    "MAV_FTP_OPCODE_CALCFILECRC": 14,
    "MAV_FTP_OPCODE_BURSTREADFILE": 15,
    "MAV_FTP_OPCODE_LISTDIRECTORYWITHTIME": 16,
    "MAV_FTP_OPCODE_ACK": 128,
    "MAV_FTP_OPCODE_NAK": 129
  },
  "MAV_FUEL_TYPE": {
    "MAV_FUEL_TYPE_UNKNOWN": 0,
    "MAV_FUEL_TYPE_LIQUID": 1,
    "MAV_FUEL_TYPE_GAS": 2
  },
  "MAV_GENERATOR_STATUS_FLAG": {
    "MAV_GENERATOR_STATUS_FLAG_OFF": 1,
    "MAV_GENERATOR_STATUS_FLAG_READY": 2,
    "MAV_GENERATOR_STATUS_FLAG_GENERATING": 4,
    "MAV_GENERATOR_STATUS_FLAG_CHARGING": 8,
    "MAV_GENERATOR_STATUS_FLAG_REDUCED_POWER": 16,
    "MAV_GENERATOR_STATUS_FLAG_MAXPOWER": 32,
    "MAV_GENERATOR_STATUS_FLAG_OVERTEMP_WARNING": 64,
    "MAV_GENERATOR_STATUS_FLAG_OVERTEMP_FAULT": 128,
    "MAV_GENERATOR_STATUS_FLAG_ELECTRONICS_OVERTEMP_WARNING": 256,
    "MAV_GENERATOR_STATUS_FLAG_ELECTRONICS_OVERTEMP_FAULT": 512,
    "MAV_GENERATOR_STATUS_FLAG_ELECTRONICS_FAULT": 1024,
    "MAV_GENERATOR_STATUS_FLAG_POWERSOURCE_FAULT": 2048,
    "MAV_GENERATOR_STATUS_FLAG_COMMUNICATION_WARNING": 4096,
    "MAV_GENERATOR_STATUS_FLAG_COOLING_WARNING": 8192,
    "MAV_GENERATOR_STATUS_FLAG_POWER_RAIL_FAULT": 16384,
    "MAV_GENERATOR_STATUS_FLAG_OVERCURRENT_FAULT": 32768,
    "MAV_GENERATOR_STATUS_FLAG_BATTERY_OVERCHARGE_CURRENT_FAULT": 65536,
    "MAV_GENERATOR_STATUS_FLAG_OVERVOLTAGE_FAULT": 131072,
    "MAV_GENERATOR_STATUS_FLAG_BATTERY_UNDERVOLT_FAULT": 262144,
    "MAV_GENERATOR_STATUS_FLAG_START_INHIBITED": 524288,
    "MAV_GENERATOR_STATUS_FLAG_MAINTENANCE_REQUIRED": 1048576,
    "MAV_GENERATOR_STATUS_FLAG_WARMING_UP": 2097152,
    "MAV_GENERATOR_STATUS_FLAG_IDLE": 4194304
  },
  "MAV_LANDED_STATE": {
    "MAV_LANDED_STATE_UNDEFINED": 0,
    "MAV_LANDED_STATE_ON_GROUND": 1,
    "MAV_LANDED_STATE_IN_AIR": 2,
    "MAV_LANDED_STATE_TAKEOFF": 3,
    "MAV_LANDED_STATE_LANDING": 4
  },
  "MAV_MISSION_RESULT": {
    "MAV_MISSION_ACCEPTED": 0,
    "MAV_MISSION_ERROR": 1,
    "MAV_MISSION_UNSUPPORTED_FRAME": 2,
    "MAV_MISSION_UNSUPPORTED": 3,
    "MAV_MISSION_NO_SPACE": 4,
    "MAV_MISSION_INVALID": 5,
    "MAV_MISSION_INVALID_PARAM1": 6,
    "MAV_MISSION_INVALID_PARAM2": 7,
    "MAV_MISSION_INVALID_PARAM3": 8,
    "MAV_MISSION_INVALID_PARAM4": 9,
    "MAV_MISSION_INVALID_PARAM5_X": 10,
    "MAV_MISSION_INVALID_PARAM6_Y": 11,
    "MAV_MISSION_INVALID_PARAM7": 12,
    "MAV_MISSION_INVALID_SEQUENCE": 13,
    "MAV_MISSION_DENIED": 14,
    "MAV_MISSION_OPERATION_CANCELLED": 15
  },
  "MAV_MISSION_TYPE": {
    "MAV_MISSION_TYPE_MISSION": 0,
    "MAV_MISSION_TYPE_FENCE": 1,
    "MAV_MISSION_TYPE_RALLY": 2,
    "MAV_MISSION_TYPE_ALL": 255
  },
  "MAV_MODE": {
    "MAV_MODE_PREFLIGHT": 0,
    "MAV_MODE_STABILIZE_DISARMED": 80,
    "MAV_MODE_STABILIZE_ARMED": 208,
    "MAV_MODE_MANUAL_DISARMED": 64,
    "MAV_MODE_MANUAL_ARMED": 192,
    "MAV_MODE_GUIDED_DISARMED": 88,
    "MAV_MODE_GUIDED_ARMED": 216,
    "MAV_MODE_AUTO_DISARMED": 92,
    "MAV_MODE_AUTO_ARMED": 220,
    "MAV_MODE_TEST_DISARMED": 66,
    "MAV_MODE_TEST_ARMED": 194
  },
  "MAV_MODE_FLAG": {
    "MAV_MODE_FLAG_SAFETY_ARMED": 128,
    "MAV_MODE_FLAG_MANUAL_INPUT_ENABLED": 64,
    "MAV_MODE_FLAG_HIL_ENABLED": 32,
    "MAV_MODE_FLAG_STABILIZE_ENABLED": 16,
    "MAV_MODE_FLAG_GUIDED_ENABLED": 8,
    "MAV_MODE_FLAG_AUTO_ENABLED": 4,
    "MAV_MODE_FLAG_TEST_ENABLED": 2,
    "MAV_MODE_FLAG_CUSTOM_MODE_ENABLED": 1
  },
  "MAV_MODE_FLAG_DECODE_POSITION": {
    "MAV_MODE_FLAG_DECODE_POSITION_SAFETY": 128,
    "MAV_MODE_FLAG_DECODE_POSITION_MANUAL": 64,
    "MAV_MODE_FLAG_DECODE_POSITION_HIL": 32,
    "MAV_MODE_FLAG_DECODE_POSITION_STABILIZE": 16,
    "MAV_MODE_FLAG_DECODE_POSITION_GUIDED": 8,
    "MAV_MODE_FLAG_DECODE_POSITION_AUTO": 4,
    "MAV_MODE_FLAG_DECODE_POSITION_TEST": 2,
    "MAV_MODE_FLAG_DECODE_POSITION_CUSTOM_MODE": 1
  },
  "MAV_MODE_GIMBAL": {
    "MAV_MODE_GIMBAL_UNINITIALIZED": 0,
    "MAV_MODE_GIMBAL_CALIBRATING_PITCH": 1,
    "MAV_MODE_GIMBAL_CALIBRATING_ROLL": 2,
    "MAV_MODE_GIMBAL_CALIBRATING_YAW": 3,
    "MAV_MODE_GIMBAL_INITIALIZED": 4,
    "MAV_MODE_GIMBAL_ACTIVE": 5,
    "MAV_MODE_GIMBAL_RATE_CMD_TIMEOUT": 6
  },
  "MAV_MODE_PROPERTY": {
    "MAV_MODE_PROPERTY_ADVANCED": 1,
    "MAV_MODE_PROPERTY_NOT_USER_SELECTABLE": 2,
    "MAV_MODE_PROPERTY_AUTO_MODE": 4
  },
  "MAV_MOUNT_MODE": {
    "MAV_MOUNT_MODE_RETRACT": 0,
    "MAV_MOUNT_MODE_NEUTRAL": 1,
    "MAV_MOUNT_MODE_MAVLINK_TARGETING": 2,
    "MAV_MOUNT_MODE_RC_TARGETING": 3,
    "MAV_MOUNT_MODE_GPS_POINT": 4,
    "MAV_MOUNT_MODE_SYSID_TARGET": 5,
    "MAV_MOUNT_MODE_HOME_LOCATION": 6,
    "MAV_MOUNT_MODE_WPNEXT_OFFSET": 7
  },
  "MAV_ODID_ARM_STATUS": {
    "MAV_ODID_ARM_STATUS_GOOD_TO_ARM": 0,
    "MAV_ODID_ARM_STATUS_PRE_ARM_FAIL_GENERIC": 1
  },
  "MAV_ODID_AUTH_TYPE": {
    "MAV_ODID_AUTH_TYPE_NONE": 0,
    "MAV_ODID_AUTH_TYPE_UAS_ID_SIGNATURE": 1,
    "MAV_ODID_AUTH_TYPE_OPERATOR_ID_SIGNATURE": 2,
    "MAV_ODID_AUTH_TYPE_MESSAGE_SET_SIGNATURE": 3,
    "MAV_ODID_AUTH_TYPE_NETWORK_REMOTE_ID": 4,
    "MAV_ODID_AUTH_TYPE_SPECIFIC_AUTHENTICATION": 5
  },
  "MAV_ODID_CATEGORY_EU": {
    "MAV_ODID_CATEGORY_EU_UNDECLARED": 0,
    "MAV_ODID_CATEGORY_EU_OPEN": 1,
    "MAV_ODID_CATEGORY_EU_SPECIFIC": 2,
    "MAV_ODID_CATEGORY_EU_CERTIFIED": 3
  },
  "MAV_ODID_CLASS_EU": {
    "MAV_ODID_CLASS_EU_UNDECLARED": 0,
    "MAV_ODID_CLASS_EU_CLASS_0": 1,
    "MAV_ODID_CLASS_EU_CLASS_1": 2,
    "MAV_ODID_CLASS_EU_CLASS_2": 3,
    "MAV_ODID_CLASS_EU_CLASS_3": 4,
    "MAV_ODID_CLASS_EU_CLASS_4": 5,
    "MAV_ODID_CLASS_EU_CLASS_5": 6,
    "MAV_ODID_CLASS_EU_CLASS_6": 7
  },
  "MAV_ODID_CLASSIFICATION_TYPE": {
    "MAV_ODID_CLASSIFICATION_TYPE_UNDECLARED": 0,
    "MAV_ODID_CLASSIFICATION_TYPE_EU": 1
  },
  "MAV_ODID_DESC_TYPE": {
    "MAV_ODID_DESC_TYPE_TEXT": 0,
    "MAV_ODID_DESC_TYPE_EMERGENCY": 1,
    "MAV_ODID_DESC_TYPE_EXTENDED_STATUS": 2
  },
  "MAV_ODID_HEIGHT_REF": {
    "MAV_ODID_HEIGHT_REF_OVER_TAKEOFF": 0,
    "MAV_ODID_HEIGHT_REF_OVER_GROUND": 1
  },
  "MAV_ODID_HOR_ACC": {
    "MAV_ODID_HOR_ACC_UNKNOWN": 0,
    "MAV_ODID_HOR_ACC_10NM": 1,
    "MAV_ODID_HOR_ACC_4NM": 2,
    "MAV_ODID_HOR_ACC_2NM": 3,
    "MAV_ODID_HOR_ACC_1NM": 4,
    "MAV_ODID_HOR_ACC_0_5NM": 5,
    "MAV_ODID_HOR_ACC_0_3NM": 6,
    "MAV_ODID_HOR_ACC_0_1NM": 7,
    "MAV_ODID_HOR_ACC_0_05NM": 8,
    "MAV_ODID_HOR_ACC_30_METER": 9,
    "MAV_ODID_HOR_ACC_10_METER": 10,
    "MAV_ODID_HOR_ACC_3_METER": 11,
    "MAV_ODID_HOR_ACC_1_METER": 12
  },
  "MAV_ODID_ID_TYPE": {
    "MAV_ODID_ID_TYPE_NONE": 0,
    "MAV_ODID_ID_TYPE_SERIAL_NUMBER": 1,
    "MAV_ODID_ID_TYPE_CAA_REGISTRATION_ID": 2,
    "MAV_ODID_ID_TYPE_UTM_ASSIGNED_UUID": 3,
    "MAV_ODID_ID_TYPE_SPECIFIC_SESSION_ID": 4
  },
  "MAV_ODID_OPERATOR_ID_TYPE": {
    "MAV_ODID_OPERATOR_ID_TYPE_CAA": 0
  },
  "MAV_ODID_OPERATOR_LOCATION_TYPE": {
    "MAV_ODID_OPERATOR_LOCATION_TYPE_TAKEOFF": 0,
    "MAV_ODID_OPERATOR_LOCATION_TYPE_LIVE_GNSS": 1,
    "MAV_ODID_OPERATOR_LOCATION_TYPE_FIXED": 2
  },
  "MAV_ODID_SPEED_ACC": {
    "MAV_ODID_SPEED_ACC_UNKNOWN": 0,
    "MAV_ODID_SPEED_ACC_10_METERS_PER_SECOND": 1,
    "MAV_ODID_SPEED_ACC_3_METERS_PER_SECOND": 2,
    "MAV_ODID_SPEED_ACC_1_METERS_PER_SECOND": 3,
    "MAV_ODID_SPEED_ACC_0_3_METERS_PER_SECOND": 4
  },
  "MAV_ODID_STATUS": {
    "MAV_ODID_STATUS_UNDECLARED": 0,
    "MAV_ODID_STATUS_GROUND": 1,
    "MAV_ODID_STATUS_AIRBORNE": 2,
    "MAV_ODID_STATUS_EMERGENCY": 3,
    "MAV_ODID_STATUS_REMOTE_ID_SYSTEM_FAILURE": 4
  },
  "MAV_ODID_TIME_ACC": {
    "MAV_ODID_TIME_ACC_UNKNOWN": 0,
    "MAV_ODID_TIME_ACC_0_1_SECOND": 1,
    "MAV_ODID_TIME_ACC_0_2_SECOND": 2,
    "MAV_ODID_TIME_ACC_0_3_SECOND": 3,
    "MAV_ODID_TIME_ACC_0_4_SECOND": 4,
    "MAV_ODID_TIME_ACC_0_5_SECOND": 5,
    "MAV_ODID_TIME_ACC_0_6_SECOND": 6,
    "MAV_ODID_TIME_ACC_0_7_SECOND": 7,
    "MAV_ODID_TIME_ACC_0_8_SECOND": 8,
    "MAV_ODID_TIME_ACC_0_9_SECOND": 9,
    "MAV_ODID_TIME_ACC_1_0_SECOND": 10,
    "MAV_ODID_TIME_ACC_1_1_SECOND": 11,
    "MAV_ODID_TIME_ACC_1_2_SECOND": 12,
    "MAV_ODID_TIME_ACC_1_3_SECOND": 13,
    "MAV_ODID_TIME_ACC_1_4_SECOND": 14,
    "MAV_ODID_TIME_ACC_1_5_SECOND": 15
  },
  "MAV_ODID_UA_TYPE": {
    "MAV_ODID_UA_TYPE_NONE": 0,
    "MAV_ODID_UA_TYPE_AEROPLANE": 1,
    "MAV_ODID_UA_TYPE_HELICOPTER_OR_MULTIROTOR": 2,
    "MAV_ODID_UA_TYPE_GYROPLANE": 3,
    "MAV_ODID_UA_TYPE_HYBRID_LIFT": 4,
    "MAV_ODID_UA_TYPE_ORNITHOPTER": 5,
    "MAV_ODID_UA_TYPE_GLIDER": 6,
    "MAV_ODID_UA_TYPE_KITE": 7,
    "MAV_ODID_UA_TYPE_FREE_BALLOON": 8,
    "MAV_ODID_UA_TYPE_CAPTIVE_BALLOON": 9,
    "MAV_ODID_UA_TYPE_AIRSHIP": 10,
    "MAV_ODID_UA_TYPE_FREE_FALL_PARACHUTE": 11,
    "MAV_ODID_UA_TYPE_ROCKET": 12,
    "MAV_ODID_UA_TYPE_TETHERED_POWERED_AIRCRAFT": 13,
    "MAV_ODID_UA_TYPE_GROUND_OBSTACLE": 14,
    "MAV_ODID_UA_TYPE_OTHER": 15
  },
  "MAV_ODID_VER_ACC": {
    "MAV_ODID_VER_ACC_UNKNOWN": 0,
    "MAV_ODID_VER_ACC_150_METER": 1,
    "MAV_ODID_VER_ACC_45_METER": 2,
    "MAV_ODID_VER_ACC_25_METER": 3,
    "MAV_ODID_VER_ACC_10_METER": 4,
    "MAV_ODID_VER_ACC_3_METER": 5,
    "MAV_ODID_VER_ACC_1_METER": 6
  },
  "MAV_PARAM_ERROR": {
    "MAV_PARAM_ERROR_NO_ERROR": 0,
    "MAV_PARAM_ERROR_DOES_NOT_EXIST": 1,
    "MAV_PARAM_ERROR_VALUE_OUT_OF_RANGE": 2,
    "MAV_PARAM_ERROR_PERMISSION_DENIED": 3,
    "MAV_PARAM_ERROR_COMPONENT_NOT_FOUND": 4,
    "MAV_PARAM_ERROR_READ_ONLY": 5,
    "MAV_PARAM_ERROR_TYPE_UNSUPPORTED": 6,
    "MAV_PARAM_ERROR_TYPE_MISMATCH": 7,
    "MAV_PARAM_ERROR_READ_FAIL": 8
  },
  "MAV_PARAM_EXT_TYPE": {
    "MAV_PARAM_EXT_TYPE_UINT8": 1,
    "MAV_PARAM_EXT_TYPE_INT8": 2,
    "MAV_PARAM_EXT_TYPE_UINT16": 3,
    "MAV_PARAM_EXT_TYPE_INT16": 4,
    "MAV_PARAM_EXT_TYPE_UINT32": 5,
    "MAV_PARAM_EXT_TYPE_INT32": 6,
    "MAV_PARAM_EXT_TYPE_UINT64": 7,
    "MAV_PARAM_EXT_TYPE_INT64": 8,
    "MAV_PARAM_EXT_TYPE_REAL32": 9,
    "MAV_PARAM_EXT_TYPE_REAL64": 10,
    "MAV_PARAM_EXT_TYPE_CUSTOM": 11
  },
  "MAV_PARAM_TYPE": {
    "MAV_PARAM_TYPE_UINT8": 1,
    "MAV_PARAM_TYPE_INT8": 2,
    "MAV_PARAM_TYPE_UINT16": 3,
    "MAV_PARAM_TYPE_INT16": 4,
    "MAV_PARAM_TYPE_UINT32": 5,
    "MAV_PARAM_TYPE_INT32": 6,
    "MAV_PARAM_TYPE_UINT64": 7,
    "MAV_PARAM_TYPE_INT64": 8,
    "MAV_PARAM_TYPE_REAL32": 9,
    "MAV_PARAM_TYPE_REAL64": 10
  },
  "MAV_POWER_STATUS": {
    "MAV_POWER_STATUS_BRICK_VALID": 1,
    "MAV_POWER_STATUS_SERVO_VALID": 2,
    "MAV_POWER_STATUS_USB_CONNECTED": 4,
    "MAV_POWER_STATUS_PERIPH_OVERCURRENT": 8,
    "MAV_POWER_STATUS_PERIPH_HIPOWER_OVERCURRENT": 16,
    "MAV_POWER_STATUS_CHANGED": 32
  },
  "MAV_PROTOCOL_CAPABILITY": {
    "MAV_PROTOCOL_CAPABILITY_MISSION_FLOAT": 1,
    "MAV_PROTOCOL_CAPABILITY_PARAM_FLOAT": 2,
    "MAV_PROTOCOL_CAPABILITY_MISSION_INT": 4,
    "MAV_PROTOCOL_CAPABILITY_COMMAND_INT": 8,
    "MAV_PROTOCOL_CAPABILITY_PARAM_ENCODE_BYTEWISE": 16,
    "MAV_PROTOCOL_CAPABILITY_FTP": 32,
    "MAV_PROTOCOL_CAPABILITY_SET_ATTITUDE_TARGET": 64,
    "MAV_PROTOCOL_CAPABILITY_SET_POSITION_TARGET_LOCAL_NED": 128,
    "MAV_PROTOCOL_CAPABILITY_SET_POSITION_TARGET_GLOBAL_INT": 256,
    "MAV_PROTOCOL_CAPABILITY_TERRAIN": 512,
    "MAV_PROTOCOL_CAPABILITY_RESERVED3": 1024,
    "MAV_PROTOCOL_CAPABILITY_FLIGHT_TERMINATION": 2048,
    "MAV_PROTOCOL_CAPABILITY_COMPASS_CALIBRATION": 4096,
    "MAV_PROTOCOL_CAPABILITY_MAVLINK2": 8192,
    "MAV_PROTOCOL_CAPABILITY_MISSION_FENCE": 16384,
    "MAV_PROTOCOL_CAPABILITY_MISSION_RALLY": 32768,
    "MAV_PROTOCOL_CAPABILITY_RESERVED2": 65536,
    "MAV_PROTOCOL_CAPABILITY_PARAM_ENCODE_C_CAST": 131072,
    "MAV_PROTOCOL_CAPABILITY_COMPONENT_IMPLEMENTS_GIMBAL_MANAGER": 262144,
    "MAV_PROTOCOL_CAPABILITY_COMPONENT_ACCEPTS_GCS_CONTROL": 524288,
    "MAV_PROTOCOL_CAPABILITY_GRIPPER": 1048576
  },
  "MAV_REMOTE_LOG_DATA_BLOCK_COMMANDS": {
    "MAV_REMOTE_LOG_DATA_BLOCK_STOP": 2147483645,
    "MAV_REMOTE_LOG_DATA_BLOCK_START": 2147483646
  },
  "MAV_REMOTE_LOG_DATA_BLOCK_STATUSES": {
    "MAV_REMOTE_LOG_DATA_BLOCK_NACK": 0,
    "MAV_REMOTE_LOG_DATA_BLOCK_ACK": 1
  },
  "MAV_RESULT": {
    "MAV_RESULT_ACCEPTED": 0,
    "MAV_RESULT_TEMPORARILY_REJECTED": 1,
    "MAV_RESULT_DENIED": 2,
    "MAV_RESULT_UNSUPPORTED": 3,
    "MAV_RESULT_FAILED": 4,
    "MAV_RESULT_IN_PROGRESS": 5,
    "MAV_RESULT_CANCELLED": 6,
    "MAV_RESULT_COMMAND_LONG_ONLY": 7,
    "MAV_RESULT_COMMAND_INT_ONLY": 8,
    "MAV_RESULT_COMMAND_UNSUPPORTED_MAV_FRAME": 9,
    "MAV_RESULT_NOT_IN_CONTROL": 10
  },
  "MAV_ROI": {
    "MAV_ROI_NONE": 0,
    "MAV_ROI_WPNEXT": 1,
    "MAV_ROI_WPINDEX": 2,
    "MAV_ROI_LOCATION": 3,
    "MAV_ROI_TARGET": 4
  },
  "MAV_SENSOR_ORIENTATION": {
    "MAV_SENSOR_ROTATION_NONE": 0,
    "MAV_SENSOR_ROTATION_YAW_45": 1,
    "MAV_SENSOR_ROTATION_YAW_90": 2,
    "MAV_SENSOR_ROTATION_YAW_135": 3,
    "MAV_SENSOR_ROTATION_YAW_180": 4,
    "MAV_SENSOR_ROTATION_YAW_225": 5,
    "MAV_SENSOR_ROTATION_YAW_270": 6,
    "MAV_SENSOR_ROTATION_YAW_315": 7,
    "MAV_SENSOR_ROTATION_ROLL_180": 8,
    "MAV_SENSOR_ROTATION_ROLL_180_YAW_45": 9,
    "MAV_SENSOR_ROTATION_ROLL_180_YAW_90": 10,
    "MAV_SENSOR_ROTATION_ROLL_180_YAW_135": 11,
    "MAV_SENSOR_ROTATION_PITCH_180": 12,
    "MAV_SENSOR_ROTATION_ROLL_180_YAW_225": 13,
    "MAV_SENSOR_ROTATION_ROLL_180_YAW_270": 14,
    "MAV_SENSOR_ROTATION_ROLL_180_YAW_315": 15,
    "MAV_SENSOR_ROTATION_ROLL_90": 16,
    "MAV_SENSOR_ROTATION_ROLL_90_YAW_45": 17,
    "MAV_SENSOR_ROTATION_ROLL_90_YAW_90": 18,
    "MAV_SENSOR_ROTATION_ROLL_90_YAW_135": 19,
    "MAV_SENSOR_ROTATION_ROLL_270": 20,
    "MAV_SENSOR_ROTATION_ROLL_270_YAW_45": 21,
    "MAV_SENSOR_ROTATION_ROLL_270_YAW_90": 22,
    "MAV_SENSOR_ROTATION_ROLL_270_YAW_135": 23,
    "MAV_SENSOR_ROTATION_PITCH_90": 24,
    "MAV_SENSOR_ROTATION_PITCH_270": 25,
    "MAV_SENSOR_ROTATION_PITCH_180_YAW_90": 26,
    "MAV_SENSOR_ROTATION_PITCH_180_YAW_270": 27,
    "MAV_SENSOR_ROTATION_ROLL_90_PITCH_90": 28,
    "MAV_SENSOR_ROTATION_ROLL_180_PITCH_90": 29,
    "MAV_SENSOR_ROTATION_ROLL_270_PITCH_90": 30,
    "MAV_SENSOR_ROTATION_ROLL_90_PITCH_180": 31,
    "MAV_SENSOR_ROTATION_ROLL_270_PITCH_180": 32,
    "MAV_SENSOR_ROTATION_ROLL_90_PITCH_270": 33,
    "MAV_SENSOR_ROTATION_ROLL_180_PITCH_270": 34,
    "MAV_SENSOR_ROTATION_ROLL_270_PITCH_270": 35,
    "MAV_SENSOR_ROTATION_ROLL_90_PITCH_180_YAW_90": 36,
    "MAV_SENSOR_ROTATION_ROLL_90_YAW_270": 37,
    "MAV_SENSOR_ROTATION_ROLL_90_PITCH_68_YAW_293": 38,
    "MAV_SENSOR_ROTATION_PITCH_315": 39,
    "MAV_SENSOR_ROTATION_ROLL_90_PITCH_315": 40,
    "MAV_SENSOR_ROTATION_CUSTOM": 100
  },
  "MAV_SEVERITY": {
    "MAV_SEVERITY_EMERGENCY": 0,
    "MAV_SEVERITY_ALERT": 1,
    "MAV_SEVERITY_CRITICAL": 2,
    "MAV_SEVERITY_ERROR": 3,
    "MAV_SEVERITY_WARNING": 4,
    "MAV_SEVERITY_NOTICE": 5,
    "MAV_SEVERITY_INFO": 6,
    "MAV_SEVERITY_DEBUG": 7
  },
  "MAV_STANDARD_MODE": {
    "MAV_STANDARD_MODE_NON_STANDARD": 0,
    "MAV_STANDARD_MODE_POSITION_HOLD": 1,
    "MAV_STANDARD_MODE_ORBIT": 2,
    "MAV_STANDARD_MODE_CRUISE": 3,
    "MAV_STANDARD_MODE_ALTITUDE_HOLD": 4,
    "MAV_STANDARD_MODE_SAFE_RECOVERY": 5,
    "MAV_STANDARD_MODE_MISSION": 6,
    "MAV_STANDARD_MODE_LAND": 7,
    "MAV_STANDARD_MODE_TAKEOFF": 8
  },
  "MAV_STATE": {
    "MAV_STATE_UNINIT": 0,
    "MAV_STATE_BOOT": 1,
    "MAV_STATE_CALIBRATING": 2,
    "MAV_STATE_STANDBY": 3,
    "MAV_STATE_ACTIVE": 4,
    "MAV_STATE_CRITICAL": 5,
    "MAV_STATE_EMERGENCY": 6,
    "MAV_STATE_POWEROFF": 7,
    "MAV_STATE_FLIGHT_TERMINATION": 8
  },
  "MAV_SYS_STATUS_SENSOR": {
    "MAV_SYS_STATUS_SENSOR_3D_GYRO": 1,
    "MAV_SYS_STATUS_SENSOR_3D_ACCEL": 2,
    "MAV_SYS_STATUS_SENSOR_3D_MAG": 4,
    "MAV_SYS_STATUS_SENSOR_ABSOLUTE_PRESSURE": 8,
    "MAV_SYS_STATUS_SENSOR_DIFFERENTIAL_PRESSURE": 16,
    "MAV_SYS_STATUS_SENSOR_GPS": 32,
    "MAV_SYS_STATUS_SENSOR_OPTICAL_FLOW": 64,
    "MAV_SYS_STATUS_SENSOR_VISION_POSITION": 128,
    "MAV_SYS_STATUS_SENSOR_LASER_POSITION": 256,
    "MAV_SYS_STATUS_SENSOR_EXTERNAL_GROUND_TRUTH": 512,
    "MAV_SYS_STATUS_SENSOR_ANGULAR_RATE_CONTROL": 1024,
    "MAV_SYS_STATUS_SENSOR_ATTITUDE_STABILIZATION": 2048,
    "MAV_SYS_STATUS_SENSOR_YAW_POSITION": 4096,
    "MAV_SYS_STATUS_SENSOR_Z_ALTITUDE_CONTROL": 8192,
    "MAV_SYS_STATUS_SENSOR_XY_POSITION_CONTROL": 16384,
    "MAV_SYS_STATUS_SENSOR_MOTOR_OUTPUTS": 32768,
    "MAV_SYS_STATUS_SENSOR_RC_RECEIVER": 65536,
    "MAV_SYS_STATUS_SENSOR_3D_GYRO2": 131072,
    "MAV_SYS_STATUS_SENSOR_3D_ACCEL2": 262144,
    "MAV_SYS_STATUS_SENSOR_3D_MAG2": 524288,
    "MAV_SYS_STATUS_GEOFENCE": 1048576,
    "MAV_SYS_STATUS_AHRS": 2097152,
    "MAV_SYS_STATUS_TERRAIN": 4194304,
    "MAV_SYS_STATUS_REVERSE_MOTOR": 8388608,
    "MAV_SYS_STATUS_LOGGING": 16777216,
    "MAV_SYS_STATUS_SENSOR_BATTERY": 33554432,
    "MAV_SYS_STATUS_SENSOR_PROXIMITY": 67108864,
    "MAV_SYS_STATUS_SENSOR_SATCOM": 134217728,
    "MAV_SYS_STATUS_PREARM_CHECK": 268435456,
    "MAV_SYS_STATUS_OBSTACLE_AVOIDANCE": 536870912,
    "MAV_SYS_STATUS_SENSOR_PROPULSION": 1073741824,
    "MAV_SYS_STATUS_EXTENSION_USED": 2147483648
  },
  "MAV_SYS_STATUS_SENSOR_EXTENDED": {
    "MAV_SYS_STATUS_RECOVERY_SYSTEM": 1,
    "MAV_SYS_STATUS_SENSOR_LEAK": 2,
    "MAV_SYS_STATUS_SENSOR_3D_GYRO3": 4,
    "MAV_SYS_STATUS_SENSOR_3D_ACCEL3": 8,
    "MAV_SYS_STATUS_SENSOR_3D_GYRO4": 16,
    "MAV_SYS_STATUS_SENSOR_3D_ACCEL4": 32,
    "MAV_SYS_STATUS_SENSOR_3D_MAG3": 64,
    "MAV_SYS_STATUS_SENSOR_3D_MAG4": 128
  },
  "MAV_TUNNEL_PAYLOAD_TYPE": {
    "MAV_TUNNEL_PAYLOAD_TYPE_UNKNOWN": 0,
    "MAV_TUNNEL_PAYLOAD_TYPE_STORM32_RESERVED0": 200,
    "MAV_TUNNEL_PAYLOAD_TYPE_STORM32_RESERVED1": 201,
    "MAV_TUNNEL_PAYLOAD_TYPE_STORM32_RESERVED2": 202,
    "MAV_TUNNEL_PAYLOAD_TYPE_STORM32_RESERVED3": 203,
    "MAV_TUNNEL_PAYLOAD_TYPE_STORM32_RESERVED4": 204,
    "MAV_TUNNEL_PAYLOAD_TYPE_STORM32_RESERVED5": 205,
    "MAV_TUNNEL_PAYLOAD_TYPE_STORM32_RESERVED6": 206,
    "MAV_TUNNEL_PAYLOAD_TYPE_STORM32_RESERVED7": 207,
    "MAV_TUNNEL_PAYLOAD_TYPE_STORM32_RESERVED8": 208,
    "MAV_TUNNEL_PAYLOAD_TYPE_STORM32_RESERVED9": 209,
    "MAV_TUNNEL_PAYLOAD_TYPE_MODALAI_REMOTE_OSD": 210,
    "MAV_TUNNEL_PAYLOAD_TYPE_MODALAI_ESC_UART_PASSTHRU": 211,
    "MAV_TUNNEL_PAYLOAD_TYPE_MODALAI_IO_UART_PASSTHRU": 212
  },
  "MAV_TYPE": {
    "MAV_TYPE_GENERIC": 0,
    "MAV_TYPE_FIXED_WING": 1,
    "MAV_TYPE_QUADROTOR": 2,
    "MAV_TYPE_COAXIAL": 3,
    "MAV_TYPE_HELICOPTER": 4,
    "MAV_TYPE_ANTENNA_TRACKER": 5,
    "MAV_TYPE_GCS": 6,
    "MAV_TYPE_AIRSHIP": 7,
    "MAV_TYPE_FREE_BALLOON": 8,
    "MAV_TYPE_ROCKET": 9,
    "MAV_TYPE_GROUND_ROVER": 10,
    "MAV_TYPE_SURFACE_BOAT": 11,
    "MAV_TYPE_SUBMARINE": 12,
    "MAV_TYPE_HEXAROTOR": 13,
    "MAV_TYPE_OCTOROTOR": 14,
    "MAV_TYPE_TRICOPTER": 15,
    "MAV_TYPE_FLAPPING_WING": 16,
    "MAV_TYPE_KITE": 17,
    "MAV_TYPE_ONBOARD_CONTROLLER": 18,
    "MAV_TYPE_VTOL_TAILSITTER_DUOROTOR": 19,
    "MAV_TYPE_VTOL_TAILSITTER_QUADROTOR": 20,
    "MAV_TYPE_VTOL_TILTROTOR": 21,
    "MAV_TYPE_VTOL_FIXEDROTOR": 22,
    "MAV_TYPE_VTOL_TAILSITTER": 23,
    "MAV_TYPE_VTOL_TILTWING": 24,
    "MAV_TYPE_VTOL_RESERVED5": 25,
    "MAV_TYPE_GIMBAL": 26,
    "MAV_TYPE_ADSB": 27,
    "MAV_TYPE_PARAFOIL": 28,
    "MAV_TYPE_DODECAROTOR": 29,
    "MAV_TYPE_CAMERA": 30,
    "MAV_TYPE_CHARGING_STATION": 31,
    "MAV_TYPE_FLARM": 32,
    "MAV_TYPE_SERVO": 33,
    "MAV_TYPE_ODID": 34,
    "MAV_TYPE_DECAROTOR": 35,
    "MAV_TYPE_BATTERY": 36,
    "MAV_TYPE_PARACHUTE": 37,
    "MAV_TYPE_LOG": 38,
    "MAV_TYPE_OSD": 39,
    "MAV_TYPE_IMU": 40,
    "MAV_TYPE_GPS": 41,
    "MAV_TYPE_WINCH": 42,
    "MAV_TYPE_GENERIC_MULTIROTOR": 43,
    "MAV_TYPE_ILLUMINATOR": 44,
    "MAV_TYPE_SPACECRAFT_ORBITER": 45,
    "MAV_TYPE_GROUND_QUADRUPED": 46,
    "MAV_TYPE_VTOL_GYRODYNE": 47,
    "MAV_TYPE_GRIPPER": 48,
    "MAV_TYPE_RADIO": 49
  },
  "MAV_VTOL_STATE": {
    "MAV_VTOL_STATE_UNDEFINED": 0,
    "MAV_VTOL_STATE_TRANSITION_TO_FW": 1,
    "MAV_VTOL_STATE_TRANSITION_TO_MC": 2,
    "MAV_VTOL_STATE_MC": 3,
    "MAV_VTOL_STATE_FW": 4
  },
  "MAV_WINCH_STATUS_FLAG": {
    "MAV_WINCH_STATUS_HEALTHY": 1,
    "MAV_WINCH_STATUS_FULLY_RETRACTED": 2,
    "MAV_WINCH_STATUS_MOVING": 4,
    "MAV_WINCH_STATUS_CLUTCH_DISENGAGED": 8,
    "MAV_WINCH_STATUS_LOCKED": 16,
    "MAV_WINCH_STATUS_DROPPING": 32,
    "MAV_WINCH_STATUS_ARRESTING": 64,
    "MAV_WINCH_STATUS_GROUND_SENSE": 128,
    "MAV_WINCH_STATUS_RETRACTING": 256,
    "MAV_WINCH_STATUS_REDELIVER": 512,
    "MAV_WINCH_STATUS_ABANDON_LINE": 1024,
    "MAV_WINCH_STATUS_LOCKING": 2048,
    "MAV_WINCH_STATUS_LOAD_LINE": 4096,
    "MAV_WINCH_STATUS_LOAD_PAYLOAD": 8192
  },
  "MAVLINK_DATA_STREAM_TYPE": {
    "MAVLINK_DATA_STREAM_IMG_JPEG": 0,
    "MAVLINK_DATA_STREAM_IMG_BMP": 1,
    "MAVLINK_DATA_STREAM_IMG_RAW8U": 2,
    "MAVLINK_DATA_STREAM_IMG_RAW32U": 3,
    "MAVLINK_DATA_STREAM_IMG_PGM": 4,
    "MAVLINK_DATA_STREAM_IMG_PNG": 5
  },
  "MISSION_STATE": {
    "MISSION_STATE_UNKNOWN": 0,
    "MISSION_STATE_NO_MISSION": 1,
    "MISSION_STATE_NOT_STARTED": 2,
    "MISSION_STATE_ACTIVE": 3,
    "MISSION_STATE_PAUSED": 4,
    "MISSION_STATE_COMPLETE": 5
  },
  "MOTOR_TEST_ORDER": {
    "MOTOR_TEST_ORDER_DEFAULT": 0,
    "MOTOR_TEST_ORDER_SEQUENCE": 1,
    "MOTOR_TEST_ORDER_BOARD": 2
  },
  "MOTOR_TEST_THROTTLE_TYPE": {
    "MOTOR_TEST_THROTTLE_PERCENT": 0,
    "MOTOR_TEST_THROTTLE_PWM": 1,
    "MOTOR_TEST_THROTTLE_PILOT": 2,
    "MOTOR_TEST_COMPASS_CAL": 3
  },
  "NAV_TAKEOFF_FLAGS": {
    "NAV_TAKEOFF_FLAGS_HORIZONTAL_POSITION_NOT_REQUIRED": 1
  },
  "NAV_VTOL_LAND_OPTIONS": {
    "NAV_VTOL_LAND_OPTIONS_DEFAULT": 0,
    "NAV_VTOL_LAND_OPTIONS_FW_SPIRAL_APPROACH": 1,
    "NAV_VTOL_LAND_OPTIONS_FW_APPROACH": 2
  },
  "ORBIT_YAW_BEHAVIOUR": {
    "ORBIT_YAW_BEHAVIOUR_HOLD_FRONT_TO_CIRCLE_CENTER": 0,
    "ORBIT_YAW_BEHAVIOUR_HOLD_INITIAL_HEADING": 1,
    "ORBIT_YAW_BEHAVIOUR_UNCONTROLLED": 2,
    "ORBIT_YAW_BEHAVIOUR_HOLD_FRONT_TANGENT_TO_CIRCLE": 3,
    "ORBIT_YAW_BEHAVIOUR_RC_CONTROLLED": 4,
    "ORBIT_YAW_BEHAVIOUR_UNCHANGED": 5
  },
  "OSD_PARAM_CONFIG_ERROR": {
    "OSD_PARAM_SUCCESS": 0,
    "OSD_PARAM_INVALID_SCREEN": 1,
    "OSD_PARAM_INVALID_PARAMETER_INDEX": 2,
    "OSD_PARAM_INVALID_PARAMETER": 3
  },
  "OSD_PARAM_CONFIG_TYPE": {
    "OSD_PARAM_NONE": 0,
    "OSD_PARAM_SERIAL_PROTOCOL": 1,
    "OSD_PARAM_SERVO_FUNCTION": 2,
    "OSD_PARAM_AUX_FUNCTION": 3,
    "OSD_PARAM_FLIGHT_MODE": 4,
    "OSD_PARAM_FAILSAFE_ACTION": 5,
    "OSD_PARAM_FAILSAFE_ACTION_1": 6,
    "OSD_PARAM_FAILSAFE_ACTION_2": 7,
    "OSD_PARAM_NUM_TYPES": 8
  },
  "PARACHUTE_ACTION": {
    "PARACHUTE_DISABLE": 0,
    "PARACHUTE_ENABLE": 1,
    "PARACHUTE_RELEASE": 2
  },
  "PARAM_ACK": {
    "PARAM_ACK_ACCEPTED": 0,
    "PARAM_ACK_VALUE_UNSUPPORTED": 1,
    "PARAM_ACK_FAILED": 2,
    "PARAM_ACK_IN_PROGRESS": 3
  },
  "PID_TUNING_AXIS": {
    "PID_TUNING_ROLL": 1,
    "PID_TUNING_PITCH": 2,
    "PID_TUNING_YAW": 3,
    "PID_TUNING_ACCZ": 4,
    "PID_TUNING_STEER": 5,
    "PID_TUNING_LANDING": 6,
    "PID_TUNING_WHEEL_LEFT": 7,
    "PID_TUNING_WHEEL_RIGHT": 8,
    "PID_TUNING_SAIL_HEEL": 9,
    "PID_TUNING_VEL_NORTH": 10,
    "PID_TUNING_VEL_EAST": 11,
    "PID_TUNING_VEL_DOWN": 12,
    "PID_TUNING_POS_NORTH": 13,
    "PID_TUNING_POS_EAST": 14,
    "PID_TUNING_POS_DOWN": 15,
    "PID_TUNING_YAW_ANGLE": 16
  },
  "PLANE_MODE": {
    "PLANE_MODE_MANUAL": 0,
    "PLANE_MODE_CIRCLE": 1,
    "PLANE_MODE_STABILIZE": 2,
    "PLANE_MODE_TRAINING": 3,
    "PLANE_MODE_ACRO": 4,
    "PLANE_MODE_FLY_BY_WIRE_A": 5,
    "PLANE_MODE_FLY_BY_WIRE_B": 6,
    "PLANE_MODE_CRUISE": 7,
    "PLANE_MODE_AUTOTUNE": 8,
    "PLANE_MODE_AUTO": 10,
    "PLANE_MODE_RTL": 11,
    "PLANE_MODE_LOITER": 12,
    "PLANE_MODE_TAKEOFF": 13,
    "PLANE_MODE_AVOID_ADSB": 14,
    "PLANE_MODE_GUIDED": 15,
    "PLANE_MODE_INITIALIZING": 16,
    "PLANE_MODE_QSTABILIZE": 17,
    "PLANE_MODE_QHOVER": 18,
    "PLANE_MODE_QLOITER": 19,
    "PLANE_MODE_QLAND": 20,
    "PLANE_MODE_QRTL": 21,
    "PLANE_MODE_QAUTOTUNE": 22,
    "PLANE_MODE_QACRO": 23,
    "PLANE_MODE_THERMAL": 24,
    "PLANE_MODE_LOITER_ALT_QLAND": 25,
    "PLANE_MODE_AUTOLAND": 26
  },
  "POSITION_TARGET_TYPEMASK": {
    "POSITION_TARGET_TYPEMASK_X_IGNORE": 1,
    "POSITION_TARGET_TYPEMASK_Y_IGNORE": 2,
    "POSITION_TARGET_TYPEMASK_Z_IGNORE": 4,
    "POSITION_TARGET_TYPEMASK_VX_IGNORE": 8,
    "POSITION_TARGET_TYPEMASK_VY_IGNORE": 16,
    "POSITION_TARGET_TYPEMASK_VZ_IGNORE": 32,
    "POSITION_TARGET_TYPEMASK_AX_IGNORE": 64,
    "POSITION_TARGET_TYPEMASK_AY_IGNORE": 128,
    "POSITION_TARGET_TYPEMASK_AZ_IGNORE": 256,
    "POSITION_TARGET_TYPEMASK_FORCE_SET": 512,
    "POSITION_TARGET_TYPEMASK_YAW_IGNORE": 1024,
    "POSITION_TARGET_TYPEMASK_YAW_RATE_IGNORE": 2048
  },
  "PRECISION_LAND_MODE": {
    "PRECISION_LAND_MODE_DISABLED": 0,
    "PRECISION_LAND_MODE_OPPORTUNISTIC": 1,
    "PRECISION_LAND_MODE_REQUIRED": 2
  },
  "PREFLIGHT_CALIBRATION_ACCELEROMETER": {
    "PREFLIGHT_CALIBRATION_ACCELEROMETER_NONE": 0,
    "PREFLIGHT_CALIBRATION_ACCELEROMETER_FULL": 1,
    "PREFLIGHT_CALIBRATION_ACCELEROMETER_TRIM": 2,
    "PREFLIGHT_CALIBRATION_ACCELEROMETER_TEMPERATURE": 3,
    "PREFLIGHT_CALIBRATION_ACCELEROMETER_SIMPLE": 4,
    "PREFLIGHT_CALIBRATION_ACCELEROMETER_FORCE_SAVE": 76
  },
  "PREFLIGHT_CALIBRATION_MAGNETOMETER": {
    "PREFLIGHT_CALIBRATION_MAGNETOMETER_NONE": 0,
    "PREFLIGHT_CALIBRATION_MAGNETOMETER_START": 1,
    "PREFLIGHT_CALIBRATION_MAGNETOMETER_FORCE_SAVE": 76
  },
  "PREFLIGHT_STORAGE_PARAMETER_ACTION": {
    "PARAM_READ_PERSISTENT": 0,
    "PARAM_WRITE_PERSISTENT": 1,
    "PARAM_RESET_FACTORY_DEFAULT": 2,
    "PARAM_RESET_SENSOR_DEFAULT": 3,
    "PARAM_RESET_ALL_DEFAULT": 4
  },
  "RADIO_RC_CHANNELS_FLAGS": {
    "RADIO_RC_CHANNELS_FLAGS_FAILSAFE": 1,
    "RADIO_RC_CHANNELS_FLAGS_OUTDATED": 2
  },
  "RALLY_FLAGS": {
    "FAVORABLE_WIND": 1,
    "LAND_IMMEDIATELY": 2,
    "ALT_FRAME_VALID": 4,
    "ALT_FRAME": 24
  },
  "RC_SUB_TYPE": {
    "RC_SUB_TYPE_SPEKTRUM_DSM2": 0,
    "RC_SUB_TYPE_SPEKTRUM_DSMX": 1,
    "RC_SUB_TYPE_SPEKTRUM_DSMX8": 2
  },
  "RC_TYPE": {
    "RC_TYPE_SPEKTRUM": 0,
    "RC_TYPE_CRSF": 1
  },
  "REBOOT_SHUTDOWN_ACTION": {
    "REBOOT_SHUTDOWN_ACTION_NONE": 0,
    "REBOOT_SHUTDOWN_ACTION_REBOOT": 1,
    "REBOOT_SHUTDOWN_ACTION_SHUTDOWN": 2,
    "REBOOT_SHUTDOWN_ACTION_REBOOT_TO_BOOTLOADER": 3,
    "REBOOT_SHUTDOWN_ACTION_POWER_ON": 4,
    "REBOOT_SHUTDOWN_ACTION_REBOOT_TO_MASS_STORAGE": 5,
    "REBOOT_SHUTDOWN_ACTION_REBOOT_TO_ROM_BOOTLOADER": 6
  },
  "REBOOT_SHUTDOWN_CONDITIONS": {
    "REBOOT_SHUTDOWN_CONDITIONS_SAFETY_INTERLOCKED": 0,
    "REBOOT_SHUTDOWN_CONDITIONS_FORCE": 20190226
  },
  "ROVER_MODE": {
    "ROVER_MODE_MANUAL": 0,
    "ROVER_MODE_ACRO": 1,
    "ROVER_MODE_STEERING": 3,
    "ROVER_MODE_HOLD": 4,
    "ROVER_MODE_LOITER": 5,
    "ROVER_MODE_FOLLOW": 6,
    "ROVER_MODE_SIMPLE": 7,
    "ROVER_MODE_DOCK": 8,
    "ROVER_MODE_CIRCLE": 9,
    "ROVER_MODE_AUTO": 10,
    "ROVER_MODE_RTL": 11,
    "ROVER_MODE_SMART_RTL": 12,
    "ROVER_MODE_GUIDED": 15,
    "ROVER_MODE_INITIALIZING": 16
  },
  "RTK_BASELINE_COORDINATE_SYSTEM": {
    "RTK_BASELINE_COORDINATE_SYSTEM_ECEF": 0,
    "RTK_BASELINE_COORDINATE_SYSTEM_NED": 1
  },
  "SAFETY_SWITCH_STATE": {
    "SAFETY_SWITCH_STATE_SAFE": 0,
    "SAFETY_SWITCH_STATE_DANGEROUS": 1
  },
  "SCRIPTING_CMD": {
    "SCRIPTING_CMD_REPL_START": 0,
    "SCRIPTING_CMD_REPL_STOP": 1,
    "SCRIPTING_CMD_STOP": 2,
    "SCRIPTING_CMD_STOP_AND_RESTART": 3
  },
  "SECURE_COMMAND_OP": {
    "SECURE_COMMAND_GET_SESSION_KEY": 0,
    "SECURE_COMMAND_GET_REMOTEID_SESSION_KEY": 1,
    "SECURE_COMMAND_REMOVE_PUBLIC_KEYS": 2,
    "SECURE_COMMAND_GET_PUBLIC_KEYS": 3,
    "SECURE_COMMAND_SET_PUBLIC_KEYS": 4,
    "SECURE_COMMAND_GET_REMOTEID_CONFIG": 5,
    "SECURE_COMMAND_SET_REMOTEID_CONFIG": 6,
    "SECURE_COMMAND_FLASH_BOOTLOADER": 7
  },
  "SERIAL_CONTROL_DEV": {
    "SERIAL_CONTROL_DEV_TELEM1": 0,
    "SERIAL_CONTROL_DEV_TELEM2": 1,
    "SERIAL_CONTROL_DEV_GPS1": 2,
    "SERIAL_CONTROL_DEV_GPS2": 3,
    "SERIAL_CONTROL_DEV_TELEM3": 4,
    "SERIAL_CONTROL_DEV_TELEM4": 5,
    "SERIAL_CONTROL_DEV_SHELL": 10,
    "SERIAL_CONTROL_DEV_ESC0": 20,
    "SERIAL_CONTROL_DEV_ESC1": 21,
    "SERIAL_CONTROL_DEV_ESC2": 22,
    "SERIAL_CONTROL_DEV_ESC3": 23,
    "SERIAL_CONTROL_DEV_ESC4": 24,
    "SERIAL_CONTROL_DEV_ESC5": 25,
    "SERIAL_CONTROL_DEV_ESC6": 26,
    "SERIAL_CONTROL_DEV_ESC7": 27,
    "SERIAL_CONTROL_SERIAL0": 100,
    "SERIAL_CONTROL_SERIAL1": 101,
    "SERIAL_CONTROL_SERIAL2": 102,
    "SERIAL_CONTROL_SERIAL3": 103,
    "SERIAL_CONTROL_SERIAL4": 104,
    "SERIAL_CONTROL_SERIAL5": 105,
    "SERIAL_CONTROL_SERIAL6": 106,
    "SERIAL_CONTROL_SERIAL7": 107,
    "SERIAL_CONTROL_SERIAL8": 108,
    "SERIAL_CONTROL_SERIAL9": 109
  },
  "SERIAL_CONTROL_FLAG": {
    "SERIAL_CONTROL_FLAG_REPLY": 1,
    "SERIAL_CONTROL_FLAG_RESPOND": 2,
    "SERIAL_CONTROL_FLAG_EXCLUSIVE": 4,
    "SERIAL_CONTROL_FLAG_BLOCKING": 8,
    "SERIAL_CONTROL_FLAG_MULTI": 16
  },
  "SET_FOCUS_TYPE": {
    "FOCUS_TYPE_STEP": 0,
    "FOCUS_TYPE_CONTINUOUS": 1,
    "FOCUS_TYPE_RANGE": 2,
    "FOCUS_TYPE_METERS": 3,
    "FOCUS_TYPE_AUTO": 4,
    "FOCUS_TYPE_AUTO_SINGLE": 5,
    "FOCUS_TYPE_AUTO_CONTINUOUS": 6
  },
  "SPEED_TYPE": {
    "SPEED_TYPE_AIRSPEED": 0,
    "SPEED_TYPE_GROUNDSPEED": 1,
    "SPEED_TYPE_CLIMB_SPEED": 2,
    "SPEED_TYPE_DESCENT_SPEED": 3
  },
  "STORAGE_STATUS": {
    "STORAGE_STATUS_EMPTY": 0,
    "STORAGE_STATUS_UNFORMATTED": 1,
    "STORAGE_STATUS_READY": 2,
    "STORAGE_STATUS_NOT_SUPPORTED": 3
  },
  "STORAGE_TYPE": {
    "STORAGE_TYPE_UNKNOWN": 0,
    "STORAGE_TYPE_USB_STICK": 1,
    "STORAGE_TYPE_SD": 2,
    "STORAGE_TYPE_MICROSD": 3,
    "STORAGE_TYPE_CF": 4,
    "STORAGE_TYPE_CFE": 5,
    "STORAGE_TYPE_XQD": 6,
    "STORAGE_TYPE_HD": 7,
    "STORAGE_TYPE_OTHER": 254
  },
  "STORAGE_USAGE_FLAG": {
    "STORAGE_USAGE_FLAG_SET": 1,
    "STORAGE_USAGE_FLAG_PHOTO": 2,
    "STORAGE_USAGE_FLAG_VIDEO": 4,
    "STORAGE_USAGE_FLAG_LOGS": 8
  },
  "SUB_MODE": {
    "SUB_MODE_STABILIZE": 0,
    "SUB_MODE_ACRO": 1,
    "SUB_MODE_ALT_HOLD": 2,
    "SUB_MODE_AUTO": 3,
    "SUB_MODE_GUIDED": 4,
    "SUB_MODE_CIRCLE": 7,
    "SUB_MODE_SURFACE": 9,
    "SUB_MODE_POSHOLD": 16,
    "SUB_MODE_MANUAL": 19,
    "SUB_MODE_MOTORDETECT": 20,
    "SUB_MODE_SURFTRAK": 21
  },
  "TRACKER_MODE": {
    "TRACKER_MODE_MANUAL": 0,
    "TRACKER_MODE_STOP": 1,
    "TRACKER_MODE_SCAN": 2,
    "TRACKER_MODE_SERVO_TEST": 3,
    "TRACKER_MODE_GUIDED": 4,
    "TRACKER_MODE_AUTO": 10,
    "TRACKER_MODE_INITIALIZING": 16
  },
  "TUNE_FORMAT": {
    "TUNE_FORMAT_QBASIC1_1": 1,
    "TUNE_FORMAT_MML_MODERN": 2
  },
  "UAVCAN_NODE_HEALTH": {
    "UAVCAN_NODE_HEALTH_OK": 0,
    "UAVCAN_NODE_HEALTH_WARNING": 1,
    "UAVCAN_NODE_HEALTH_ERROR": 2,
    "UAVCAN_NODE_HEALTH_CRITICAL": 3
  },
  "UAVCAN_NODE_MODE": {
    "UAVCAN_NODE_MODE_OPERATIONAL": 0,
    "UAVCAN_NODE_MODE_INITIALIZATION": 1,
    "UAVCAN_NODE_MODE_MAINTENANCE": 2,
    "UAVCAN_NODE_MODE_SOFTWARE_UPDATE": 3,
    "UAVCAN_NODE_MODE_OFFLINE": 7
  },
  "UAVIONIX_ADSB_EMERGENCY_STATUS": {
    "UAVIONIX_ADSB_OUT_NO_EMERGENCY": 0,
    "UAVIONIX_ADSB_OUT_GENERAL_EMERGENCY": 1,
    "UAVIONIX_ADSB_OUT_LIFEGUARD_EMERGENCY": 2,
    "UAVIONIX_ADSB_OUT_MINIMUM_FUEL_EMERGENCY": 3,
    "UAVIONIX_ADSB_OUT_NO_COMM_EMERGENCY": 4,
    "UAVIONIX_ADSB_OUT_UNLAWFUL_INTERFERANCE_EMERGENCY": 5,
    "UAVIONIX_ADSB_OUT_DOWNED_AIRCRAFT_EMERGENCY": 6,
    "UAVIONIX_ADSB_OUT_RESERVED": 7
  },
  "UAVIONIX_ADSB_OUT_CFG_AIRCRAFT_SIZE": {
    "UAVIONIX_ADSB_OUT_CFG_AIRCRAFT_SIZE_NO_DATA": 0,
    "UAVIONIX_ADSB_OUT_CFG_AIRCRAFT_SIZE_L15M_W23M": 1,
    "UAVIONIX_ADSB_OUT_CFG_AIRCRAFT_SIZE_L25M_W28P5M": 2,
    "UAVIONIX_ADSB_OUT_CFG_AIRCRAFT_SIZE_L25_34M": 3,
    "UAVIONIX_ADSB_OUT_CFG_AIRCRAFT_SIZE_L35_33M": 4,
    "UAVIONIX_ADSB_OUT_CFG_AIRCRAFT_SIZE_L35_38M": 5,
    "UAVIONIX_ADSB_OUT_CFG_AIRCRAFT_SIZE_L45_39P5M": 6,
    "UAVIONIX_ADSB_OUT_CFG_AIRCRAFT_SIZE_L45_45M": 7,
    "UAVIONIX_ADSB_OUT_CFG_AIRCRAFT_SIZE_L55_45M": 8,
    "UAVIONIX_ADSB_OUT_CFG_AIRCRAFT_SIZE_L55_52M": 9,
    "UAVIONIX_ADSB_OUT_CFG_AIRCRAFT_SIZE_L65_59P5M": 10,
    "UAVIONIX_ADSB_OUT_CFG_AIRCRAFT_SIZE_L65_67M": 11,
    "UAVIONIX_ADSB_OUT_CFG_AIRCRAFT_SIZE_L75_W72P5M": 12,
    "UAVIONIX_ADSB_OUT_CFG_AIRCRAFT_SIZE_L75_W80M": 13,
    "UAVIONIX_ADSB_OUT_CFG_AIRCRAFT_SIZE_L85_W80M": 14,
    "UAVIONIX_ADSB_OUT_CFG_AIRCRAFT_SIZE_L85_W90M": 15
  },
  "UAVIONIX_ADSB_OUT_CFG_GPS_OFFSET_LAT": {
    "UAVIONIX_ADSB_OUT_CFG_GPS_OFFSET_LAT_NO_DATA": 0,
    "UAVIONIX_ADSB_OUT_CFG_GPS_OFFSET_LAT_LEFT_2M": 1,
    "UAVIONIX_ADSB_OUT_CFG_GPS_OFFSET_LAT_LEFT_4M": 2,
    "UAVIONIX_ADSB_OUT_CFG_GPS_OFFSET_LAT_LEFT_6M": 3,
    "UAVIONIX_ADSB_OUT_CFG_GPS_OFFSET_LAT_RIGHT_0M": 4,
    "UAVIONIX_ADSB_OUT_CFG_GPS_OFFSET_LAT_RIGHT_2M": 5,
    "UAVIONIX_ADSB_OUT_CFG_GPS_OFFSET_LAT_RIGHT_4M": 6,
    "UAVIONIX_ADSB_OUT_CFG_GPS_OFFSET_LAT_RIGHT_6M": 7
  },
  "UAVIONIX_ADSB_OUT_CFG_GPS_OFFSET_LON": {
    "UAVIONIX_ADSB_OUT_CFG_GPS_OFFSET_LON_NO_DATA": 0,
    "UAVIONIX_ADSB_OUT_CFG_GPS_OFFSET_LON_APPLIED_BY_SENSOR": 1
  },
  "UAVIONIX_ADSB_OUT_CONTROL_STATE": {
    "UAVIONIX_ADSB_OUT_CONTROL_STATE_EXTERNAL_BARO_CROSSCHECKED": 1,
    "UAVIONIX_ADSB_OUT_CONTROL_STATE_ON_GROUND": 4,
    "UAVIONIX_ADSB_OUT_CONTROL_STATE_IDENT_BUTTON_ACTIVE": 8,
    "UAVIONIX_ADSB_OUT_CONTROL_STATE_MODE_A_ENABLED": 16,
    "UAVIONIX_ADSB_OUT_CONTROL_STATE_MODE_C_ENABLED": 32,
    "UAVIONIX_ADSB_OUT_CONTROL_STATE_MODE_S_ENABLED": 64,
    "UAVIONIX_ADSB_OUT_CONTROL_STATE_1090ES_TX_ENABLED": 128
  },
  "UAVIONIX_ADSB_OUT_DYNAMIC_GPS_FIX": {
    "UAVIONIX_ADSB_OUT_DYNAMIC_GPS_FIX_NONE_0": 0,
    "UAVIONIX_ADSB_OUT_DYNAMIC_GPS_FIX_NONE_1": 1,
    "UAVIONIX_ADSB_OUT_DYNAMIC_GPS_FIX_2D": 2,
    "UAVIONIX_ADSB_OUT_DYNAMIC_GPS_FIX_3D": 3,
    "UAVIONIX_ADSB_OUT_DYNAMIC_GPS_FIX_DGPS": 4,
    "UAVIONIX_ADSB_OUT_DYNAMIC_GPS_FIX_RTK": 5
  },
  "UAVIONIX_ADSB_OUT_DYNAMIC_STATE": {
    "UAVIONIX_ADSB_OUT_DYNAMIC_STATE_INTENT_CHANGE": 1,
    "UAVIONIX_ADSB_OUT_DYNAMIC_STATE_AUTOPILOT_ENABLED": 2,
    "UAVIONIX_ADSB_OUT_DYNAMIC_STATE_NICBARO_CROSSCHECKED": 4,
    "UAVIONIX_ADSB_OUT_DYNAMIC_STATE_ON_GROUND": 8,
    "UAVIONIX_ADSB_OUT_DYNAMIC_STATE_IDENT": 16
  },
  "UAVIONIX_ADSB_OUT_RF_SELECT": {
    "UAVIONIX_ADSB_OUT_RF_SELECT_RX_ENABLED": 1,
    "UAVIONIX_ADSB_OUT_RF_SELECT_TX_ENABLED": 2
  },
  "UAVIONIX_ADSB_OUT_STATUS_FAULT": {
    "UAVIONIX_ADSB_OUT_STATUS_FAULT_STATUS_MESSAGE_UNAVAIL": 8,
    "UAVIONIX_ADSB_OUT_STATUS_FAULT_GPS_NO_POS": 16,
    "UAVIONIX_ADSB_OUT_STATUS_FAULT_GPS_UNAVAIL": 32,
    "UAVIONIX_ADSB_OUT_STATUS_FAULT_TX_SYSTEM_FAIL": 64,
    "UAVIONIX_ADSB_OUT_STATUS_FAULT_MAINT_REQ": 128
  },
  "UAVIONIX_ADSB_OUT_STATUS_NIC_NACP": {
    "UAVIONIX_ADSB_NIC_CR_20_NM": 1,
    "UAVIONIX_ADSB_NIC_CR_8_NM": 2,
    "UAVIONIX_ADSB_NIC_CR_4_NM": 3,
    "UAVIONIX_ADSB_NIC_CR_2_NM": 4,
    "UAVIONIX_ADSB_NIC_CR_1_NM": 5,
    "UAVIONIX_ADSB_NIC_CR_0_3_NM": 6,
    "UAVIONIX_ADSB_NIC_CR_0_2_NM": 7,
    "UAVIONIX_ADSB_NIC_CR_0_1_NM": 8,
    "UAVIONIX_ADSB_NIC_CR_75_M": 9,
    "UAVIONIX_ADSB_NIC_CR_25_M": 10,
    "UAVIONIX_ADSB_NIC_CR_7_5_M": 11,
    "UAVIONIX_ADSB_NACP_EPU_10_NM": 16,
    "UAVIONIX_ADSB_NACP_EPU_4_NM": 32,
    "UAVIONIX_ADSB_NACP_EPU_2_NM": 48,
    "UAVIONIX_ADSB_NACP_EPU_1_NM": 64,
    "UAVIONIX_ADSB_NACP_EPU_0_5_NM": 80,
    "UAVIONIX_ADSB_NACP_EPU_0_3_NM": 96,
    "UAVIONIX_ADSB_NACP_EPU_0_1_NM": 112,
    "UAVIONIX_ADSB_NACP_EPU_0_05_NM": 128,
    "UAVIONIX_ADSB_NACP_EPU_30_M": 144,
    "UAVIONIX_ADSB_NACP_EPU_10_M": 160,
    "UAVIONIX_ADSB_NACP_EPU_3_M": 176
  },
  "UAVIONIX_ADSB_OUT_STATUS_STATE": {
    "UAVIONIX_ADSB_OUT_STATUS_STATE_ON_GROUND": 1,
    "UAVIONIX_ADSB_OUT_STATUS_STATE_INTERROGATED_SINCE_LAST": 2,
    "UAVIONIX_ADSB_OUT_STATUS_STATE_XBIT_ENABLED": 4,
    "UAVIONIX_ADSB_OUT_STATUS_STATE_IDENT_ACTIVE": 8,
    "UAVIONIX_ADSB_OUT_STATUS_STATE_MODE_A_ENABLED": 16,
    "UAVIONIX_ADSB_OUT_STATUS_STATE_MODE_C_ENABLED": 32,
    "UAVIONIX_ADSB_OUT_STATUS_STATE_MODE_S_ENABLED": 64,
    "UAVIONIX_ADSB_OUT_STATUS_STATE_1090ES_TX_ENABLED": 128
  },
  "UAVIONIX_ADSB_RF_HEALTH": {
    "UAVIONIX_ADSB_RF_HEALTH_OK": 1,
    "UAVIONIX_ADSB_RF_HEALTH_FAIL_TX": 2,
    "UAVIONIX_ADSB_RF_HEALTH_FAIL_RX": 16
  },
  "UAVIONIX_ADSB_XBIT": {
    "UAVIONIX_ADSB_XBIT_ENABLED": 128
  },
  "UTM_DATA_AVAIL_FLAGS": {
    "UTM_DATA_AVAIL_FLAGS_TIME_VALID": 1,
    "UTM_DATA_AVAIL_FLAGS_UAS_ID_AVAILABLE": 2,
    "UTM_DATA_AVAIL_FLAGS_POSITION_AVAILABLE": 4,
    "UTM_DATA_AVAIL_FLAGS_ALTITUDE_AVAILABLE": 8,
    "UTM_DATA_AVAIL_FLAGS_RELATIVE_ALTITUDE_AVAILABLE": 16,
    "UTM_DATA_AVAIL_FLAGS_HORIZONTAL_VELO_AVAILABLE": 32,
    "UTM_DATA_AVAIL_FLAGS_VERTICAL_VELO_AVAILABLE": 64,
    "UTM_DATA_AVAIL_FLAGS_NEXT_WAYPOINT_AVAILABLE": 128
  },
  "UTM_FLIGHT_STATE": {
    "UTM_FLIGHT_STATE_UNKNOWN": 1,
    "UTM_FLIGHT_STATE_GROUND": 2,
    "UTM_FLIGHT_STATE_AIRBORNE": 3,
    "UTM_FLIGHT_STATE_EMERGENCY": 16,
    "UTM_FLIGHT_STATE_NOCTRL": 32
  },
  "VIDEO_STREAM_ENCODING": {
    "VIDEO_STREAM_ENCODING_UNKNOWN": 0,
    "VIDEO_STREAM_ENCODING_H264": 1,
    "VIDEO_STREAM_ENCODING_H265": 2
  },
  "VIDEO_STREAM_STATUS_FLAGS": {
    "VIDEO_STREAM_STATUS_FLAGS_RUNNING": 1,
    "VIDEO_STREAM_STATUS_FLAGS_THERMAL": 2,
    "VIDEO_STREAM_STATUS_FLAGS_THERMAL_RANGE_ENABLED": 4
  },
  "VIDEO_STREAM_TYPE": {
    "VIDEO_STREAM_TYPE_RTSP": 0,
    "VIDEO_STREAM_TYPE_RTPUDP": 1,
    "VIDEO_STREAM_TYPE_TCP_MPEG": 2,
    "VIDEO_STREAM_TYPE_MPEG_TS": 3,
    "VIDEO_STREAM_TYPE_WHEP": 4,
    "VIDEO_STREAM_TYPE_SRT": 5
  },
  "VTOL_TRANSITION_HEADING": {
    "VTOL_TRANSITION_HEADING_VEHICLE_DEFAULT": 0,
    "VTOL_TRANSITION_HEADING_NEXT_WAYPOINT": 1,
    "VTOL_TRANSITION_HEADING_TAKEOFF": 2,
    "VTOL_TRANSITION_HEADING_SPECIFIED": 3,
    "VTOL_TRANSITION_HEADING_ANY": 4
  },
  "WIFI_CONFIG_AP_MODE": {
    "WIFI_CONFIG_AP_MODE_UNDEFINED": 0,
    "WIFI_CONFIG_AP_MODE_AP": 1,
    "WIFI_CONFIG_AP_MODE_STATION": 2,
    "WIFI_CONFIG_AP_MODE_DISABLED": 3
  },
  "WIFI_CONFIG_AP_RESPONSE": {
    "WIFI_CONFIG_AP_RESPONSE_UNDEFINED": 0,
    "WIFI_CONFIG_AP_RESPONSE_ACCEPTED": 1,
    "WIFI_CONFIG_AP_RESPONSE_REJECTED": 2,
    "WIFI_CONFIG_AP_RESPONSE_MODE_ERROR": 3,
    "WIFI_CONFIG_AP_RESPONSE_SSID_ERROR": 4,
    "WIFI_CONFIG_AP_RESPONSE_PASSWORD_ERROR": 5
  },
  "WINCH_ACTIONS": {
    "WINCH_RELAXED": 0,
    "WINCH_RELATIVE_LENGTH_CONTROL": 1,
    "WINCH_RATE_CONTROL": 2,
    "WINCH_LOCK": 3,
    "WINCH_DELIVER": 4,
    "WINCH_HOLD": 5,
    "WINCH_RETRACT": 6,
    "WINCH_LOAD_LINE": 7,
    "WINCH_ABANDON_LINE": 8,
    "WINCH_LOAD_PAYLOAD": 9
  }
} as const;

export const MESSAGE_ID_BY_NAME: Readonly<Record<string, number>> = Object.freeze(
  Object.fromEntries(GENERATED_MESSAGES.map((m) => [m.name, m.id])),
);
