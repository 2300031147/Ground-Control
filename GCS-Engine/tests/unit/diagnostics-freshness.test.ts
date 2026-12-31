import { describe, expect, it } from 'vitest';
import { firmwareTextFindings, ACTIVE_STATUS_TEXT_MS } from '../../src/services/diagnostics/index.js';

const NOW = 1_700_000_000_000;
const key = 'sys:1:1' as never;

describe('firmwareTextFindings freshness', () => {
  it('includes fresh warning texts as active findings', () => {
    const out = firmwareTextFindings(
      key,
      [{ severity: 3, text: 'PreArm: Compass not calibrated', receivedAtMs: NOW - 1000 }],
      NOW,
    );
    expect(out).toHaveLength(1);
    expect(out[0]!.code).toBe('FIRMWARE_STATUSTEXT');
    expect(out[0]!.severity).toBe('Error');
    expect(out[0]!.timestampMs).toBe(NOW - 1000);
  });

  it('excludes stale texts so resolved conditions stop appearing as active faults', () => {
    const out = firmwareTextFindings(
      key,
      [{ severity: 2, text: 'PreArm: Barometer not calibrated', receivedAtMs: NOW - ACTIVE_STATUS_TEXT_MS - 1 }],
      NOW,
    );
    expect(out).toHaveLength(0);
  });

  it('keeps the boundary inclusive', () => {
    const out = firmwareTextFindings(
      key,
      [{ severity: 4, text: 'Battery low', receivedAtMs: NOW - ACTIVE_STATUS_TEXT_MS }],
      NOW,
    );
    expect(out).toHaveLength(1);
  });

  it('ignores fresh informational texts', () => {
    const out = firmwareTextFindings(
      key,
      [{ severity: 6, text: 'EKF3 IMU0 is using GPS', receivedAtMs: NOW }],
      NOW,
    );
    expect(out).toHaveLength(0);
  });
});
