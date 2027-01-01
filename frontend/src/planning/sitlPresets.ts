// Simulated-vehicle connection presets, Mission Planner Simulation-menu style.
// Pure data + validation: no network and no component code, so the presets can
// be unit-tested and reused by any connection UI.

export interface SitlPreset {
  id: string;
  label: string;
  firmware: 'ardupilot' | 'px4';
  vehicle: string;
  description: string;
  command: string;
  link: {
    id: string;
    type: 'udp' | 'tcp';
    mode: 'client' | 'server';
    host?: string;
    port: number;
  };
}

// Ports follow the conventions the simulators in GCS-Engine/simulations use:
// ArduPilot SITL broadcasts UDP to 14550-14557 (first vehicle 14550); PX4
// sitl_stub listens on TCP 4560 for the GCS to connect.
const BASE = {
  ardupilot: 14550,
  px4: 4560,
} as const;

export const SITL_PRESETS: SitlPreset[] = [
  {
    id: 'sitl-ardupilot-copter',
    label: 'ArduPilot Copter SITL',
    firmware: 'ardupilot',
    vehicle: 'Copter',
    description: 'Simulated ArduPilot Copter, UDP frame to this GCS.',
    command: 'sim_vehicle.py -v ArduCopter --out=127.0.0.1:14550',
    link: { id: 'sitl-ardu', type: 'udp', mode: 'server', port: BASE.ardupilot },
  },
  {
    id: 'sitl-ardupilot-plane',
    label: 'ArduPilot Plane SITL',
    firmware: 'ardupilot',
    vehicle: 'Plane',
    description: 'Simulated ArduPilot Plane, UDP frame to this GCS.',
    command: 'sim_vehicle.py -v ArduPlane --out=127.0.0.1:14551',
    link: { id: 'sitl-ardu-plane', type: 'udp', mode: 'server', port: 14551 },
  },
  {
    id: 'sitl-ardupilot-rover',
    label: 'ArduPilot Rover SITL',
    firmware: 'ardupilot',
    vehicle: 'Rover',
    description: 'Simulated ArduPilot Rover, UDP frame to this GCS.',
    command: 'sim_vehicle.py -v Rover --out=127.0.0.1:14552',
    link: { id: 'sitl-ardu-rover', type: 'udp', mode: 'server', port: 14552 },
  },
  {
    id: 'sitl-px4',
    label: 'PX4 SITL',
    firmware: 'px4',
    vehicle: 'Generic Quadrotor',
    description: 'Simulated PX4 vehicle; this GCS connects over TCP.',
    command: 'make px4_sitl gazebo',
    link: { id: 'sitl-px4', type: 'tcp', mode: 'client', host: '127.0.0.1', port: BASE.px4 },
  },
] as const;

export function findSitlPreset(id: string): SitlPreset | undefined {
  return SITL_PRESETS.find((p) => p.id === id);
}

// The engine accepts these link shapes; validate before handing one to
// onAddLink so a bad preset never reaches the transport layer.
export function sitlLinkConfig(preset: SitlPreset): Fields {
  if (preset.link.type === 'udp') {
    return {
      id: preset.link.id,
      type: 'udp',
      mode: 'server',
      localPort: preset.link.port,
      autoConnect: true,
    };
  }
  return {
    id: preset.link.id,
    type: 'tcp',
    mode: 'client',
    host: preset.link.host ?? '127.0.0.1',
    port: preset.link.port,
    autoConnect: true,
  };
}

// Local type alias kept inline so the module stays dependency-free.
type Fields = Record<string, unknown>;
