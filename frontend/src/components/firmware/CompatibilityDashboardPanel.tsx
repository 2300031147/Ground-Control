import React, { useState } from 'react';
import {
  parseCompatibilityDashboardResponse,
  type CompatibilityDashboardRow,
} from '../../planning/firmwareContracts.ts';
import { Section, useRead } from '../Tools.tsx';

/**
 * Task 026: Hardware compatibility dashboard under components/firmware/.
 * Displays available versions (pinned vs reviewed-catalog baseline), hardware
 * revisions (with revision-confirmation requirements), complete deduplicated
 * installation and recovery methods, bootloader notes, and validation status
 * from GET /api/firmware/compatibility (runtime-validated via Task 117).
 */
export function CompatibilityDashboardPanel() {
  const { data, error } = useRead('firmware/compatibility');
  const [filter, setFilter] = useState('');
  const [stackFilter, setStackFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  const parsed = data !== undefined ? parseCompatibilityDashboardResponse(data) : undefined;
  const summary = parsed?.ok ? parsed.value : undefined;
  const rows: CompatibilityDashboardRow[] = summary?.rows ?? [];
  const byValidation = summary?.byValidationStatus ?? {};

  const shown = rows
    .filter((r) => {
      if (filter && !`${r.manufacturer} ${r.model} ${r.processor} ${r.targets.join(' ')}`.toLowerCase().includes(filter.toLowerCase())) {
        return false;
      }
      if (stackFilter && !r.firmwareFamilies.includes(stackFilter)) return false;
      if (statusFilter && r.validationStatus !== statusFilter) return false;
      return true;
    })
    .slice(0, 100);

  return (
    <Section title="Hardware compatibility">
      {error ? (
        <p role="alert">Compatibility database unavailable: {error}</p>
      ) : data === undefined ? (
        <p>Loading compatibility database…</p>
      ) : !parsed?.ok ? (
        <p role="alert">Compatibility response failed validation: {parsed?.errors.join('; ')}</p>
      ) : (
        <>
          <p>
            {summary!.totalBoards} boards · reviewed {summary!.reviewedAt} ·
            software-reviewed {byValidation['software-reviewed'] ?? 0} · documented{' '}
            {byValidation.documented ?? 0} · physically validated {byValidation['physically-validated'] ?? 0} ·
            blocked {byValidation.blocked ?? 0}. Statuses come from the reviewed hardware database;
            software-reviewed is not a physical flight-test claim.
          </p>
          <div className="tool-row">
            <input
              aria-label="Filter compatibility boards"
              placeholder="Filter by manufacturer, model, MCU or target"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
            <select aria-label="Filter by firmware stack" value={stackFilter} onChange={(e) => setStackFilter(e.target.value)}>
              <option value="">All stacks</option>
              <option value="ardupilot">ArduPilot</option>
              <option value="px4">PX4</option>
              <option value="betaflight">Betaflight</option>
              <option value="inav">INAV</option>
            </select>
            <select aria-label="Filter by validation status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="">All statuses</option>
              <option value="software-reviewed">software-reviewed</option>
              <option value="documented">documented</option>
              <option value="physically-validated">physically-validated</option>
              <option value="blocked">blocked</option>
            </select>
          </div>
          <table>
            <thead>
              <tr>
                <th>Manufacturer</th>
                <th>Model &amp; Revisions</th>
                <th>Available Versions</th>
                <th>Install Methods</th>
                <th>Recovery Methods</th>
                <th>Validation</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.boardId}>
                  <td>{r.manufacturer}</td>
                  <td>
                    <strong>{r.model}</strong>
                    {r.processor ? <div><small>{r.processor}{r.flashBytes ? ` · ${Math.round(r.flashBytes / 1024)} KiB` : ''}</small></div> : null}
                    {r.revisions.length > 0 && (
                      <div>
                        <small>
                          Rev: {r.revisions.join(', ')}
                          {r.requiresRevisionConfirm ? ' (confirm required)' : ''}
                        </small>
                      </div>
                    )}
                    {r.ambiguityGroup && <div><small>Shared ID group: {r.ambiguityGroup}</small></div>}
                  </td>
                  <td>
                    {r.availableVersions.length > 0 ? (
                      <ul style={{ margin: 0, paddingLeft: '1rem' }}>
                        {r.availableVersions.map((v, idx) => (
                          <li key={`${v.stack}-${v.target}-${v.family ?? idx}`}>
                            <small>
                              {v.stack}{v.family ? ` ${v.family}` : ''}: {v.version} ({v.target})
                              {v.source === 'reviewed-catalog' ? ' [catalog baseline]' : ''}
                            </small>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <small>{r.firmwareFamilies.join(', ') || 'none'}</small>
                    )}
                  </td>
                  <td>
                    <small>{r.installationMethods.join(', ') || (r.recoveryStatus === 'blocked' ? 'blocked' : 'unavailable')}</small>
                    {r.bootloaderNote && <div><small>{r.bootloaderNote}</small></div>}
                  </td>
                  <td>
                    <small>{r.recoveryMethods.join(', ') || r.recoveryStatus}</small>
                    {r.blockReason && <div><small>{r.blockReason}</small></div>}
                  </td>
                  <td>
                    {r.validationStatus}
                    {r.docsUrl && (
                      <div>
                        <small>
                          <a href={r.docsUrl} target="_blank" rel="noreferrer">docs</a>
                        </small>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <small>
            Showing {shown.length} of {rows.length} boards
            {filter || stackFilter || statusFilter ? ' matching the filter' : ''}.
          </small>
        </>
      )}
    </Section>
  );
}
