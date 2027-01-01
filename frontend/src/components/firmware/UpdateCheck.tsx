import React, { useEffect, useState } from 'react';
import type { Vehicle } from '../../contracts.ts';
import type { Release } from '../../planning/firmwareUpdate.ts';
import { checkFirmwareUpdates, type FirmwareUpdateCheck as UpdateCheckResult } from '../../planning/firmwareUpdateCheck.ts';
import { Section } from '../Tools.tsx';
import { post } from '../ReleasePicker.tsx';

interface CheckTarget {
  stack: 'ardupilot' | 'px4';
  boardId: number;
}

function checkTarget(controller: Vehicle | null | undefined): CheckTarget | null {
  const identity = controller?.identity;
  if (!identity) return null;
  const stack =
    identity.firmwareFamily === 'px4' ? 'px4' : identity.firmwareFamily === 'ardupilot' ? 'ardupilot' : null;
  if (!stack) return null;
  const hardware = identity.hardware as { apjBoardId?: number; px4BoardId?: number } | undefined;
  const boardId = stack === 'px4' ? hardware?.px4BoardId : hardware?.apjBoardId;
  return typeof boardId === 'number' && boardId > 0 ? { stack, boardId } : null;
}

function statusLine(check: UpdateCheckResult): string {
  switch (check.status) {
    case 'update-available':
      return `Update available: ${check.recommended?.version} (${check.recommended?.channel}) is newer than ${check.currentVersion}.`;
    case 'up-to-date':
      return `Up to date: running the latest stable release (${check.currentVersion}).`;
    case 'ahead':
      return `Running ${check.currentVersion}, newer than the latest stable release (${check.latestStable?.version}).`;
    default:
      return `Running version (${check.currentVersion ?? 'unavailable'}) cannot be compared with the catalog.`;
  }
}

export function FirmwareUpdateCheck({ controller }: { controller: Vehicle | null | undefined }) {
  const target = checkTarget(controller);
  const current = controller?.identity.firmwareVersion?.formatted as string | undefined;
  const [catalog, setCatalog] = useState<Release[]>();
  const [problem, setProblem] = useState('');
  const [refresh, setRefresh] = useState(0);
  const stack = target?.stack;
  const boardId = target?.boardId;
  useEffect(() => {
    let mounted = true;
    setCatalog(undefined);
    setProblem('');
    if (!stack || !boardId) return;
    void post<{ releases: Release[] }>('firmware/catalog', { stack, boardId, refresh: refresh > 0 })
      .then((data) => {
        if (mounted) setCatalog(data.releases);
      })
      .catch((e) => {
        if (mounted) setProblem(e instanceof Error ? e.message : String(e));
      });
    return () => {
      mounted = false;
    };
  }, [stack, boardId, refresh]);
  const check = catalog && target ? checkFirmwareUpdates(catalog, current) : undefined;
  const loading = !!target && !catalog && !problem;
  return (
    <Section title="Firmware update check">
      {!controller && <p>Connect a controller to compare its running firmware with the latest release for its board.</p>}
      {controller && !target && (
        <p>
          This controller did not report an ArduPilot or PX4 board ID, so the latest release cannot be looked up. Connect it
          by USB so the board can be identified.
        </p>
      )}
      {controller && target && (
        <>
          <p>
            Running {current ?? 'version unavailable'} on board {target.boardId} (
            {target.stack === 'px4' ? 'PX4' : 'ArduPilot'}).
          </p>
          {problem && <p role="alert">{problem}</p>}
          {loading && <p>Checking the firmware catalog…</p>}
          {check && (
            <>
              <p role="status">{statusLine(check)}</p>
              {check.latestStable && (
                <p>
                  Latest stable: {check.latestStable.version} ({check.latestStable.model})
                </p>
              )}
              {check.latestBeta && (
                <p>
                  Latest beta: {check.latestBeta.version} ({check.latestBeta.model})
                </p>
              )}
              {check.status === 'update-available' && check.recommended && (
                <p>Use the USB update flow below to install {check.recommended.version}.</p>
              )}
            </>
          )}
          <button disabled={loading} onClick={() => setRefresh((n) => n + 1)}>
            Check again
          </button>
        </>
      )}
    </Section>
  );
}
