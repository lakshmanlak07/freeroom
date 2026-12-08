/**
 * Check-in, no-show release, end early and extend (docs/global/FEATURE_BACKLOG.md 1, 2, 28).
 * These only ever shorten, release or lengthen a reservation's OWN slots. Class slots are never
 * touched here: extending goes through the same BR-1 class check and BR-8 slot locks as creating.
 */
import type { ReservationStatus } from '@freeroom/shared';
import { err, ok, type Result } from './result';
import { MINUTE_MS, SLOT_MS, isSlotAligned } from './time';

export const CHECKIN_OPENS_MINUTES = 10;
export const NO_SHOW_GRACE_MINUTES = 15;
/** "Running late": one extension of the grace period, counted from start. */
export const RUNNING_LATE_GRACE_MINUTES = 30;

export interface CheckInRes {
  status: ReservationStatus;
  start: Date;
  end: Date;
  checkedInAt: string | null;
}

export const checkInOpensAt = (start: Date) =>
  new Date(start.getTime() - CHECKIN_OPENS_MINUTES * MINUTE_MS);

export const noShowAt = (start: Date, runningLate = false) =>
  new Date(
    start.getTime() +
      (runningLate ? RUNNING_LATE_GRACE_MINUTES : NO_SHOW_GRACE_MINUTES) * MINUTE_MS,
  );

/** Check in from 10 minutes before start until the end. */
export function canCheckIn(res: CheckInRes, now: Date): Result {
  if (res.status !== 'CONFIRMED' || res.checkedInAt) return err('INVALID_TRANSITION');
  if (now < checkInOpensAt(res.start)) return err('TOO_EARLY');
  if (now >= res.end) return err('IN_PAST');
  return ok();
}

/** Only before the normal grace period runs out, and only when not checked in. */
export function canRunLate(res: CheckInRes, now: Date): Result {
  if (res.status !== 'CONFIRMED' || res.checkedInAt) return err('INVALID_TRANSITION');
  if (now >= noShowAt(res.start)) return err('CUTOFF_PASSED');
  return ok();
}

/** Sweeper: confirmed, nobody checked in, grace period over. */
export const shouldReleaseNoShow = (res: CheckInRes, now: Date, runningLate = false): boolean =>
  res.status === 'CONFIRMED' && !res.checkedInAt && now >= noShowAt(res.start, runningLate);

/** Next slot boundary at or after `now`: the new end when leaving early. */
export const earlyEnd = (now: Date): Date => new Date(Math.ceil(now.getTime() / SLOT_MS) * SLOT_MS);

/** End early while in progress, when at least one whole slot would be given back. */
export function canEndEarly(res: CheckInRes, now: Date): Result {
  if (res.status !== 'CONFIRMED') return err('INVALID_TRANSITION');
  if (now <= res.start) return err('TOO_EARLY'); // not started: cancel instead
  if (earlyEnd(now) >= res.end) return err('IN_PAST');
  return ok();
}

/** Extend a confirmed reservation that has not ended. Class and slot checks happen at write. */
export function canExtend(res: CheckInRes, newEnd: Date, now: Date, maxMinutes: number): Result {
  if (res.status !== 'CONFIRMED') return err('INVALID_TRANSITION');
  if (now >= res.end) return err('IN_PAST');
  if (newEnd <= res.end || !isSlotAligned(newEnd)) return err('INVALID_SLOT_BOUNDARY');
  if (newEnd.getTime() - res.start.getTime() > maxMinutes * MINUTE_MS) {
    return err('DURATION_EXCEEDED', { maxMinutes });
  }
  return ok();
}
