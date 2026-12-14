/** Per-campus sync (PRD-GLOBAL §5.4): fan-out, one campus per message, isolation, partial failure. */
import { beforeAll, describe, expect, it } from 'vitest';
import { ICalConfigSchema, ICalSource } from '../src/connectors/ical';
import { getCatalog } from '../src/data/catalog';
import type { Db } from '../src/data/db';
import { getRoomDay } from '../src/data/schedule';
import { putTenant } from '../src/data/tenants';
import { handleSync, type SyncHandlerDeps } from '../src/syncLambda';
import { lastSuccessfulSyncAt } from '../src/sync/syncSchedule';
import { withTenant } from '../src/tenantContext';
import { MockSource } from '../src/twentyfive/mock';
import { setupTestApp, silent } from './helpers';

const NOW = new Date('2026-11-16T15:00:00Z'); // 10:00 in Amherst, 16:00 in Stockholm
const feed = [
  'BEGIN:VCALENDAR',
  'VERSION:2.0',
  'BEGIN:VEVENT',
  'UID:1',
  'DTSTART;TZID=Europe/Stockholm:20261117T101500',
  'DTEND;TZID=Europe/Stockholm:20261117T120000',
  'SUMMARY:Reglerteknik',
  'END:VEVENT',
  'END:VCALENDAR',
].join('\r\n');
const kthSource = () =>
  new ICalSource(
    ICalConfigSchema.parse({
      classesComplete: true,
      buildings: [{ buildingId: 'E', name: 'E-huset', lat: 59.347, lng: 18.073 }],
      rooms: [
        {
          roomId: 'E1',
          buildingId: 'E',
          name: 'E1',
          capacity: 300,
          feedUrl: 'https://tt.example.se/E1.ics',
        },
      ],
    }),
    { campusTz: 'Europe/Stockholm', fetch: async () => new Response(feed) },
  );

let db: Db;
let deps: SyncHandlerDeps;
beforeAll(async () => {
  db = (await setupTestApp({ now: NOW, sync: false })).db;
  await putTenant(db, {
    id: 'kth',
    name: 'KTH Royal Institute of Technology',
    shortName: 'KTH',
    status: 'PREVIEW',
    region: 'eu',
    timeZone: 'Europe/Stockholm',
    locale: 'sv-SE',
    emailDomains: ['kth.se'],
    connector: 'timeedit',
    universityIdPattern: null,
    center: { lat: 59.347, lng: 18.073 },
  });
  await putTenant(db, {
    id: 'closed',
    name: 'Closed College',
    shortName: 'Closed',
    status: 'SUSPENDED',
    region: 'us',
    timeZone: 'America/New_York',
    locale: 'en-US',
    emailDomains: ['closed.edu'],
    connector: 'mock',
    universityIdPattern: null,
    center: { lat: 0, lng: 0 },
  });
  deps = {
    db,
    log: silent,
    now: () => NOW,
    sourceFor: async (t) => {
      if (t.id === 'kth') return kthSource();
      if (t.id === 'umass') return new MockSource({ generateClasses: false });
      throw new Error(`no connector for ${t.id}`);
    },
  };
});

describe('sync fan-out', () => {
  it('the tick queues every active campus that is due, once per 10-minute bucket', async () => {
    const sent: [string[], string][] = [];
    const r = await handleSync({
      ...deps,
      enqueue: async (ids, tick) => void sent.push([ids, tick]),
    });
    expect(r).toEqual({ enqueued: expect.arrayContaining(['umass', 'kth']) });
    expect(sent[0]![0]).not.toContain('closed');
    expect(sent[0]![1]).toBe('2026-11-16T15:0');
  });

  it('overnight on a campus, only the first tick of the hour queues it', async () => {
    const at = (iso: string) =>
      handleSync({ ...deps, now: () => new Date(iso), enqueue: async () => {} });
    // 02:20 in Stockholm, 20:20 in Amherst.
    expect(await at('2026-11-17T01:20:00Z')).toEqual({ enqueued: ['umass'] });
    expect(((await at('2026-11-17T01:00:00Z')) as { enqueued: string[] }).enqueued).toContain(
      'kth',
    );
  });

  it('a message syncs that campus only, in its own time zone and partition', async () => {
    const r = await handleSync(deps, { Records: [{ messageId: 'm1', body: '{"tenant":"kth"}' }] });
    expect(r).toEqual({ batchItemFailures: [] });
    await withTenant(
      'kth',
      async () => {
        expect((await getCatalog(db, NOW.getTime())).rooms.map((x) => x.roomId)).toEqual(['E1']);
        // 10:15 Stockholm on the 17th is the 17th on campus (it is still the 17th in UTC too).
        const day = await getRoomDay(db, 'E1', '2026-11-17');
        expect(day.classes.map((c) => [c.name, c.start.toISOString()])).toEqual([
          ['Reglerteknik', '2026-11-17T09:15:00.000Z'],
        ]);
        expect(await lastSuccessfulSyncAt(db)).toEqual(NOW);
      },
      'Europe/Stockholm',
    );
    // Nothing leaked into the other campus.
    await withTenant('umass', async () => {
      expect((await getCatalog(db, NOW.getTime())).rooms.some((x) => x.roomId === 'E1')).toBe(
        false,
      );
      expect(await lastSuccessfulSyncAt(db)).toBeNull();
    });
  });

  it('a failing campus is reported for retry without failing the others', async () => {
    const r = await handleSync(deps, {
      Records: [
        { messageId: 'ok', body: '{"tenant":"umass"}' },
        { messageId: 'suspended', body: '{"tenant":"closed"}' },
        { messageId: 'unknown', body: '{"tenant":"nope"}' },
        { messageId: 'garbage', body: 'not json' },
      ],
    });
    expect(r).toEqual({
      batchItemFailures: [
        { itemIdentifier: 'suspended' },
        { itemIdentifier: 'unknown' },
        { itemIdentifier: 'garbage' },
      ],
    });
  });

  it('without a queue the tick syncs inline (single-campus mode)', async () => {
    const r = await handleSync({
      ...deps,
      sourceFor: async () => new MockSource({ generateClasses: false }),
    });
    expect((r as { synced: string[] }).synced).toEqual(expect.arrayContaining(['umass', 'kth']));
  });
});
