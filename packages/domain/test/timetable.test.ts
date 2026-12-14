import { describe, expect, it } from 'vitest';
import { nextClassToday } from '../src/timetable';

// Wed 2026-11-18 15:00 in New York (20:00Z).
const NOW = new Date('2026-11-18T20:00:00Z');
const cal = (...events: string[]) =>
  [
    'BEGIN:VCALENDAR',
    ...events.map((e) => `BEGIN:VEVENT\r\n${e}\r\nEND:VEVENT`),
    'END:VCALENDAR',
  ].join('\r\n');

describe('nextClassToday', () => {
  it('finds the next weekly class today, in campus time', () => {
    const ics = cal(
      'DTSTART;TZID=America/New_York:20260902T161500\r\nRRULE:FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=20261211T000000Z',
      'DTSTART;TZID=America/New_York:20260902T173000\r\nRRULE:FREQ=WEEKLY;BYDAY=WE',
      'DTSTART;TZID=America/New_York:20260903T153000\r\nRRULE:FREQ=WEEKLY;BYDAY=TH', // not today
      'DTSTART;TZID=America/New_York:20260902T100000\r\nRRULE:FREQ=WEEKLY;BYDAY=WE', // already over
    );
    expect(nextClassToday(ics, NOW)?.toISOString()).toBe('2026-11-18T21:15:00.000Z');
  });

  it('handles UTC times, one-off events, UNTIL and all-day events', () => {
    expect(nextClassToday(cal('DTSTART:20261118T220000Z'), NOW)?.toISOString()).toBe(
      '2026-11-18T22:00:00.000Z',
    );
    expect(
      nextClassToday(cal('DTSTART:20260902T170000\r\nRRULE:FREQ=WEEKLY;UNTIL=20261101'), NOW),
    ).toBeNull();
    expect(nextClassToday(cal('DTSTART;VALUE=DATE:20261118'), NOW)).toBeNull();
    expect(nextClassToday('not a calendar', NOW)).toBeNull();
  });

  it('skips cancelled and unreadable events instead of throwing', () => {
    const later = 'DTSTART;TZID=America/New_York:20261118T170000';
    expect(
      nextClassToday(
        cal(
          'DTSTART;TZID=Eastern Standard Time:20261118T160000',
          'DTSTART:20261318T160000',
          'DTSTART;TZID=America/New_York:20261118T161500\r\nSTATUS:CANCELLED',
          later,
        ),
        NOW,
      )?.toISOString(),
    ).toBe('2026-11-18T22:00:00.000Z');
  });
});
