import { CAMPUS_TZ, campusDay, campusLocalToUtc, formatCampus } from './time';

const WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const weekdayOf = (day: string) => WEEKDAYS[new Date(`${day}T12:00:00Z`).getUTCDay()]!;
const isoDay = (ymd: string) => `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}`;

/**
 * "Free until my next class" (FEATURE_BACKLOG 17): the start of the next class still to come
 * today in an imported timetable (.ics), or null.
 * Understands one-off events and FREQ=WEEKLY (with BYDAY) or FREQ=DAILY repeats, with UNTIL.
 * Cancelled events and events it cannot read are skipped.
 * ponytail: ignores EXDATE, COUNT and INTERVAL, and repeats keep the first class's campus
 * wall-clock time (a UTC-timed series drifts an hour across a DST change). Use a real RRULE library if students report wrong times.
 */
export function nextClassToday(ics: string, now: Date, tz: string = CAMPUS_TZ): Date | null {
  const today = campusDay(now, tz);
  const text = ics.replace(/\r?\n[ \t]/g, ''); // unfold continuation lines
  let next: Date | null = null;
  for (const ev of text.split('BEGIN:VEVENT').slice(1)) {
    // One unreadable event (non-IANA TZID, impossible date) must not hide the others.
    try {
      if (/^STATUS:CANCELLED/m.test(ev)) continue;
      const m =
        /^DTSTART(?:;TZID=([^:;\r\n]+))?(?:;[^:\r\n]*)?:(\d{8})(?:T(\d{2})(\d{2})\d{0,2}(Z?))?/m.exec(
          ev,
        );
      if (!m?.[3]) continue; // no start, or an all-day event
      const [, tzid, ymd, hh, mm, z] = m;
      const local = `${isoDay(ymd!)}T${hh}:${mm}`;
      const first = z ? new Date(`${local}:00Z`) : campusLocalToUtc(local, tzid ?? tz);
      const firstDay = campusDay(first, tz);
      const rule = /^RRULE:(.*)$/m.exec(ev)?.[1] ?? '';
      const until = /UNTIL=(\d{8})/.exec(rule)?.[1];
      const days = /BYDAY=([A-Z0-9,+-]+)/
        .exec(rule)?.[1]
        ?.split(',')
        .map((d) => d.slice(-2)) ?? [weekdayOf(firstDay)];
      const onToday =
        firstDay === today ||
        (today > firstDay &&
          (!until || today <= isoDay(until)) &&
          (/FREQ=DAILY/.test(rule) ||
            (/FREQ=WEEKLY/.test(rule) && days.includes(weekdayOf(today)))));
      if (!onToday) continue;
      const at = campusLocalToUtc(`${today}T${formatCampus(first, 'HH:mm', tz)}`, tz);
      if (at > now && (!next || at < next)) next = at;
    } catch {
      continue;
    }
  }
  return next;
}
