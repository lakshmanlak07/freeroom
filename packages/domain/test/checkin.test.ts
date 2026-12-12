import { checkWeeklyCap, isLastMinute, withWeeklyCap } from '../src/permissions';
import { campusWeekOf } from '../src/time';
import { roomTypeOf } from '../src/validation';
import { describe, expect, it } from 'vitest';
import {
  bookingPausedUntil,
  canCheckIn,
  canEndEarly,
  canExtend,
  canRunLate,
  canShrink,
  earlyEnd,
  shouldReleaseNoShow,
} from '../src/checkin';

const MIN = 60_000;
const start = new Date('2026-11-20T19:00:00Z');
const end = new Date('2026-11-20T20:00:00Z');
const at = (min: number) => new Date(start.getTime() + min * MIN);
const res = { status: 'CONFIRMED' as const, start, end, checkedInAt: null };
const code = (r: { ok: boolean; code?: string }) => (r.ok ? 'ok' : r.code);

describe('check-in window = [start − 10 min, end)', () => {
  it('opens 10 minutes before start and closes at end', () => {
    expect(code(canCheckIn(res, at(-11)))).toBe('TOO_EARLY');
    expect(code(canCheckIn(res, at(-10)))).toBe('ok');
    expect(code(canCheckIn(res, at(59)))).toBe('ok');
    expect(code(canCheckIn(res, at(60)))).toBe('IN_PAST');
  });
  it('needs a confirmed reservation that is not checked in yet', () => {
    expect(code(canCheckIn({ ...res, status: 'PENDING_CONFIRMATION' }, at(0)))).toBe(
      'INVALID_TRANSITION',
    );
    expect(code(canCheckIn({ ...res, checkedInAt: at(0).toISOString() }, at(1)))).toBe(
      'INVALID_TRANSITION',
    );
  });
});

describe('no-show release', () => {
  it('releases at start + 15 min, never earlier, never when checked in', () => {
    expect(shouldReleaseNoShow(res, at(14))).toBe(false);
    expect(shouldReleaseNoShow(res, at(15))).toBe(true);
    expect(shouldReleaseNoShow({ ...res, checkedInAt: at(2).toISOString() }, at(30))).toBe(false);
    expect(shouldReleaseNoShow({ ...res, status: 'CANCELLED' }, at(30))).toBe(false);
  });
  it('running late moves the release to start + 30 min, and must be asked before + 15', () => {
    expect(shouldReleaseNoShow(res, at(29), true)).toBe(false);
    expect(shouldReleaseNoShow(res, at(30), true)).toBe(true);
    expect(code(canRunLate(res, at(14)))).toBe('ok');
    expect(code(canRunLate(res, at(15)))).toBe('CUTOFF_PASSED');
  });
});

describe('end early', () => {
  it('rounds up to the next slot boundary', () => {
    expect(earlyEnd(at(1))).toEqual(at(15));
    expect(earlyEnd(at(15))).toEqual(at(15));
  });
  it('only while in progress and when a slot is given back', () => {
    expect(code(canEndEarly(res, at(0)))).toBe('TOO_EARLY');
    expect(code(canEndEarly(res, at(20)))).toBe('ok');
    expect(code(canEndEarly(res, at(46)))).toBe('IN_PAST'); // would end at :60 anyway
  });
});

describe('extend', () => {
  it('needs a later slot-aligned end within the role limit', () => {
    expect(code(canExtend(res, at(90), at(30), 120))).toBe('ok');
    expect(code(canExtend(res, at(60), at(30), 120))).toBe('INVALID_SLOT_BOUNDARY');
    expect(code(canExtend(res, at(70), at(30), 120))).toBe('INVALID_SLOT_BOUNDARY');
    expect(code(canExtend(res, at(135), at(30), 120))).toBe('DURATION_EXCEEDED');
    expect(code(canExtend(res, at(90), at(60), 120))).toBe('IN_PAST');
  });
});

describe('shorten', () => {
  it('needs an earlier slot-aligned end that is after start and after now', () => {
    expect(code(canShrink(res, at(30), at(-60)))).toBe('ok');
    expect(code(canShrink(res, at(45), at(20)))).toBe('ok');
    expect(code(canShrink(res, at(60), at(0)))).toBe('INVALID_SLOT_BOUNDARY'); // not shorter
    expect(code(canShrink(res, at(0), at(-60)))).toBe('INVALID_SLOT_BOUNDARY'); // nothing left
    expect(code(canShrink(res, at(40), at(0)))).toBe('INVALID_SLOT_BOUNDARY');
    expect(code(canShrink(res, at(15), at(20)))).toBe('IN_PAST'); // end early instead
    expect(code(canShrink({ ...res, status: 'PENDING_CONFIRMATION' }, at(30), at(0)))).toBe(
      'INVALID_TRANSITION',
    );
  });
});

describe('no-show strikes', () => {
  const day = (n: number) => new Date(start.getTime() + n * 1440 * MIN);
  it('3 no-shows in 30 days pause new bookings for 7 days from the latest', () => {
    expect(bookingPausedUntil([day(0), day(1)], day(2))).toBeNull();
    expect(bookingPausedUntil([day(0), day(1), day(2)], day(2))).toEqual(day(9));
    expect(bookingPausedUntil([day(0), day(1), day(2)], day(9))).toBeNull(); // pause over
  });
  it('a no-show older than 30 days does not count', () => {
    expect(bookingPausedUntil([day(0), day(29), day(30)], day(30))).toBeNull();
    expect(bookingPausedUntil([day(1), day(29), day(30)], day(30))).toEqual(day(37));
  });
});

describe('weekly cap', () => {
  it('counts what is booked this week plus the new minutes; no cap means no limit', () => {
    expect(checkWeeklyCap(300, 60, 360).ok).toBe(true);
    expect(code(checkWeeklyCap(300, 75, 360))).toBe('QUOTA_EXCEEDED');
    expect(checkWeeklyCap(9999, 60, undefined).ok).toBe(true);
    expect(withWeeklyCap(360).STUDENT.maxWeeklyMinutes).toBe(360);
    expect(withWeeklyCap(360).FACULTY.maxWeeklyMinutes).toBeUndefined();
  });
  it('the campus week runs Monday to Monday in campus time', () => {
    // Sun 2026-11-22 23:30 New York is still the week of Mon 2026-11-16.
    expect(campusWeekOf(new Date('2026-11-23T04:30:00Z'))).toEqual({
      start: new Date('2026-11-16T05:00:00Z'),
      end: new Date('2026-11-23T05:00:00Z'),
    });
  });
});

describe('room type and last-minute bookings', () => {
  it('guesses the room type from computers, then seats', () => {
    expect(roomTypeOf({ capacity: 200, equipment: ['computers'] })).toBe('computerLab');
    expect(roomTypeOf({ capacity: 60, equipment: [] })).toBe('lectureHall');
    expect(roomTypeOf({ capacity: 59, equipment: ['projector'] })).toBe('classroom');
  });
  it('last-minute means starting within the window, and off when no window is set', () => {
    expect(isLastMinute(at(30), at(0), 30)).toBe(true);
    expect(isLastMinute(at(31), at(0), 30)).toBe(false);
    expect(isLastMinute(at(5), at(0), undefined)).toBe(false);
  });
});
