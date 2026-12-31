import { nodeInfo } from './dronecan.js';

/**
 * DroneCAN node management (Task 039).
 *
 * Tracks nodes discovered through direct SLCAN or autopilot-mediated
 * connections using the existing NodeInfo parser output. Node identity
 * (node id + hardware UID) is preserved independently per node; a node
 * whose UID changes under the same node id is reported as a different
 * physical node, never silently merged. Firmware updates require
 * explicit confirmation bound to node id + UID + image identity.
 */
export interface DroneCanNodeIdentity {
  nodeId: number;
  uid: string;
  name: string;
  boardId: number;
  version: string;
  commit: number | null;
}

export interface DroneCanNode extends DroneCanNodeIdentity {
  firstSeenMs: number;
  lastSeenMs: number;
  health: 'online' | 'stale';
  parametersAvailable: boolean;
  /** Firmware versions the update path verified as compatible, when known. */
  compatibleVersions: string[];
}

export type NodeUpdateGate =
  | { outcome: 'allowed'; reason: 'confirmed-compatible-image' }
  | { outcome: 'blocked'; reason: 'not-confirmed' | 'unknown-node' | 'identity-changed' | 'incompatible-image' };

export class DroneCanNodeRegistry {
  private readonly nodes = new Map<number, DroneCanNode>();
  private readonly staleAfterMs: number;

  constructor(opts: { staleAfterMs?: number } = {}) {
    this.staleAfterMs = opts.staleAfterMs ?? 10_000;
  }

  observe(identity: DroneCanNodeIdentity, nowMs: number, opts: { parametersAvailable?: boolean } = {}): DroneCanNode {
    const existing = this.nodes.get(identity.nodeId);
    if (existing && existing.uid !== identity.uid) {
      // Same node id, different hardware: replace identity, do not merge.
      const fresh: DroneCanNode = {
        ...identity,
        firstSeenMs: nowMs,
        lastSeenMs: nowMs,
        health: 'online',
        parametersAvailable: opts.parametersAvailable ?? false,
        compatibleVersions: [],
      };
      this.nodes.set(identity.nodeId, fresh);
      return fresh;
    }
    const node: DroneCanNode = existing
      ? {
          ...existing,
          ...identity,
          lastSeenMs: nowMs,
          health: 'online',
          parametersAvailable: opts.parametersAvailable ?? existing.parametersAvailable,
        }
      : {
          ...identity,
          firstSeenMs: nowMs,
          lastSeenMs: nowMs,
          health: 'online',
          parametersAvailable: opts.parametersAvailable ?? false,
          compatibleVersions: [],
        };
    this.nodes.set(identity.nodeId, node);
    return node;
  }

  observeFromNodeInfo(
    nodeId: number,
    data: Buffer,
    nowMs: number,
    opts: { parametersAvailable?: boolean } = {},
  ): DroneCanNode {
    const parsed = nodeInfo(data);
    return this.observe({ nodeId, ...parsed }, nowMs, opts);
  }

  removeStale(nowMs = Date.now()): number {
    let removed = 0;
    for (const [id, node] of this.nodes) {
      if (nowMs - node.lastSeenMs > this.staleAfterMs) {
        this.nodes.delete(id);
        removed++;
      }
    }
    return removed;
  }

  getTransportStatus(opts: {
    directSlcanAvailable?: boolean;
    autopilotMediatedAvailable?: boolean;
  } = {}): {
    directSlcan: 'available' | 'unavailable';
    autopilotMediated: 'available' | 'unavailable';
    liveParameterEditing: 'single-frame-only' | 'unavailable';
    note: string;
  } {
    const direct = opts.directSlcanAvailable ? 'available' : 'unavailable';
    const mediated = opts.autopilotMediatedAvailable ? 'available' : 'unavailable';
    return {
      directSlcan: direct,
      autopilotMediated: mediated,
      liveParameterEditing: direct === 'available' ? 'single-frame-only' : 'unavailable',
      note:
        direct === 'available'
          ? 'SLCAN discovery and single-frame param.GetSet endpoints are mounted (/api/dronecan/slcan/*); multi-frame param.GetSet and physical hardware testing remain pending.'
          : 'Live DroneCAN SLCAN routes are mounted (/api/dronecan/slcan/*) when an isolated SLCAN adapter is provided; autopilot-mediated editing is unavailable.',
    };
  }

  get(nodeId: number): DroneCanNode | undefined {
    return this.nodes.get(nodeId);
  }

  list(nowMs = Date.now()): DroneCanNode[] {
    return [...this.nodes.values()]
      .map((n) => ({ ...n, health: nowMs - n.lastSeenMs > this.staleAfterMs ? ('stale' as const) : n.health }))
      .sort((a, b) => a.nodeId - b.nodeId);
  }

  markCompatibleVersions(nodeId: number, versions: string[]): void {
    const node = this.nodes.get(nodeId);
    if (node) node.compatibleVersions = [...versions];
  }

  /** Updates are never implicit: confirmation + identity + image must all match. */
  gateUpdate(input: {
    nodeId: number;
    uid: string;
    imageVersion: string;
    operatorConfirmed: boolean;
  }): NodeUpdateGate {
    const node = this.nodes.get(input.nodeId);
    if (!node) return { outcome: 'blocked', reason: 'unknown-node' };
    if (node.uid !== input.uid) return { outcome: 'blocked', reason: 'identity-changed' };
    if (!input.operatorConfirmed) return { outcome: 'blocked', reason: 'not-confirmed' };
    if (!node.compatibleVersions.includes(input.imageVersion))
      return { outcome: 'blocked', reason: 'incompatible-image' };
    return { outcome: 'allowed', reason: 'confirmed-compatible-image' };
  }
}
