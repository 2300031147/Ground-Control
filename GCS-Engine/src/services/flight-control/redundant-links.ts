import type { VehicleKey } from '../../models/index.js';

/**
 * Redundant communication links for one verified controller (Task 089).
 *
 * Multiple transports (USB, radio, TCP, UDP) may belong to the same
 * physical controller. This manager tracks link health per vehicle,
 * picks a preferred link, and decides failover — without ever merging
 * distinct vehicles and without duplicating a command across links.
 * Command de-duplication uses a short-lived command-id window: the same
 * command id presented twice within the window is sent once.
 */
export type LinkKind = 'serial' | 'tcp' | 'udp' | 'radio';

export interface ManagedLink {
  linkId: string;
  kind: LinkKind;
  vehicleKey: VehicleKey;
  /** Verified physical-controller identity (e.g. USB serial / autopilot UID). */
  controllerIdentity: string;
  connected: boolean;
  lastSeenMs: number;
  /** Measured round-trip/heartbeat quality, lower is better. */
  latencyMs: number | null;
  packetLossPct: number | null;
  preference: number;
}

export interface FailoverDecision {
  outcome: 'keep' | 'failover' | 'none-available';
  activeLinkId: string | null;
  previousLinkId: string | null;
  reason: string;
}

const PLACEHOLDER_TOKENS = new Set([
  'unknown',
  'none',
  'null',
  'undefined',
  'na',
  'n/a',
  'default',
  'placeholder',
  'missing',
  'unverified',
  'anonymous',
  'generic',
  'unassigned',
  'tbd',
  'todo',
  'unset',
  'invalid',
  'empty',
  '?',
  '-',
]);

const BARE_MAV_ID_RE =
  /^(?:\d+:\d+|(?:sys|sysid|mav|mavlink)[:=_-]?\d+(?:[:/,_-]+(?:(?:comp|compid)[:=_-]?)?\d+)?|\d{1,3})$/;

const ALL_ZERO_OR_HEX_FILL_RE = /^(?:0+|f{4,}|\?+|x+)$/;
const PREFIX_RE = /^(?:uid|usb|serial|sn|hwid|mcu|board):(.+)$/;

/**
 * Normalize a verified physical-controller identity (USB serial / autopilot UID)
 * for strict cross-transport matching (Task 089).
 *
 * Returns `null` for empty, placeholder, unprogrammed, partial-unknown, or
 * ambiguous values (e.g. `'unknown'`, `'0000'`, `'default'`, `'?:?:?:1'`,
 * or bare `sysId:compId`).
 */
export function canonicalControllerIdentity(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const normalized = raw.trim().toLowerCase();
  if (!normalized) return null;
  if (PLACEHOLDER_TOKENS.has(normalized)) return null;
  if (BARE_MAV_ID_RE.test(normalized)) return null;
  if (/^0x(?:0+|f{4,})$/.test(normalized)) return null;

  const compact = normalized.replace(/[:\-_\s/.]/g, '');
  if (!compact || ALL_ZERO_OR_HEX_FILL_RE.test(compact)) return null;

  if (normalized.includes(':')) {
    const segments = normalized.split(':');
    if (segments.some((seg) => !seg || PLACEHOLDER_TOKENS.has(seg) || /^\?+$/.test(seg))) {
      return null;
    }
  }

  const prefixed = PREFIX_RE.exec(normalized);
  if (prefixed) {
    const rest = prefixed[1]!;
    const restCompact = rest.replace(/[:\-_\s/.]/g, '');
    if (
      !restCompact ||
      PLACEHOLDER_TOKENS.has(rest) ||
      ALL_ZERO_OR_HEX_FILL_RE.test(restCompact) ||
      BARE_MAV_ID_RE.test(rest) ||
      /^0x(?:0+|f{4,})$/.test(rest)
    ) {
      return null;
    }
  }

  return normalized;
}

export class RedundantLinkManager {
  private readonly links = new Map<string, ManagedLink>();
  private readonly activeByVehicle = new Map<VehicleKey, string>();
  private readonly sentCommands = new Map<string, number>();

  /**
   * Register or update a link record.
   *
   * Refuses conflicting vehicle bindings and conflicting controller identities
   * on an existing `linkId`: a placeholder/unverified `controllerIdentity` can
   * never overwrite or merge with a verified identity, and verified identities
   * are stored in canonical form. Distinct `linkId`s sharing a `vehicleKey`
   * remain isolated during failover via `findFailoverCandidates()`.
   */
  upsert(link: ManagedLink): ManagedLink {
    const existing = this.links.get(link.linkId);
    const incomingVerified = canonicalControllerIdentity(link.controllerIdentity);
    if (existing) {
      if (existing.vehicleKey !== link.vehicleKey)
        throw new Error('Link id already bound to a different vehicle');
      const existingVerified = canonicalControllerIdentity(existing.controllerIdentity);
      if (existingVerified !== null && incomingVerified === null)
        throw new Error(
          'Cannot overwrite verified controller identity with an unverified or placeholder identity',
        );
      if (existingVerified !== null && incomingVerified !== null && existingVerified !== incomingVerified)
        throw new Error('Link controller identity changed; refusing to merge conflicting identities');
      if (
        existingVerified === null &&
        (incomingVerified !== null || existing.controllerIdentity.trim() !== link.controllerIdentity.trim())
      )
        throw new Error('Link controller identity changed; refusing to merge identities');
    }
    const stored: ManagedLink = {
      ...link,
      controllerIdentity: incomingVerified ?? link.controllerIdentity.trim(),
    };
    this.links.set(link.linkId, stored);
    return stored;
  }

  markSeen(linkId: string, nowMs: number, sample?: { latencyMs?: number; packetLossPct?: number }): void {
    const link = this.links.get(linkId);
    if (!link) return;
    link.lastSeenMs = nowMs;
    link.connected = true;
    if (sample?.latencyMs !== undefined) link.latencyMs = sample.latencyMs;
    if (sample?.packetLossPct !== undefined) link.packetLossPct = sample.packetLossPct;
  }

  markDisconnected(linkId: string): void {
    const link = this.links.get(linkId);
    if (link) link.connected = false;
  }

  linksFor(vehicleKey: VehicleKey): ManagedLink[] {
    return [...this.links.values()].filter((l) => l.vehicleKey === vehicleKey);
  }

  /**
   * Group known links strictly by verified `canonicalControllerIdentity`.
   * Links with missing, placeholder, or ambiguous identities are excluded so
   * distinct controllers sharing `sysId:compId` are never merged.
   */
  groupByPhysicalController(options?: { connectedOnly?: boolean }): Map<string, ManagedLink[]> {
    const groups = new Map<string, ManagedLink[]>();
    for (const link of this.links.values()) {
      if (options?.connectedOnly && !link.connected) continue;
      const id = canonicalControllerIdentity(link.controllerIdentity);
      if (id === null) continue;
      const bucket = groups.get(id) ?? [];
      bucket.push({ ...link });
      groups.set(id, bucket);
    }
    return groups;
  }

  /**
   * Returns connected backup links for `vehicleKey` matching the exact
   * verified physical-controller identity of the active link (or the sole
   * verified identity when no active link is selected), ordered healthiest-first
   * with stale links demoted. Refuses failover (returns `[]`) when identity is
   * missing/placeholder/unverified or conflicting.
   */
  findFailoverCandidates(vehicleKey: VehicleKey, nowMs = Date.now()): ManagedLink[] {
    const active = this.activeLink(vehicleKey);
    const vehicleLinks = this.linksFor(vehicleKey);
    if (active) {
      const activeIdentity = canonicalControllerIdentity(active.controllerIdentity);
      if (activeIdentity === null) return [];
      return vehicleLinks
        .filter(
          (l) =>
            l.connected &&
            l.linkId !== active.linkId &&
            canonicalControllerIdentity(l.controllerIdentity) === activeIdentity,
        )
        .sort((a, b) => this.score(a, nowMs) - this.score(b, nowMs));
    }
    const verified = vehicleLinks.filter(
      (l) => l.connected && canonicalControllerIdentity(l.controllerIdentity) !== null,
    );
    if (verified.length === 0) return [];
    const distinctIds = new Set(verified.map((l) => canonicalControllerIdentity(l.controllerIdentity)!));
    if (distinctIds.size !== 1) return [];
    return verified.sort((a, b) => this.score(a, nowMs) - this.score(b, nowMs));
  }

  activeLink(vehicleKey: VehicleKey): ManagedLink | null {
    const id = this.activeByVehicle.get(vehicleKey);
    return id ? (this.links.get(id) ?? null) : null;
  }

  /** Health score: disconnected links are ineligible; stale links rank last. */
  private score(link: ManagedLink, nowMs: number): number {
    if (!link.connected) return Number.POSITIVE_INFINITY;
    const staleness = nowMs - link.lastSeenMs;
    return (
      link.preference * 1000 +
      (link.latencyMs ?? 500) +
      (link.packetLossPct ?? 50) * 10 +
      (staleness > 5000 ? 10000 : 0)
    );
  }

  selectPreferred(vehicleKey: VehicleKey, nowMs = Date.now()): ManagedLink | null {
    const candidates = this.linksFor(vehicleKey).filter((l) => l.connected);
    if (candidates.length === 0) return null;
    candidates.sort((a, b) => this.score(a, nowMs) - this.score(b, nowMs));
    return candidates[0]!;
  }

  /** Controlled failover: only switches when the active link left or a clearly better verified link exists. */
  evaluateFailover(vehicleKey: VehicleKey, nowMs = Date.now()): FailoverDecision {
    const active = this.activeLink(vehicleKey);
    if (!active) {
      const candidates = this.findFailoverCandidates(vehicleKey, nowMs);
      if (candidates.length > 0) {
        const preferred = candidates[0]!;
        this.activeByVehicle.set(vehicleKey, preferred.linkId);
        return {
          outcome: 'failover',
          activeLinkId: preferred.linkId,
          previousLinkId: null,
          reason: 'Initial preferred link selected',
        };
      }
      const connected = this.linksFor(vehicleKey).filter((l) => l.connected);
      if (connected.length === 0) {
        return {
          outcome: 'none-available',
          activeLinkId: null,
          previousLinkId: null,
          reason: 'No connected link for this vehicle',
        };
      }
      const verifiedIds = new Set(
        connected
          .map((l) => canonicalControllerIdentity(l.controllerIdentity))
          .filter((id): id is string => id !== null),
      );
      if (verifiedIds.size > 1) {
        return {
          outcome: 'none-available',
          activeLinkId: null,
          previousLinkId: null,
          reason: 'Refusing automatic selection: conflicting physical controller identities',
        };
      }
      if (connected.length === 1) {
        const only = connected[0]!;
        this.activeByVehicle.set(vehicleKey, only.linkId);
        return {
          outcome: 'failover',
          activeLinkId: only.linkId,
          previousLinkId: null,
          reason: 'Initial preferred link selected',
        };
      }
      return {
        outcome: 'none-available',
        activeLinkId: null,
        previousLinkId: null,
        reason: 'Refusing automatic selection: controller identity is missing or unverified',
      };
    }

    const activeIdentity = canonicalControllerIdentity(active.controllerIdentity);
    const bestBackup = this.findFailoverCandidates(vehicleKey, nowMs)[0] ?? null;

    if (!active.connected) {
      if (!bestBackup) {
        this.activeByVehicle.delete(vehicleKey);
        const hasAnyConnected = this.linksFor(vehicleKey).some((l) => l.connected);
        const reason = !hasAnyConnected
          ? 'No connected link for this vehicle'
          : activeIdentity === null
            ? 'Refusing failover: active link lacks a verified physical controller identity'
            : 'Refusing failover: no connected backup matches the verified physical controller identity';
        return {
          outcome: 'none-available',
          activeLinkId: null,
          previousLinkId: active.linkId,
          reason,
        };
      }
      this.activeByVehicle.set(vehicleKey, bestBackup.linkId);
      return {
        outcome: 'failover',
        activeLinkId: bestBackup.linkId,
        previousLinkId: active.linkId,
        reason: 'Active link disconnected',
      };
    }

    if (!bestBackup) {
      return {
        outcome: 'keep',
        activeLinkId: active.linkId,
        previousLinkId: active.linkId,
        reason: 'Active link remains preferred',
      };
    }

    // Switch only when active is stale or the verified backup scores much better.
    const activeScore = this.score(active, nowMs);
    if (this.score(bestBackup, nowMs) < activeScore - 500) {
      this.activeByVehicle.set(vehicleKey, bestBackup.linkId);
      return {
        outcome: 'failover',
        activeLinkId: bestBackup.linkId,
        previousLinkId: active.linkId,
        reason: 'Preferred link is healthier',
      };
    }
    return {
      outcome: 'keep',
      activeLinkId: active.linkId,
      previousLinkId: active.linkId,
      reason: 'Active link within hysteresis margin',
    };
  }

  /**
   * Operator-selected active link. Only a connected link already bound
   * to this vehicle (same verified controller identity) may be selected;
   * anything else throws instead of silently merging identities.
   */
  setActive(vehicleKey: VehicleKey, linkId: string): ManagedLink {
    const link = this.links.get(linkId);
    if (!link || link.vehicleKey !== vehicleKey)
      throw new Error('Link is not bound to this vehicle');
    if (!link.connected)
      throw new Error('Cannot select a disconnected link as active');
    const active = this.activeLink(vehicleKey);
    if (active && active.linkId !== linkId) {
      const activeId = canonicalControllerIdentity(active.controllerIdentity);
      const nextId = canonicalControllerIdentity(link.controllerIdentity);
      if (activeId !== null && (nextId === null || nextId !== activeId))
        throw new Error('Link controller identity does not match the active verified controller');
    }
    this.activeByVehicle.set(vehicleKey, linkId);
    return link;
  }

  /**
   * Command de-duplication guard: returns true when this command should be
   * sent now, false when the same command id was already sent within the
   * window (failover must not duplicate it on the new link).
   */
  claimCommand(vehicleKey: VehicleKey, commandId: string, nowMs = Date.now(), windowMs = 5000): boolean {
    const key = `${vehicleKey}:${commandId}`;
    const last = this.sentCommands.get(key);
    if (last !== undefined && nowMs - last < windowMs) return false;
    this.sentCommands.set(key, nowMs);
    return true;
  }

  /**
   * Release a previously claimed command id after an unsuccessful or failed
   * attempt so deliberate operator retries are never suppressed.
   */
  releaseCommand(vehicleKey: VehicleKey, commandId: string): void {
    this.sentCommands.delete(`${vehicleKey}:${commandId}`);
  }

  pruneCommands(nowMs = Date.now(), windowMs = 5000): void {
    for (const [key, at] of this.sentCommands) if (nowMs - at >= windowMs) this.sentCommands.delete(key);
  }
}
