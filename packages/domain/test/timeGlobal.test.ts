import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  CAMPUS_TZ,
  campusDay,
  campusDayStart,
  campusDaysOf,
  campusLocalToUtc,
  formatCampus,
  isSlotAligned,
} from '../src/time';

/** FreeRoom Global BR-10: launch zones plus the awkward offsets (+5:30, +5:45, +9:30). */
const ZONES = [
  'America/New_York',
  'America/Los_Angeles',
  'Europe/London',
  'Europe/Stockholm',
  'Australia/Sydney',
  'Asia/Kolkata',
  'Asia/Kathmandu',
  'Australia/Adelaide',
];

describe('time helpers default to the UMass zone', () => {
  it('omitting tz equals passing CAMPUS_TZ', () => {
    const d = new Date('2026-03-08T07:30:00Z');
    expect(campusDay(d)).toBe(campusDay(d, CAMPUS_TZ));
    expect(campusDayStart('2026-03-08')).toEqual(campusDayStart('2026-03-08', CAMPUS_TZ));
  });
});

describe('per-tenant time zones', () => {
  it('the same instant is a different campus day in Sydney and New York', () => {
    const d = new Date('2026-12-02T20:00:00Z');
    expect(campusDay(d, 'America/New_York')).toBe('2026-12-02');
    expect(campusDay(d, 'Australia/Sydney')).toBe('2026-12-03');
  });

  it('Kolkata local 09:00 is 03:30 UTC and still slot-aligned', () => {
    const utc = campusLocalToUtc('2026-12-02T09:00', 'Asia/Kolkata');
    expect(utc.toISOString()).toBe('2026-12-02T03:30:00.000Z');
    expect(isSlotAligned(utc)).toBe(true);
  });

  it('formats in the tenant zone', () =>
    expect(formatCampus(new Date('2026-07-01T12:00:00Z'), 'HH:mm', 'Europe/Stockholm')).toBe(
      '14:00',
    ));

  it('London spring-forward day is 23 hours', () => {
    const start = campusDayStart('2026-03-29', 'Europe/London').getTime();
    const next = campusDayStart('2026-03-30', 'Europe/London').getTime();
    expect((next - start) / 3_600_000).toBe(23);
  });

  it('Sydney fall-back day is 25 hours (southern hemisphere, April)', () => {
    const start = campusDayStart('2026-04-05', 'Australia/Sydney').getTime();
    const next = campusDayStart('2026-04-06', 'Australia/Sydney').getTime();
    expect((next - start) / 3_600_000).toBe(25);
  });

  it('campusDaysOf splits by the tenant midnight', () => {
    const iv = {
      start: new Date('2026-12-02T12:00:00Z'),
      end: new Date('2026-12-02T15:00:00Z'),
    };
    expect(campusDaysOf(iv, 'America/New_York')).toEqual(['2026-12-02']);
    expect(campusDaysOf(iv, 'Australia/Sydney')).toEqual(['2026-12-02', '2026-12-03']);
  });

  it('property: local quarter-hours are UTC slot-aligned in every launch zone', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...ZONES),
        fc.integer({ min: 0, max: 364 }),
        fc.integer({ min: 0, max: 95 }),
        (tz, dayOffset, quarter) => {
          const day = new Date(Date.UTC(2026, 0, 1) + dayOffset * 86_400_000)
            .toISOString()
            .slice(0, 10);
          const hh = String(Math.floor(quarter / 4)).padStart(2, '0');
          const mm = String((quarter % 4) * 15).padStart(2, '0');
          return isSlotAligned(campusLocalToUtc(`${day}T${hh}:${mm}`, tz));
        },
      ),
    );
  });
});
