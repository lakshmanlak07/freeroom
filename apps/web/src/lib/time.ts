/**
 * Campus-time helpers for the UI. All math is on real instants; display is in the campus's own
 * time zone (FreeRoom Global BR-10), set once at boot from GET /tenant (lib/tenant.ts).
 */
import * as domain from '@freeroom/domain';
import { addDays } from '@freeroom/domain';
import { useEffect, useState } from 'react';

let campusTz = 'America/New_York';
let hour12 = true;

/** Set by loadTenant() before the first render. 12h/24h follows the campus locale. */
export function setCampusTime(timeZone: string, locale: string) {
  campusTz = timeZone;
  try {
    const hc = new Intl.DateTimeFormat(locale, { hour: 'numeric' }).resolvedOptions().hourCycle;
    hour12 = hc === 'h12' || hc === 'h11';
  } catch {
    hour12 = true;
  }
}
export const campusTimeZone = () => campusTz;

export { addDays };
export const campusDay = (d: Date) => domain.campusDay(d, campusTz);
export const campusLocalToUtc = (local: string) => domain.campusLocalToUtc(local, campusTz);
export const formatCampus = (d: Date, pattern: string) => domain.formatCampus(d, pattern, campusTz);

export const fmtTime = (d: Date | string) => formatCampus(new Date(d), hour12 ? 'h:mm a' : 'HH:mm');
export const fmtRange = (a: Date | string, b: Date | string) => `${fmtTime(a)} – ${fmtTime(b)}`;
export const fmtDay = (day: string) =>
  formatCampus(campusLocalToUtc(`${day}T12:00`), 'EEEE, MMM d');

/** "2h 14m", "45m", "under a minute". */
export function fmtDuration(ms: number) {
  if (ms < 60_000) return 'under a minute';
  const m = Math.floor(ms / 60_000);
  const h = Math.floor(m / 60);
  return h ? `${h}h ${m % 60}m` : `${m}m`;
}

/** Re-render on an interval so countdowns and the now-line move. */
export function useNow(intervalMs = 30_000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

/** "Free until 3:15 PM" / "Free for the rest of the day". */
export function freeUntilLabel(freeUntil: string | null) {
  if (!freeUntil) return 'Free';
  const d = new Date(freeUntil);
  return formatCampus(d, 'HH:mm') === '00:00'
    ? 'Free for the rest of the day'
    : `Free until ${fmtTime(d)}`;
}

/** URL params are user-editable: only well-formed values reach date math (audit L3). */
export const isDay = (s: string | null | undefined): s is string =>
  !!s &&
  /^\d{4}-\d{2}-\d{2}$/.test(s) &&
  !Number.isNaN(Date.parse(s)) &&
  new Date(s).toISOString().slice(0, 10) === s; // rejects rolled-over dates like 2026-02-31
export const isHm = (s: string | null | undefined): s is string =>
  !!s && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
