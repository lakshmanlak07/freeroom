/**
 * Generic iCalendar connector: one feed per room (CELCAT, Mazévo, TimeEdit iCal exports, public
 * timetables). ALL iCal field handling lives in this file. Times with a `Z` are UTC; times with a
 * TZID use that IANA zone; floating times and all-day dates are read in the campus time zone.
 * All-day events block the whole day (fail closed for BR-1).
 */
// The zone is always passed explicitly here (a TZID or the campus zone), so the raw helper is right.
// eslint-disable-next-line no-restricted-imports
import { campusLocalToUtc, overlaps, type ClassEvent } from '@freeroom/domain';
import { EquipmentSchema } from '@freeroom/shared';
import ICAL from 'ical.js';
import { z } from 'zod';
import {
  HttpError,
  TokenBucket,
  parseRetryAfter,
  withRetry,
  type RetryOpts,
} from '../twentyfive/rateLimit';
import type { ScheduleSource, SourceBuilding, SourceRoom } from '../twentyfive/source';
import { publicFetch } from './publicFetch';

/**
 * Feed URLs are typed in by a Campus Admin and fetched by our servers, so they are restricted to
 * public https hosts (no IP literals, no local names) and redirects are refused. This check is on
 * the name only; publicFetch re-checks the resolved address on every connection.
 */
const FeedUrlSchema = z.url().refine((u) => {
  const { protocol, hostname: raw } = new URL(u);
  const hostname = raw.replace(/\.$/, ''); // "localhost." is still localhost
  return (
    protocol === 'https:' &&
    hostname.includes('.') &&
    !/^[\d.]+$/.test(hostname) &&
    !hostname.startsWith('[') &&
    !/(^|\.)(localhost|local|internal|lan)$/.test(hostname)
  );
}, 'feed URL must be https on a public host name');

const Id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/);

/** Stored as the tenant's connector secret (BR-14): feed URLs can carry access tokens. */
export const ICalConfigSchema = z.object({
  /** The Campus Admin attests that the feeds carry every class in every listed room (BR-12). */
  classesComplete: z.boolean(),
  buildings: z
    .array(
      z.object({
        buildingId: Id,
        name: z.string().min(1).max(120),
        lat: z.number().min(-90).max(90),
        lng: z.number().min(-180).max(180),
      }),
    )
    .min(1)
    .max(500),
  rooms: z
    .array(
      z.object({
        roomId: Id,
        buildingId: Id,
        name: z.string().min(1).max(120),
        capacity: z.number().int().min(1).max(5000),
        equipment: z.array(EquipmentSchema).default([]),
        feedUrl: FeedUrlSchema,
      }),
    )
    .min(1)
    .max(5000),
});
export type ICalConfig = z.infer<typeof ICalConfigSchema>;

const isIana = (tz: string) => {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

/** An ICAL.Time as a UTC instant. `tzid` is the TZID parameter of the property it came from. */
function toUtc(t: ICAL.Time, tzid: string | undefined, campusTz: string): Date {
  if (t.zone === ICAL.Timezone.utcTimezone) return t.toJSDate();
  const local = `${t.year}-${String(t.month).padStart(2, '0')}-${String(t.day).padStart(2, '0')}T${String(t.hour).padStart(2, '0')}:${String(t.minute).padStart(2, '0')}:${String(t.second).padStart(2, '0')}`;
  return campusLocalToUtc(local, tzid && isIana(tzid) ? tzid : campusTz);
}

/**
 * Every occurrence in the feed that overlaps [from, to). Throws on a feed that is not iCalendar:
 * a broken feed must never read as "no classes" (the sync would delete the cached ones).
 */
export function parseFeed(
  text: string,
  roomId: string,
  from: Date,
  to: Date,
  campusTz: string,
): ClassEvent[] {
  const root = new ICAL.Component(ICAL.parse(text));
  if (root.name !== 'vcalendar') throw new Error('iCal: not a VCALENDAR');
  const out: ClassEvent[] = [];
  const cancelled = (c: ICAL.Component) =>
    String(c.getFirstPropertyValue('status') ?? '').toUpperCase() === 'CANCELLED';
  const vevents = root.getAllSubcomponents('vevent');
  // RECURRENCE-ID overrides (one moved or cancelled occurrence) belong to their master event.
  const overrides = vevents.filter((v) => v.hasProperty('recurrence-id'));
  for (const ve of vevents) {
    if (ve.hasProperty('recurrence-id') || cancelled(ve)) continue;
    const ev = new ICAL.Event(ve);
    if (!ev.startDate || !ev.uid) continue;
    for (const o of overrides) {
      if (o.getFirstPropertyValue('uid') === ev.uid) ev.relateException(o);
    }
    const tzid = ve.getFirstProperty('dtstart')?.getParameter('tzid') as string | undefined;
    const push = (start: ICAL.Time, end: ICAL.Time, summary: string) => {
      const iv = { start: toUtc(start, tzid, campusTz), end: toUtc(end, tzid, campusTz) };
      if (!(iv.end > iv.start) || !overlaps(iv, { start: from, end: to })) return;
      out.push({
        eventId: `ICAL-${ev.uid}-${iv.start.toISOString()}`,
        roomId,
        name: summary.trim().slice(0, 200) || 'Scheduled event',
        ...iv,
      });
    };
    if (!ev.isRecurring()) {
      push(ev.startDate, ev.endDate, ev.summary ?? '');
      continue;
    }
    const it = ev.iterator();
    // ponytail: 5,000 occurrences per event is years of a daily class; a feed past that is broken.
    for (let n = 0, next = it.next(); next && n < 5000; n++, next = it.next()) {
      const occ = ev.getOccurrenceDetails(next);
      if (toUtc(occ.startDate, tzid, campusTz) >= to) break;
      if (!cancelled(occ.item.component)) push(occ.startDate, occ.endDate, occ.item.summary ?? '');
    }
  }
  return out;
}

export class ICalSource implements ScheduleSource {
  readonly capabilities;
  private readonly bucket: TokenBucket;

  constructor(
    private readonly cfg: ICalConfig,
    private readonly opts: {
      name?: string;
      campusTz: string;
      rps?: number;
      timeoutMs?: number;
      fetch?: typeof fetch;
      retry?: RetryOpts;
    },
  ) {
    this.bucket = new TokenBucket(opts.rps ?? 5);
    this.capabilities = {
      classes: cfg.classesComplete ? 'complete' : 'partial',
      roomMetadata: true,
      incremental: false,
      minPollMinutes: 10,
    } as const;
  }

  get name() {
    return this.opts.name ?? 'ical';
  }

  private async feed(url: string): Promise<string> {
    const doFetch = this.opts.fetch ?? publicFetch;
    return withRetry(async () => {
      await this.bucket.take();
      const res = await doFetch(url, {
        headers: { accept: 'text/calendar' },
        redirect: 'error',
        signal: AbortSignal.timeout(this.opts.timeoutMs ?? 8000),
      });
      if (!res.ok) {
        throw new HttpError(
          res.status,
          parseRetryAfter(res.headers.get('retry-after'), Date.now()),
        );
      }
      return res.text();
    }, this.opts.retry);
  }

  async listBuildings(): Promise<SourceBuilding[]> {
    return this.cfg.buildings.map((b) => ({ ...b }));
  }

  async listRooms(): Promise<SourceRoom[]> {
    const known = new Set(this.cfg.buildings.map((b) => b.buildingId));
    return this.cfg.rooms
      .filter((r) => known.has(r.buildingId))
      .map((r) => ({
        roomId: r.roomId,
        buildingId: r.buildingId,
        name: r.name,
        capacity: r.capacity,
        equipment: r.equipment,
        sourceId: r.roomId,
      }));
  }

  async listEvents(roomIds: readonly string[], from: Date, to: Date): Promise<ClassEvent[]> {
    const out: ClassEvent[] = [];
    for (const room of this.cfg.rooms.filter((r) => roomIds.includes(r.roomId))) {
      out.push(
        ...parseFeed(await this.feed(room.feedUrl), room.roomId, from, to, this.opts.campusTz),
      );
    }
    return out;
  }

  async healthCheck() {
    try {
      const now = new Date();
      parseFeed(await this.feed(this.cfg.rooms[0]!.feedUrl), 'x', now, now, this.opts.campusTz);
      return { ok: true };
    } catch (e) {
      // Never echo the URL: it may carry a token.
      return { ok: false, detail: `first room feed failed: ${(e as Error).message}` };
    }
  }
}
