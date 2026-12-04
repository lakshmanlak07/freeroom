/**
 * FreeRoom Global BR-11 isolation suite (PRD-GLOBAL §9). Two tenants share one table:
 * `umass` (the registry tenant, synced catalog) and `test2` (a runtime tenant, no catalog).
 * Each test is an attack across the tenant boundary; passing = the attack failed.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { putTenant } from '../src/data/tenants';
import { TENANT_REGISTRY } from '../src/tenants/registry';
import { setupTestApp } from './helpers';

const NOW = new Date('2026-11-16T12:00:00Z');
const BASE = 'freeroom.app';
const UMASS = { 'x-forwarded-host': `umass.${BASE}` };
const TEST2 = { 'x-forwarded-host': `test2.${BASE}` };
const AS_TEST2 = { ...TEST2, 'x-dev-tenant': 'test2' };
let t: Awaited<ReturnType<typeof setupTestApp>>;
let umassRes: string;

beforeAll(async () => {
  t = await setupTestApp({ now: NOW, deps: { baseDomain: BASE } });
  const umass = TENANT_REGISTRY.find((x) => x.id === 'umass')!;
  await putTenant(t.db, {
    ...umass,
    id: 'test2',
    name: 'Test University Two',
    shortName: 'Test2',
    emailDomains: ['test2.edu'],
    universityIdPattern: '^[0-9]{8}$',
    timeZone: 'Europe/Stockholm',
  });
  await putTenant(t.db, {
    ...umass,
    id: 'paused',
    name: 'Paused College',
    shortName: 'Paused',
    status: 'SUSPENDED',
    emailDomains: ['paused.edu'],
  });
  const r = await t.req(
    'student1',
    'POST',
    '/reservations',
    {
      roomId: 'LGRT-0101',
      start: '2026-11-17T15:00:00Z',
      end: '2026-11-17T16:00:00Z',
      partySize: 1,
    },
    { 'idempotency-key': 'iso-key-0001', ...UMASS },
  );
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  umassRes = r.body.id;
});

describe('BR-11: a token for one campus never works on another', () => {
  const routes: [string, string, unknown?][] = [
    ['GET', '/me'],
    ['GET', '/me/reservations'],
    ['GET', '/me/notifications'],
    ['GET', '/rooms'],
    ['GET', '/buildings'],
    ['GET', `/reservations/${'x'.repeat(8)}`],
    [
      'POST',
      '/reservations',
      { roomId: 'LGRT-0101', start: '2026-11-17T17:00:00Z', end: '2026-11-17T18:00:00Z' },
    ],
    ['POST', '/register', { universityId: '12345678', displayAlias: 'X', contact: {} }],
  ];

  it.each(routes)('umass token on test2 host: %s %s → 403 TENANT_MISMATCH', async (m, p, b) => {
    const r = await t.req('student1', m, p, b, { ...TEST2, 'idempotency-key': 'iso-key-0003' });
    expect(r.status).toBe(403);
    expect(r.body.error.code).toBe('TENANT_MISMATCH');
  });

  it.each(routes)('test2 token on umass host: %s %s → 403 TENANT_MISMATCH', async (m, p, b) => {
    const r = await t.req('student1', m, p, b, {
      ...UMASS,
      'x-dev-tenant': 'test2',
      'idempotency-key': 'iso-key-0003',
    });
    expect(r.status).toBe(403);
    expect(r.body.error.code).toBe('TENANT_MISMATCH');
  });

  it('a Cognito-style token is checked the same way', async () => {
    const r = await t.req('student1', 'GET', '/me/reservations', undefined, TEST2, {
      bearer: true,
    });
    expect(r.body.error.code).toBe('TENANT_MISMATCH');
  });
});

describe('BR-11: no data crosses the boundary', () => {
  it('the same user id is a stranger on the other campus', async () => {
    const r = await t.req('student1', 'GET', '/me/reservations', undefined, AS_TEST2);
    expect(r.status).toBe(403); // "Complete registration first": the umass profile is invisible
  });

  it('the same University ID can register on both campuses', async () => {
    const r = await t.req(
      'student1',
      'POST',
      '/register',
      {
        universityId: '33012345',
        displayAlias: 'Owl Two',
        contact: { email: 'o@test2.edu' },
        shareChannel: 'email',
      },
      AS_TEST2,
    );
    expect(r.status).toBe(201);
  });

  it("test2 sees none of umass's reservations, rooms or buildings", async () => {
    const mine = await t.req('student1', 'GET', '/me/reservations', undefined, AS_TEST2);
    expect(mine.status).toBe(200);
    expect(JSON.stringify(mine.body)).not.toContain(umassRes);
    const res = await t.req('student1', 'GET', `/reservations/${umassRes}`, undefined, AS_TEST2);
    expect(res.status).toBe(404);
    const rooms = await t.req('student1', 'GET', '/rooms', undefined, AS_TEST2);
    expect(JSON.stringify(rooms.body)).not.toContain('LGRT-0101');
    const b = await t.req('student1', 'GET', '/buildings', undefined, AS_TEST2);
    expect(JSON.stringify(b.body)).not.toContain('LGRT');
  });

  it('a test2 user cannot book a umass room by id', async () => {
    const r = await t.req(
      'student1',
      'POST',
      '/reservations',
      {
        roomId: 'LGRT-0101',
        start: '2026-11-17T18:00:00Z',
        end: '2026-11-17T19:00:00Z',
        partySize: 1,
      },
      { ...AS_TEST2, 'idempotency-key': 'iso-key-0002' },
    );
    expect(r.status).toBe(404);
  });

  it('umass still sees its own reservation', async () => {
    const r = await t.req('student1', 'GET', '/me/reservations', undefined, UMASS);
    expect(JSON.stringify(r.body)).toContain(umassRes);
  });

  it('the tenant id in the body or path is never trusted', async () => {
    const r = await t.req('student1', 'GET', '/me/reservations?tenant=test2', undefined, UMASS);
    expect(JSON.stringify(r.body)).toContain(umassRes);
  });
});

describe('BR-12: PREVIEW campuses are browse-only', () => {
  const PREVIEW = { 'x-forwarded-host': `preview.${BASE}`, 'x-dev-tenant': 'preview' };
  beforeAll(async () => {
    const umass = TENANT_REGISTRY.find((x) => x.id === 'umass')!;
    await putTenant(t.db, {
      ...umass,
      id: 'preview',
      name: 'Preview University',
      shortName: 'Preview',
      status: 'PREVIEW',
      emailDomains: ['preview.edu'],
    });
  });

  it('browsing works', async () => {
    expect((await t.req('student1', 'GET', '/rooms', undefined, PREVIEW)).status).toBe(200);
  });

  it('registering works', async () => {
    const r = await t.req(
      'student1',
      'POST',
      '/register',
      {
        universityId: '33012345',
        displayAlias: 'Previewer',
        contact: { email: 'p@preview.edu' },
        shareChannel: 'email',
      },
      PREVIEW,
    );
    expect(r.status).toBe(201);
  });

  it('reserving is refused with TENANT_PREVIEW_ONLY', async () => {
    const r = await t.req(
      'student1',
      'POST',
      '/reservations',
      {
        roomId: 'LGRT-0101',
        start: '2026-11-17T20:00:00Z',
        end: '2026-11-17T21:00:00Z',
        partySize: 1,
      },
      { ...PREVIEW, 'idempotency-key': 'iso-key-0009' },
    );
    expect(r.status).toBe(403);
    expect(r.body.error.code).toBe('TENANT_PREVIEW_ONLY');
  });
});

describe('the native app names its campus in a header', () => {
  const APP = { 'x-freeroom-tenant': 'test2' };
  it('the header selects the campus (no campus host)', async () => {
    const r = await t.app.request('/tenant', { headers: APP });
    expect(((await r.json()) as { id: string }).id).toBe('test2');
  });
  it('the token must still match it', async () => {
    const r = await t.req('student1', 'GET', '/me/reservations', undefined, APP);
    expect(r.body.error.code).toBe('TENANT_MISMATCH');
  });
  it('with a matching token it works', async () => {
    const r = await t.req('student1', 'GET', '/me/reservations', undefined, {
      ...APP,
      'x-dev-tenant': 'test2',
    });
    expect(r.status).toBe(200);
  });
  it('a campus host beats the header', async () => {
    const r = await t.app.request('/tenant', { headers: { ...APP, ...UMASS } });
    expect(((await r.json()) as { id: string }).id).toBe('umass');
  });
});

describe('tenant resolution', () => {
  it('unknown campus host → 404 TENANT_NOT_FOUND', async () => {
    const r = await t.req('student1', 'GET', '/rooms', undefined, {
      'x-forwarded-host': `nope.${BASE}`,
    });
    expect(r.status).toBe(404);
    expect(r.body.error.code).toBe('TENANT_NOT_FOUND');
  });

  it('suspended campus → 403 TENANT_SUSPENDED', async () => {
    const r = await t.req('student1', 'GET', '/rooms', undefined, {
      'x-forwarded-host': `paused.${BASE}`,
    });
    expect(r.body.error.code).toBe('TENANT_SUSPENDED');
  });
});
