/**
 * FreeRoom Global BR-10: the whole reservation flow in a Stockholm campus and a Kolkata (+5:30)
 * campus, side by side with UMass in one table. Campus "today", class conflicts (BR-1), the
 * natural-language parser and calendar files all follow the tenant's own time zone.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { buildIcs } from '../src/ics';
import { parseQuery } from '../src/nlsearch/parser';
import { putTenant } from '../src/data/tenants';
import { seedDemoUsers } from '../src/data/users';
import { syncSchedule } from '../src/sync/syncSchedule';
import { campusDay } from '../src/tenantTime';
import { TENANT_REGISTRY } from '../src/tenants/registry';
import { withTenant } from '../src/tenantContext';
import { setupTestApp, silent } from './helpers';

// 2026-11-16 22:00Z = Mon 17:00 in New York, Mon 23:00 in Stockholm, Tue 03:30 in Kolkata.
const NOW = new Date('2026-11-16T22:00:00Z');
const BASE = 'freeroom.app';
const ZONES = { kth: 'Europe/Stockholm', iitb: 'Asia/Kolkata' } as const;
type Tid = keyof typeof ZONES;
const as = (t: Tid) => ({ 'x-forwarded-host': `${t}.${BASE}`, 'x-dev-tenant': t });

let t: Awaited<ReturnType<typeof setupTestApp>>;

// Several full campus syncs: slower than the default hook limit when files run in parallel.
beforeAll(async () => {
  t = await setupTestApp({ now: NOW, deps: { baseDomain: BASE } });
  const umass = TENANT_REGISTRY[0]!;
  for (const [id, timeZone] of Object.entries(ZONES) as [Tid, string][]) {
    await putTenant(t.db, {
      ...umass,
      id,
      name: `Test ${id}`,
      shortName: id,
      timeZone,
      emailDomains: [`${id}.example`],
    });
    await withTenant(
      id,
      async () => {
        await seedDemoUsers(t.db, t.contacts);
        await syncSchedule({ db: t.db, source: t.source, now: NOW, log: silent });
      },
      timeZone,
    );
  }
}, 300_000);

const book = (tid: Tid, start: string, end: string, key: string, roomId = 'LGRT-0101') =>
  t.req(
    'student1',
    'POST',
    '/reservations',
    { roomId, start, end, partySize: 1 },
    { ...as(tid), 'idempotency-key': `tz-key-${key}` },
  );

describe('campus "today" follows the tenant zone', () => {
  it('one instant, three campus days', () => {
    expect(withTenant('umass', () => campusDay(NOW), 'America/New_York')).toBe('2026-11-16');
    expect(withTenant('kth', () => campusDay(NOW), ZONES.kth)).toBe('2026-11-16');
    expect(withTenant('iitb', () => campusDay(NOW), ZONES.iitb)).toBe('2026-11-17');
  });

  it('GET /tenant reports each campus zone', async () => {
    for (const tid of ['kth', 'iitb'] as const) {
      const r = await t.req('student1', 'GET', '/tenant', undefined, as(tid));
      expect(r.body.timeZone).toBe(ZONES[tid]);
    }
  });
});

describe('reservations in Stockholm and Kolkata', () => {
  it('Kolkata: 09:00–10:00 local (03:30Z, a +5:30 offset) books and is slot-aligned', async () => {
    const r = await book('iitb', '2026-11-17T03:30:00Z', '2026-11-17T04:30:00Z', 'k1');
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const mine = await t.req('student1', 'GET', '/me/reservations', undefined, as('iitb'));
    expect(JSON.stringify(mine.body)).toContain(r.body.id);
  });

  it('Kolkata: the same slot cannot be double-booked (BR-8 per tenant)', async () => {
    const r = await book('iitb', '2026-11-17T03:30:00Z', '2026-11-17T04:30:00Z', 'k2');
    expect(r.body.error.code).toBe('SLOT_TAKEN');
  });

  it('Stockholm: the same room and time is free (a different campus)', async () => {
    const r = await book('kth', '2026-11-17T08:00:00Z', '2026-11-17T09:00:00Z', 's1');
    expect(r.status, JSON.stringify(r.body)).toBe(201);
  });

  it('Stockholm: a class blocks reservations in that campus only (BR-1)', async () => {
    const inj = await t.req(
      'admin1',
      'POST',
      '/demo/inject-class',
      {
        roomId: 'ILC-0101',
        start: '2026-11-17T12:00:00Z',
        end: '2026-11-17T13:00:00Z',
        name: 'SV 101',
      },
      as('kth'),
    );
    expect(inj.status, JSON.stringify(inj.body)).toBe(201);
    const blocked = await book(
      'kth',
      '2026-11-17T12:00:00Z',
      '2026-11-17T13:00:00Z',
      's2',
      'ILC-0101',
    );
    expect(blocked.body.error.code).toBe('CLASS_CONFLICT');
    const elsewhere = await book(
      'iitb',
      '2026-11-17T12:00:00Z',
      '2026-11-17T13:00:00Z',
      'k3',
      'ILC-0101',
    );
    expect(elsewhere.status, JSON.stringify(elsewhere.body)).toBe(201);
  });
});

describe('natural-language dates use the campus zone', () => {
  const buildings = [
    { buildingId: 'LGRT', name: 'Lederle Graduate Research Tower', lat: 0, lng: 0 },
  ];
  it('"tomorrow at 3pm" in Kolkata is 09:30Z on the Kolkata tomorrow', () => {
    const f = withTenant(
      'iitb',
      () => parseQuery('room tomorrow at 3pm', { now: NOW, buildings }),
      ZONES.iitb,
    );
    expect(new Date(f.freeFrom!).toISOString()).toBe('2026-11-18T09:30:00.000Z');
  });
  it('"tomorrow at 3pm" in Stockholm is 14:00Z', () => {
    const f = withTenant(
      'kth',
      () => parseQuery('room tomorrow at 3pm', { now: NOW, buildings }),
      ZONES.kth,
    );
    expect(new Date(f.freeFrom!).toISOString()).toBe('2026-11-17T14:00:00.000Z');
  });
});

describe('calendar files', () => {
  const ev = {
    uid: 'u1@freeroom',
    sequence: 0,
    stamp: NOW,
    start: new Date('2026-11-17T08:00:00Z'),
    end: new Date('2026-11-17T09:00:00Z'),
    summary: 'Study',
    location: 'LGRT 0101',
    description: 'x',
    url: 'https://kth.freeroom.app',
  };
  it('non-New-York campuses get UTC times and no New York zone', () => {
    const ics = withTenant('kth', () => buildIcs(ev), ZONES.kth);
    expect(ics).toContain('DTSTART:20261117T080000Z');
    expect(ics).not.toContain('America/New_York');
  });
  it('UMass keeps its v1 VTIMEZONE output', () => {
    const ics = withTenant('umass', () => buildIcs(ev), 'America/New_York');
    expect(ics).toContain('DTSTART;TZID=America/New_York:20261117T030000');
  });
});
