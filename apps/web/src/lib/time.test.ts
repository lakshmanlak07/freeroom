import { describe, expect, it, afterEach } from 'vitest';
import {
  isDay,
  isHm,
  setCampusTime,
  fmtTime,
  campusDay,
  campusLocalToUtc,
  campusTimeZone,
} from './time';

describe('URL param guards (audit L3)', () => {
  it('accepts well-formed days and times', () => {
    expect(isDay('2026-11-17')).toBe(true);
    expect(isHm('09:30')).toBe(true);
    expect(isHm('23:59')).toBe(true);
  });
  it('rejects garbage that used to crash the page', () => {
    for (const bad of [
      'foo',
      '',
      null,
      undefined,
      '2026-13-01',
      '2026-11-32',
      '2026-02-31',
      '17/11/2026',
    ])
      expect(isDay(bad)).toBe(false);
    for (const bad of ['9:30', '24:00', '12:60', 'noon', null]) expect(isHm(bad)).toBe(false);
  });
});

describe('FreeRoom Global: campus time zone and locale come from the tenant', () => {
  afterEach(() => setCampusTime('America/New_York', 'en-US'));
  const at = new Date('2026-11-17T14:00:00Z');

  it('UMass default: New York, 12-hour', () => {
    expect(fmtTime(at)).toBe('9:00 AM');
  });

  it('Stockholm: local time, 24-hour', () => {
    setCampusTime('Europe/Stockholm', 'sv-SE');
    expect(fmtTime(at)).toBe('15:00');
    expect(campusDay(new Date('2026-11-17T23:30:00Z'))).toBe('2026-11-18');
  });

  it('Kolkata (+5:30): local wall time converts correctly', () => {
    setCampusTime('Asia/Kolkata', 'en-IN');
    expect(campusLocalToUtc('2026-11-17T09:00').toISOString()).toBe('2026-11-17T03:30:00.000Z');
    expect(campusTimeZone()).toBe('Asia/Kolkata');
  });
});
