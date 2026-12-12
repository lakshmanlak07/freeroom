/**
 * RFC 5545 calendar file for a reservation (group invites). One VEVENT, METHOD:PUBLISH, a
 * VTIMEZONE for America/New_York, DTSTART/DTEND in campus local time with TZID, a stable UID,
 * SEQUENCE = reservation version (bumps on every change), and a 15-minute VALARM.
 */
import { currentTimeZone } from './tenantContext';
import { formatCampus } from './tenantTime';

export interface IcsEvent {
  uid: string;
  sequence: number;
  start: Date;
  end: Date;
  stamp: Date;
  summary: string;
  location: string;
  description: string;
  url: string;
  cancelled?: boolean;
}

/** Control, line-separator and bidi-override characters: never valid in a calendar text value. */
const CONTROL =
  // eslint-disable-next-line no-control-regex -- matching control characters is the point
  /[\u0000-\u0009\u000b\u000c\u000e-\u001f\u007f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g;

/** TEXT escaping (RFC 5545 §3.3.11): backslash, semicolon, comma, newline. */
export const escapeText = (s: string) =>
  s
    .replace(CONTROL, '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n');

/** Fold content lines longer than 75 octets (RFC 5545 §3.1), never splitting a UTF-8 sequence. */
export function fold(line: string): string {
  const out: string[] = [];
  let cur = '';
  let bytes = 0;
  for (const ch of line) {
    const n = Buffer.byteLength(ch);
    if (bytes + n > (out.length ? 74 : 75)) {
      out.push(cur);
      cur = '';
      bytes = 0;
    }
    cur += ch;
    bytes += n;
  }
  out.push(cur);
  return out.join('\r\n ');
}

const local = (d: Date) => formatCampus(d, "yyyyMMdd'T'HHmmss");
const utc = (d: Date) =>
  d
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');

const VTIMEZONE = [
  'BEGIN:VTIMEZONE',
  'TZID:America/New_York',
  'X-LIC-LOCATION:America/New_York',
  'BEGIN:DAYLIGHT',
  'TZOFFSETFROM:-0500',
  'TZOFFSETTO:-0400',
  'TZNAME:EDT',
  'DTSTART:19700308T020000',
  'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU',
  'END:DAYLIGHT',
  'BEGIN:STANDARD',
  'TZOFFSETFROM:-0400',
  'TZOFFSETTO:-0500',
  'TZNAME:EST',
  'DTSTART:19701101T020000',
  'RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU',
  'END:STANDARD',
  'END:VTIMEZONE',
];

export const buildIcs = (e: IcsEvent) => buildCalendar([e]);

/** One calendar with any number of events (a single invite, or a subscription feed). */
export function buildCalendar(events: readonly IcsEvent[], name?: string): string {
  const nyc = currentTimeZone() === 'America/New_York';
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//FreeRoom//Campus Rooms//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    ...(name ? [`X-WR-CALNAME:${escapeText(name)}`] : []),
    ...(nyc ? VTIMEZONE : []),
    ...events.flatMap((e) => vevent(e, nyc)),
    'END:VCALENDAR',
  ];
  return `${lines.map(fold).join('\r\n')}\r\n`;
}

function vevent(e: IcsEvent, nyc: boolean): string[] {
  return [
    'BEGIN:VEVENT',
    `UID:${e.uid}`,
    `SEQUENCE:${e.sequence}`,
    `DTSTAMP:${utc(e.stamp)}`,
    // FreeRoom Global: other campuses use UTC times (RFC 5545 form 2), which every calendar
    // converts to the viewer's zone; New York keeps its v1 VTIMEZONE output byte for byte.
    nyc ? `DTSTART;TZID=America/New_York:${local(e.start)}` : `DTSTART:${utc(e.start)}`,
    nyc ? `DTEND;TZID=America/New_York:${local(e.end)}` : `DTEND:${utc(e.end)}`,
    `SUMMARY:${escapeText(e.summary)}`,
    `LOCATION:${escapeText(e.location)}`,
    `DESCRIPTION:${escapeText(e.description)}`,
    `URL:${e.url}`,
    `STATUS:${e.cancelled ? 'CANCELLED' : 'CONFIRMED'}`,
    'TRANSP:OPAQUE',
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    'TRIGGER:-PT15M',
    `DESCRIPTION:${escapeText(`${e.summary} starts in 15 minutes`)}`,
    'END:VALARM',
    'END:VEVENT',
  ];
}
