/**
 * BR-10 (FreeRoom Global): the campus time helpers, bound to the current tenant's time zone.
 * Inside services/api, import these, never the raw ones from @freeroom/domain (ESLint enforces it),
 * so "today", day partitions, ICS times and NL dates are always in the campus's own zone.
 */
import * as time from '@freeroom/domain';
import type { Interval } from '@freeroom/domain';
import { currentTimeZone } from './tenantContext';

export const campusDay = (d: Date) => time.campusDay(d, currentTimeZone());
export const formatCampus = (d: Date, pattern: string) =>
  time.formatCampus(d, pattern, currentTimeZone());
export const campusWeekOf = (d: Date) => time.campusWeekOf(d, currentTimeZone());
export const campusDayStart = (day: string) => time.campusDayStart(day, currentTimeZone());
export const campusDaysOf = (iv: Interval) => time.campusDaysOf(iv, currentTimeZone());
export const campusLocalToUtc = (local: string) => time.campusLocalToUtc(local, currentTimeZone());
