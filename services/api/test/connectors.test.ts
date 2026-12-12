/**
 * Connector conformance suite (PRD-GLOBAL §4.1): one campus scenario, encoded in each system's
 * wire format, must come out as the same classes. Every new connector adds a driver here.
 */
import { isPublicAddress, publicFetch, publicLookup } from '../src/connectors/publicFetch';
import { describe, expect, it } from 'vitest';
import { BUILT_CONNECTORS, ConnectorNotConfigured, buildConnector } from '../src/connectors';
import { ICalConfigSchema, ICalSource, parseFeed, type ICalConfig } from '../src/connectors/ical';
import { RealTwentyFiveLiveSource } from '../src/twentyfive/real';
import type { ScheduleSource } from '../src/twentyfive/source';

const TZ = 'America/New_York';
const FROM = new Date('2026-10-26T04:00:00Z'); // Mon 26 Oct 00:00 EDT
const TO = new Date('2026-11-09T05:00:00Z'); // Mon 9 Nov 00:00 EST (DST ended 1 Nov)

interface Ev {
  id: number;
  room: 'LGRT-0101' | 'LGRT-0102';
  /** Local wall-clock times with the UTC offset in force that day. */
  start: string;
  end: string;
  name: string;
  cancelled?: boolean;
}
const SCENARIO: Ev[] = [
  // The same Monday 10:00 class on both sides of the DST change.
  {
    id: 1,
    room: 'LGRT-0101',
    start: '2026-10-26T10:00:00-04:00',
    end: '2026-10-26T11:00:00-04:00',
    name: 'Algorithms',
  },
  {
    id: 2,
    room: 'LGRT-0101',
    start: '2026-11-02T10:00:00-05:00',
    end: '2026-11-02T11:00:00-05:00',
    name: 'Algorithms',
  },
  // Back to back with #1 (half-open intervals).
  {
    id: 3,
    room: 'LGRT-0101',
    start: '2026-10-26T11:00:00-04:00',
    end: '2026-10-26T12:00:00-04:00',
    name: 'Calculus',
  },
  {
    id: 4,
    room: 'LGRT-0102',
    start: '2026-10-27T09:00:00-04:00',
    end: '2026-10-27T09:50:00-04:00',
    name: 'Physics',
  },
  {
    id: 5,
    room: 'LGRT-0101',
    start: '2026-10-28T10:00:00-04:00',
    end: '2026-10-28T11:00:00-04:00',
    name: 'Cancelled seminar',
    cancelled: true,
  },
  {
    id: 6,
    room: 'LGRT-0101',
    start: '2026-12-01T10:00:00-05:00',
    end: '2026-12-01T11:00:00-05:00',
    name: 'Outside the window',
  },
];

type Reply = { status: number; body: string; headers?: Record<string, string> };
type Responder = (url: URL) => Reply;
const fetchFrom =
  (responder: Responder, calls: string[] = []): typeof fetch =>
  async (input) => {
    const url = new URL(String(input));
    calls.push(url.pathname);
    const r = responder(url);
    return new Response(r.body, { status: r.status, headers: r.headers });
  };

interface Driver {
  name: string;
  make(f: typeof fetch): ScheduleSource;
  /** The scenario in this system's wire format. */
  good: Responder;
  malformed: Responder;
}

// ---- 25Live (JSON; a cancelled event is simply absent)
const SPACE_IDS = { 'LGRT-0101': 1, 'LGRT-0102': 2 } as const;
const twentyFive: Driver = {
  name: '25live',
  make: (f) =>
    new RealTwentyFiveLiveSource(
      { baseUrl: 'https://25live.example.edu/r25ws', username: 'u', password: 'p' },
      { fetch: f, rps: 1000 },
    ),
  good: (url) => {
    if (url.pathname.endsWith('/spaces.json')) {
      return {
        status: 200,
        body: JSON.stringify({
          spaces: {
            space: [
              { space_id: 1, space_name: 'LGRT 0101', max_capacity: 40 },
              { space_id: 2, space_name: 'LGRT 0102', max_capacity: 20 },
            ],
          },
        }),
      };
    }
    const space = Number(url.searchParams.get('space_id'));
    return {
      status: 200,
      body: JSON.stringify({
        reservations: {
          reservation: SCENARIO.filter((e) => !e.cancelled && SPACE_IDS[e.room] === space).map(
            (e) => ({
              reservation_id: e.id,
              reservation_start_dt: e.start,
              reservation_end_dt: e.end,
              space_id: space,
              event: { event_id: e.id, event_name: e.name },
            }),
          ),
        },
      }),
    };
  },
  malformed: (url) =>
    url.pathname.endsWith('/spaces.json')
      ? twentyFive.good(url)
      : { status: 200, body: '{"oops":1}' },
};

// ---- iCal (one feed per room; #1 and #2 are one weekly RRULE in local time)
const ICAL_CFG: ICalConfig = ICalConfigSchema.parse({
  classesComplete: true,
  buildings: [{ buildingId: 'LGRT', name: 'Lederle', lat: 42.394, lng: -72.5265 }],
  rooms: [
    {
      roomId: 'LGRT-0101',
      buildingId: 'LGRT',
      name: 'LGRT 0101',
      capacity: 40,
      feedUrl: 'https://tt.example.edu/LGRT-0101.ics',
    },
    {
      roomId: 'LGRT-0102',
      buildingId: 'LGRT',
      name: 'LGRT 0102',
      capacity: 20,
      feedUrl: 'https://tt.example.edu/LGRT-0102.ics',
    },
  ],
});
const local = (iso: string) => iso.slice(0, 19).replace(/[-:]/g, '');
const vevent = (e: Ev, extra = '') =>
  [
    'BEGIN:VEVENT',
    `UID:ev-${e.id}@example.edu`,
    `DTSTART;TZID=${TZ}:${local(e.start)}`,
    `DTEND;TZID=${TZ}:${local(e.end)}`,
    `SUMMARY:${e.name}`,
    ...(e.cancelled ? ['STATUS:CANCELLED'] : []),
    ...(extra ? [extra] : []),
    'END:VEVENT',
  ].join('\r\n');
const calendar = (body: string[]) =>
  ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//test//EN', ...body, 'END:VCALENDAR'].join('\r\n');
const ical: Driver = {
  name: 'ical',
  make: (f) =>
    new ICalSource(ICAL_CFG, {
      campusTz: TZ,
      fetch: f,
      rps: 1000,
      retry: { sleep: async () => {} },
    }),
  good: (url) => {
    const room = url.pathname.slice(1, -4);
    const evs = SCENARIO.filter((e) => e.room === room && e.id !== 2);
    return {
      status: 200,
      body: calendar(evs.map((e) => vevent(e, e.id === 1 ? 'RRULE:FREQ=WEEKLY;COUNT=2' : ''))),
    };
  },
  malformed: () => ({ status: 200, body: '<html>Sign in to continue</html>' }),
};

describe.each([twentyFive, ical])('connector conformance: $name', (d) => {
  const rooms = ['LGRT-0101', 'LGRT-0102'];

  it('lists rooms with capacity, and buildings', async () => {
    const s = d.make(fetchFrom(d.good));
    const got = await s.listRooms();
    expect(got.map((r) => [r.roomId, r.capacity, r.buildingId])).toEqual([
      ['LGRT-0101', 40, 'LGRT'],
      ['LGRT-0102', 20, 'LGRT'],
    ]);
    expect((await s.listBuildings()).some((b) => b.buildingId === 'LGRT')).toBe(true);
  });

  it('returns exactly the classes in the window, per room, at the right instants', async () => {
    const got = await d.make(fetchFrom(d.good)).listEvents(rooms, FROM, TO);
    const view = got
      .map((e) => `${e.roomId} ${e.start.toISOString()} ${e.end.toISOString()} ${e.name}`)
      .sort();
    expect(view).toEqual([
      // 10:00 EDT = 14:00Z; one week later 10:00 EST = 15:00Z (DST), still 10:00 on campus.
      'LGRT-0101 2026-10-26T14:00:00.000Z 2026-10-26T15:00:00.000Z Algorithms',
      'LGRT-0101 2026-10-26T15:00:00.000Z 2026-10-26T16:00:00.000Z Calculus',
      'LGRT-0101 2026-11-02T15:00:00.000Z 2026-11-02T16:00:00.000Z Algorithms',
      'LGRT-0102 2026-10-27T13:00:00.000Z 2026-10-27T13:50:00.000Z Physics',
    ]);
    expect(new Set(got.map((e) => e.eventId)).size).toBe(got.length);
  });

  it('only asks for the rooms it was given', async () => {
    const got = await d.make(fetchFrom(d.good)).listEvents(['LGRT-0102'], FROM, TO);
    expect(got.map((e) => e.name)).toEqual(['Physics']);
  });

  it('retries a 429 and still returns the data', async () => {
    let first = true;
    const s = d.make(
      fetchFrom((url) => {
        if (first) {
          first = false;
          return { status: 429, body: '', headers: { 'retry-after': '0' } };
        }
        return d.good(url);
      }),
    );
    expect((await s.listEvents(rooms, FROM, TO)).length).toBe(4);
  });

  it('a malformed payload is an error, never "no classes"', async () => {
    await expect(d.make(fetchFrom(d.malformed)).listEvents(rooms, FROM, TO)).rejects.toThrow();
  });

  it('healthCheck reports instead of throwing', async () => {
    expect((await d.make(fetchFrom(d.good)).healthCheck()).ok).toBe(true);
    const down = await d.make(fetchFrom(() => ({ status: 403, body: '' }))).healthCheck();
    expect(down.ok).toBe(false);
    expect(down.detail).toBeTruthy();
  });

  it('declares its capabilities', () => {
    expect(d.make(fetchFrom(d.good)).capabilities.classes).toBe('complete');
  });
});

describe('iCal specifics', () => {
  const win = (text: string) => parseFeed(text, 'R', FROM, TO, 'Europe/Stockholm');
  it('floating times are campus time; Z times are UTC', () => {
    const got = win(
      calendar([
        'BEGIN:VEVENT\r\nUID:a\r\nDTSTART:20261103T100000\r\nDTEND:20261103T110000\r\nSUMMARY:Floating\r\nEND:VEVENT',
        'BEGIN:VEVENT\r\nUID:b\r\nDTSTART:20261103T100000Z\r\nDTEND:20261103T110000Z\r\nSUMMARY:Utc\r\nEND:VEVENT',
      ]),
    );
    expect(got.map((e) => [e.name, e.start.toISOString()]).sort()).toEqual([
      ['Floating', '2026-11-03T09:00:00.000Z'], // Stockholm is UTC+1 in November
      ['Utc', '2026-11-03T10:00:00.000Z'],
    ]);
  });

  it('an all-day event blocks the whole campus day', () => {
    const [e] = win(
      calendar([
        'BEGIN:VEVENT\r\nUID:c\r\nDTSTART;VALUE=DATE:20261103\r\nDTEND;VALUE=DATE:20261104\r\nSUMMARY:Exam day\r\nEND:VEVENT',
      ]),
    );
    expect([e!.start.toISOString(), e!.end.toISOString()]).toEqual([
      '2026-11-02T23:00:00.000Z',
      '2026-11-03T23:00:00.000Z',
    ]);
  });

  it('EXDATE removes an occurrence; a RECURRENCE-ID override moves one', () => {
    const got = win(
      calendar([
        [
          'BEGIN:VEVENT',
          'UID:r',
          'DTSTART:20261027T100000Z',
          'DTEND:20261027T110000Z',
          'RRULE:FREQ=DAILY;COUNT=4',
          'EXDATE:20261028T100000Z',
          'SUMMARY:Daily',
          'END:VEVENT',
        ].join('\r\n'),
        [
          'BEGIN:VEVENT',
          'UID:r',
          'RECURRENCE-ID:20261029T100000Z',
          'DTSTART:20261029T150000Z',
          'DTEND:20261029T160000Z',
          'SUMMARY:Daily (moved)',
          'END:VEVENT',
        ].join('\r\n'),
      ]),
    );
    expect(got.map((e) => e.start.toISOString()).sort()).toEqual([
      '2026-10-27T10:00:00.000Z',
      '2026-10-29T15:00:00.000Z',
      '2026-10-30T10:00:00.000Z',
    ]);
  });

  it('refuses feed URLs that are not https on a public host name', () => {
    const withUrl = (feedUrl: string) =>
      ICalConfigSchema.safeParse({ ...ICAL_CFG, rooms: [{ ...ICAL_CFG.rooms[0], feedUrl }] })
        .success;
    expect(withUrl('https://timetable.example.edu/r1.ics')).toBe(true);
    for (const bad of [
      'http://timetable.example.edu/r1.ics',
      'https://169.254.169.254/latest/meta-data',
      'https://localhost/r1.ics',
      'https://[::1]/r1.ics',
      'https://db.internal/r1.ics',
      'file:///etc/passwd',
    ]) {
      expect(withUrl(bad), bad).toBe(false);
    }
  });

  it('healthCheck never echoes the feed URL (it may carry a token)', async () => {
    const s = new ICalSource(ICAL_CFG, {
      campusTz: TZ,
      retry: { maxRetries: 0 },
      fetch: async () => {
        throw new Error('getaddrinfo ENOTFOUND');
      },
    });
    expect((await s.healthCheck()).detail).not.toContain('example.edu');
  });

  it('an unattested feed cannot pass the Class Data Gate', () => {
    const s = new ICalSource({ ...ICAL_CFG, classesComplete: false }, { campusTz: TZ });
    expect(s.capabilities.classes).toBe('partial');
  });
});

describe('buildConnector', () => {
  const t = (connector: string) =>
    ({ id: 'kth', connector, timeZone: 'Europe/Stockholm' }) as Parameters<
      typeof buildConnector
    >[0];
  it('builds every connector this release ships', () => {
    expect(buildConnector(t('ical'), ICAL_CFG).name).toBe('ical');
    expect(buildConnector(t('timeedit'), ICAL_CFG).name).toBe('timeedit');
    expect(buildConnector(t('mock'), null).name).toBe('mock');
    expect(
      buildConnector(t('25live'), {
        baseUrl: 'https://x.example.edu',
        username: 'u',
        password: 'p',
      }).name,
    ).toBe('25live');
    expect(BUILT_CONNECTORS).toEqual(['25live', 'ical', 'timeedit', 'mock']);
  });
  it('fails closed without credentials, and for connectors not built yet', () => {
    expect(() => buildConnector(t('25live'), null)).toThrow(ConnectorNotConfigured);
    expect(() => buildConnector(t('ical'), { rooms: [] })).toThrow(ConnectorNotConfigured);
    expect(() => buildConnector(t('ems'), {})).toThrow(/not built yet/);
  });
  it('never puts credentials in the error', () => {
    try {
      buildConnector(t('25live'), { baseUrl: 'https://x.example.edu', password: 'hunter2' });
    } catch (e) {
      expect(String(e)).not.toContain('hunter2');
    }
  });
});

describe('publicFetch (SSRF guard for admin-typed feed URLs)', () => {
  it('accepts only public addresses', () => {
    for (const a of ['93.184.216.34', '2606:2800:220:1:248:1893:25c8:1946']) {
      expect(isPublicAddress(a)).toBe(true);
    }
    for (const a of [
      '127.0.0.1',
      '10.1.2.3',
      '172.16.0.1',
      '192.168.1.1',
      '169.254.169.254',
      '100.64.0.1',
      '0.0.0.0',
      '::1',
      '::',
      'fd00::1',
      'fe80::1',
      '::ffff:127.0.0.1',
      '::ffff:10.0.0.1',
      'not-an-ip',
    ]) {
      expect(isPublicAddress(a), a).toBe(false);
    }
  });

  it('refuses a name that resolves to loopback, an IP literal, and plain http', async () => {
    const lookup = (host: string) =>
      new Promise<string>((resolve) =>
        publicLookup(host, {}, (err, address) => resolve(err ? err.message : String(address))),
      );
    expect(await lookup('localhost')).toBe('host resolves to a non-public address');
    await expect(publicFetch('https://127.0.0.1/x.ics')).rejects.toThrow('non-public');
    await expect(publicFetch('https://[::1]/x.ics')).rejects.toThrow('non-public');
    await expect(publicFetch('http://example.com/x.ics')).rejects.toThrow('https only');
  });
});
