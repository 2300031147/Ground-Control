export interface Controller {
  identity: { vehicleKey: string; componentId: number; autopilotCode: number; linkId?: string };
  connectionStatus: string;
  heartbeatAgeMs: number;
}

export function isLive(vehicle?: Controller): boolean {
  return vehicle?.connectionStatus === 'connected' && vehicle.heartbeatAgeMs < 4000;
}

export function controllers<T extends Controller>({
  vehicles = [],
  activeVehicleKey,
}: {
  vehicles?: T[];
  activeVehicleKey?: string | null;
}) {
  const candidates = vehicles.filter((v) => v.identity.componentId === 1 && v.identity.autopilotCode !== 8);
  // Each plug gets a new identity. Keep historical USB sessions out of the live picker.
  const previousUsb = candidates.filter(
    (v) => v.identity.linkId?.startsWith('usb-') && v.connectionStatus === 'disconnected',
  );
  const list = candidates.filter((v) => !previousUsb.includes(v));
  if (!list.length && previousUsb.length) list.push(previousUsb.at(-1)!);
  const connected = list.filter(isLive);
  const selected = connected.find((v) => v.identity.vehicleKey === activeVehicleKey);
  return {
    list,
    key:
      selected?.identity.vehicleKey ??
      (connected.length === 1
        ? connected[0]!.identity.vehicleKey
        : (list.find((v) => v.identity.vehicleKey === activeVehicleKey)?.identity.vehicleKey ??
          (list.length === 1 ? list[0]!.identity.vehicleKey : null))),
  };
}
