import { describe, expect, it } from 'vitest';
import { FlightControlService } from '../../src/services/flight-control/index.js';
import { RedundantLinkManager } from '../../src/services/flight-control/redundant-links.js';
import { SecurityManager } from '../../src/security/index.js';
import { makeVehicleKey, type VehicleKey } from '../../src/models/index.js';

const key = makeVehicleKey('serial-1', 1, 1) as VehicleKey;
const auth = { authorized: true, actor: 'operator-1' };

function makeService(guard?: { claim(k: VehicleKey, id: string): { claimed: boolean; id: string }; activeLinkId(k: VehicleKey): string | null }) {
  const executed: Array<{ linkId: string }> = [];
  const audits: Array<Record<string, unknown>> = [];
  const svc = new FlightControlService(
    { getSession: () => ({ connectionStatus: 'connected', identity: { linkId: 'serial-1', systemId: 1, componentId: 1 } }) } as never,
    {} as never,
    {
      execute: async (req: { linkId: string }) => {
        executed.push(req);
        return { txId: `tx-${executed.length}`, accepted: true, resultCode: 0, resultName: 'ACCEPTED' };
      },
    } as never,
    new SecurityManager({ allowFlightControlCommands: true }),
    { appendAudit: (a: Record<string, unknown>) => audits.push(a) } as never,
    { emit: () => undefined } as never,
  );
  if (guard) svc.setRedundantGuard(guard);
  return { svc, executed, audits };
}

describe('FlightControlService redundant-link guard (task 089)', () => {
  it('suppresses an identical command within the window without resending', async () => {
    const manager = new RedundantLinkManager();
    const { svc, executed, audits } = makeService({
      claim: (k, id) => ({ claimed: manager.claimCommand(k, id), id: `${id}@fixed` }),
      activeLinkId: () => null,
    });
    const first = await svc.returnToLaunch(key, auth);
    const second = await svc.returnToLaunch(key, auth);
    expect(first.accepted).toBe(true);
    expect(second.accepted).toBe(false);
    expect(second.resultName).toBe('DUPLICATE_SUPPRESSED');
    expect(executed).toHaveLength(1);
    expect(audits.some((a) => a.outcome === 'duplicate_suppressed')).toBe(true);
  });

  it('does not suppress distinct commands (arm vs disarm, different params)', async () => {
    const manager = new RedundantLinkManager();
    const { svc, executed } = makeService({
      claim: (k, id) => ({ claimed: manager.claimCommand(k, id), id }),
      activeLinkId: () => null,
    });
    await svc.armDisarm(key, true, auth);
    await svc.armDisarm(key, false, auth);
    await svc.returnToLaunch(key, auth);
    expect(executed).toHaveLength(3);
  });

  it('routes via the active redundant link when the guard reports one', async () => {
    const { svc, executed } = makeService({
      claim: () => ({ claimed: true, id: 'x' }),
      activeLinkId: () => 'udp-1',
    });
    await svc.returnToLaunch(key, auth);
    expect(executed[0]!.linkId).toBe('udp-1');
  });

  it('without a guard, commands pass through unchanged', async () => {
    const { svc, executed } = makeService();
    await svc.returnToLaunch(key, auth);
    await svc.returnToLaunch(key, auth);
    expect(executed).toHaveLength(2);
    expect(executed[0]!.linkId).toBe('serial-1');
  });

  it('never suppresses disarm or retries after a rejected command (task 089)', async () => {
    const manager = new RedundantLinkManager();
    let calls = 0;
    const svc = new FlightControlService(
      { getSession: () => ({ connectionStatus: 'connected', identity: { linkId: 'serial-1', systemId: 1, componentId: 1 } }) } as never,
      {} as never,
      {
        execute: async () => {
          calls += 1;
          return calls === 1
            ? { txId: `tx-${calls}`, accepted: false, resultCode: 4, resultName: 'FAILED' }
            : { txId: `tx-${calls}`, accepted: true, resultCode: 0, resultName: 'ACCEPTED' };
        },
      } as never,
      new SecurityManager({ allowFlightControlCommands: true }),
      { appendAudit: () => undefined } as never,
      { emit: () => undefined } as never,
    );
    svc.setRedundantGuard({
      claim: (k, id) => ({ claimed: manager.claimCommand(k, id), id }),
      release: (k, id) => manager.releaseCommand(k, id),
      activeLinkId: () => null,
    });
    const first = await svc.returnToLaunch(key, auth);
    const retry = await svc.returnToLaunch(key, auth);
    expect(first.accepted).toBe(false);
    expect(retry.accepted).toBe(true);
    expect(calls).toBe(2);

    const d1 = await svc.armDisarm(key, false, auth);
    const d2 = await svc.armDisarm(key, false, auth);
    expect(d1.accepted).toBe(true);
    expect(d2.accepted).toBe(true);
    expect(calls).toBe(4);
  });
});
