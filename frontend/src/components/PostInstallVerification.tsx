import React, { useEffect, useRef, useState } from 'react';
import { Section, useRead, useTask } from './Tools.tsx';
import { post } from './ReleasePicker.tsx';
import {
  isStartupConfirmedStatus,
  rebootStatus,
  type Device,
  type Installed,
  type Stack,
} from '../planning/firmwareUpdate.ts';
import type { Vehicle } from '../contracts.ts';
import type { PostDfuMspContext } from '../planning/betaflightStartup.ts';
import { MspStartupCheck } from './FpvFirmware.tsx';

export interface PostInstallVerificationProps {
  /** USB serial of the controller that was flashed (before reboot). */
  serial: string;
  /** Additional recorded USB identity (application-mode serial captured
   *  before bootloader entry); either identity recognizes the controller. */
  serialAliases?: string[];
  started: number;
  image: {
    stack: Stack;
    version: string;
    family: string;
    channel: string;
    model: string;
    boardId: number;
  };
  installSessionId?: string;
  /** Betaflight/INAV read-only MSP verification context, when applicable. */
  expectedMsp?: PostDfuMspContext;
}

/**
 * Shared post-installation startup verification used by the guided wizard,
 * manual firmware installation, and DFU recovery flows. The controller must
 * be rediscovered after reboot and the expected firmware confirmed with the
 * stack-appropriate protocol; session completion is always decided by the
 * backend (fresh telemetry / backend MSP probe), never by UI state alone.
 * Unverifiable outcomes stay explicitly unconfirmed.
 */
export function PostInstallVerification({ serial, serialAliases, started, image, installSessionId, expectedMsp }: PostInstallVerificationProps) {
  const devices = useRead('recovery/devices', 1500);
  const discovery = useRead('usb', 1500);
  const links = useRead('vehicles', 1500);
  const [backendResult, setBackendResult] = useState<{ verified: boolean; detail?: string; matchLevel?: string }>();
  const [mspPort, setMspPort] = useState('');
  const autoVerifyDone = useRef('');
  const { run, busy, feedback } = useTask();

  const installed: Installed = {
    serial,
    serialAliases,
    started,
    installSessionId,
    image: { ...image, sha256: '', integrity: '', imageSize: 0 },
  };
  // Polls start empty: never pass undefined into rebootStatus (it filters).
  const deviceList: Device[] = Array.isArray(devices.data?.devices) ? devices.data.devices : [];
  const portList = Array.isArray(discovery.data?.ports)
    ? (discovery.data.ports as { radio: boolean; path: string; linkId: string }[])
    : [];
  const vehicleList: Vehicle[] = Array.isArray(links.data?.vehicles) ? links.data.vehicles : [];
  const message = expectedMsp ? null : rebootStatus(installed, deviceList, portList, vehicleList);
  const frontendConfirmed = expectedMsp ? false : isStartupConfirmedStatus(message);
  const overdue = !expectedMsp && !message && Date.now() - started > 90000;

  const verifyWithBackend = (port?: string, confirmSerial?: string) => {
    if (!installSessionId) return Promise.resolve(undefined);
    return post<{ verified: boolean; detail?: string; matchLevel?: string }>('firmware/install-sessions/verify-complete', {
      sessionId: installSessionId,
      ...(port ? { port } : {}),
      ...(confirmSerial ? { confirmApplicationSerial: confirmSerial, operatorConfirmedSerial: true } : {}),
    }).then((res) => {
      setBackendResult(res);
      return res;
    });
  };
  // Changed-serial resolution: exactly one other USB serial device is
  // present. The operator may explicitly confirm it is the same physical
  // controller (printed label / port), which binds the new identity.
  const recordedSerialsLower = [serial, ...(serialAliases ?? [])].filter(Boolean).map((s) => s.toLowerCase());
  const confirmCandidates = deviceList.filter(
    (d) => d.serialNumber && !recordedSerialsLower.includes(d.serialNumber.toLowerCase()),
  );

  useEffect(() => {
    if (!installSessionId || autoVerifyDone.current === installSessionId) return;
    if (frontendConfirmed) {
      autoVerifyDone.current = installSessionId;
      void verifyWithBackend().catch(() => { autoVerifyDone.current = ''; });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frontendConfirmed, installSessionId]);

  return (
    <Section title="Post-installation startup verification">
      {expectedMsp ? (
        <MspStartupCheck
          expected={expectedMsp}
          restart={{ bootRequested: true, bootAcknowledged: true }}
          onOutcome={(outcome, _classification, portUsed) => {
            if (portUsed) setMspPort(portUsed);
            if (outcome?.state === 'confirmed' && portUsed && installSessionId &&
                autoVerifyDone.current !== installSessionId) {
              autoVerifyDone.current = installSessionId;
              void verifyWithBackend(portUsed).catch(() => { autoVerifyDone.current = ''; });
            }
          }}
        />
      ) : (
        <p role={overdue ? 'alert' : 'status'}>
          {message ?? (overdue
            ? 'Startup unconfirmed. The same controller has not reported its running firmware version. Do not fly or repeat the flash; check the USB connection and manufacturer recovery instructions.'
            : 'Write verified. Waiting for the same controller (same USB serial) to report its running firmware version…')}
        </p>
      )}
      {installSessionId ? (
        <div className="tool-row">
          <button
            disabled={busy}
            onClick={() => run(async () => {
              const res = await verifyWithBackend(mspPort || undefined);
              return res?.verified
                ? `Backend startup verification confirmed: ${res.detail ?? ''}`
                : `Backend startup verification did not confirm completion: ${res?.detail ?? 'unconfirmed'}. The installation record remains incomplete.`;
            })}
          >
            Verify startup with backend
          </button>
          {backendResult?.verified && <span role="status">Startup verified by backend{(backendResult.detail ? ` — ${backendResult.detail}` : '')}{backendResult.matchLevel ? ` (${backendResult.matchLevel} version match)` : ''}</span>}
          {backendResult && !backendResult.verified && (
            <span role="alert">Not completed: {backendResult.detail ?? 'unconfirmed'}</span>
          )}
          {!backendResult?.verified && confirmCandidates.map((c) => (
            <button
              key={c.path}
              disabled={busy}
              onClick={() => run(async () => {
                // MSP verification probes a concrete port; telemetry binds
                // by the confirmed serial.
                const res = expectedMsp
                  ? await verifyWithBackend(c.path, c.serialNumber)
                  : await verifyWithBackend(undefined, c.serialNumber);
                return res?.verified
                  ? 'Backend confirmed startup on the operator-confirmed controller identity.'
                  : 'Backend still did not confirm startup on the confirmed identity.';
              })}
            >
              Confirm serial {c.serialNumber} on {c.path} is this controller
            </button>
          ))}
        </div>
      ) : (
        <p role="status">No persistent install session is attached to this flow; startup remains operator-confirmed only.</p>
      )}
      {feedback}
    </Section>
  );
}
