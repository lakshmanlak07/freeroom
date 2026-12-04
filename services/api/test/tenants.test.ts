/** FreeRoom Global: tenant-scoped keys, tenant directory, and the public tenant routes. */
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { keys, tenantOfPk } from '../src/data/keys';
import { getTenant, listTenants, putTenant, topCampusRequests } from '../src/data/tenants';
import { hashUniversityId } from '../src/auth';
import { sweepAllTenants } from '../src/sweeper';
import { TENANT_REGISTRY } from '../src/tenants/registry';
import { currentTenant, TenantContextMissing, withTenant } from '../src/tenantContext';
import { setupTestApp } from './helpers';

const NOW = new Date('2026-11-16T12:00:00Z');

describe('keys.ts: every partition key is tenant-scoped', () => {
  /** Every partition key keys.ts can build (table + GSIs). A new builder must be added here. */
  const allPartitionKeys = (): string[] => [
    keys.building('b').PK,
    keys.room('r').PK,
    keys.roomDayPk('r', '2026-11-16'),
    keys.classItem('r', 'd', 's', 'e').PK,
    keys.syncMeta('r', 'd').PK,
    keys.reservation('x').PK,
    keys.resPk('x'),
    keys.resEvent('x', 'a', 1, 'e').PK,
    keys.lock('r', 's').PK,
    keys.user('u').PK,
    keys.quota('u').PK,
    keys.nlRate('u', 'm').PK,
    keys.idempotency('u', 'k').PK,
    keys.idempotencyRef('u', 'k').PK,
    keys.rate('u', 'b', 'w').PK,
    keys.invite('h').PK,
    keys.inviteLink('x').PK,
    keys.attendee('x', 'u').PK,
    keys.syncRun('s', 'a').PK,
    keys.syncRunPk('s'),
    keys.injectedClass('e').PK,
    keys.injectedPk,
    keys.demoIds.PK,
    keys.demoLastReset.PK,
    keys.userPrivate('u').PK,
    keys.userPk('u'),
    keys.uid('h').PK,
    keys.claim('x', 'c').PK,
    keys.openClaim('x', 'u').PK,
    keys.claimQuota('u').PK,
    keys.reveal('x', 'u').PK,
    keys.audit('x', 'a', 'i').PK,
    keys.notification('u', 'n').PK,
    keys.gsi1.catalog,
    keys.gsi1.buildingPk('b'),
    keys.gsi1.resPk('r', 'd'),
    keys.gsi2.userPk('u'),
    keys.gsi3.incomingPk('u'),
    keys.gsi4.sweepRes,
    keys.gsi4.sweepClaim,
  ];

  it('under a tenant, every PK starts with T#{tenant}#', () => {
    const pks = withTenant('smith', allPartitionKeys);
    expect(pks.length).toBeGreaterThan(25);
    for (const pk of pks) expect(pk).toMatch(/^T#smith#/);
  });

  it('round-trips the tenant out of a key', () => {
    expect(withTenant('smith', () => tenantOfPk(keys.reservation('r1').PK))).toBe('smith');
    expect(tenantOfPk('RES#legacy')).toBeNull();
  });

  describe('without a tenant', () => {
    const saved = process.env.TENANT_FALLBACK;
    afterEach(() => {
      process.env.TENANT_FALLBACK = saved;
    });
    it('falls back only to TENANT_FALLBACK', () => {
      expect(currentTenant()).toBe('umass');
      expect(keys.user('u').PK).toBe('T#umass#USER#u');
    });
    it('fails closed when there is no fallback', () => {
      delete process.env.TENANT_FALLBACK;
      expect(() => keys.user('u')).toThrow(TenantContextMissing);
      expect(() => keys.gsi1.catalog).toThrow(TenantContextMissing);
    });
    it('rejects malformed tenant ids', () => {
      expect(() => withTenant('Bad Tenant', () => 1)).toThrow();
    });
  });

  it('the tenant directory is global (no tenant prefix)', () => {
    expect(keys.tenantConfig('umass').PK).toBe('TENANTS');
  });
});

describe('BR-5 amended: University ID hashes', () => {
  it('umass keeps the v1 hash (no re-hashing of existing users)', () => {
    expect(hashUniversityId('p', '33012345', 'umass')).toBe(hashUniversityId('p', '33012345'));
  });
  it('other campuses get unlinkable hashes', () => {
    const a = hashUniversityId('p', '33012345', 'umass');
    const b = hashUniversityId('p', '33012345', 'smith');
    const c = hashUniversityId('p', '33012345', 'test2');
    expect(new Set([a, b, c]).size).toBe(3);
  });
});

describe('tenant registry and directory', () => {
  let t: Awaited<ReturnType<typeof setupTestApp>>;
  beforeAll(async () => {
    t = await setupTestApp({ now: NOW, sync: false });
  });

  it('UMass is tenant #1 with its campus centre', () => {
    const u = TENANT_REGISTRY[0]!;
    expect(u.id).toBe('umass');
    expect(u.center.lat).toBeCloseTo(42.39, 1);
    expect(u.center.lng).toBeCloseTo(-72.53, 1);
  });

  it('runtime tenants come from the directory; registry tenants cannot be overridden', async () => {
    const umass = TENANT_REGISTRY[0]!;
    await putTenant(t.db, {
      ...umass,
      id: 'smith',
      name: 'Smith College',
      shortName: 'Smith',
      emailDomains: ['smith.edu'],
    });
    await putTenant(t.db, { ...umass, status: 'SUSPENDED' });
    expect((await getTenant(t.db, 'smith'))?.name).toBe('Smith College');
    expect((await getTenant(t.db, 'umass'))?.status).toBe(umass.status);
    expect((await listTenants(t.db)).map((x) => x.id).sort()).toEqual(['smith', 'umass']);
    expect(await getTenant(t.db, 'nope')).toBeNull();
  });

  it('the sweeper visits every tenant and isolates failures', async () => {
    const r = await sweepAllTenants(t.db, NOW);
    expect(r.failed).toBe(0);
  });

  it('GET /tenant returns public config only', async () => {
    const r = await t.req('student1', 'GET', '/tenant');
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ id: 'umass', timeZone: 'America/New_York', status: 'LIVE' });
    expect(r.body.emailDomains).toBeUndefined();
    expect(r.body.connector).toBeUndefined();
    expect(r.body.universityIdPattern).toBeUndefined();
  });

  it('GET /tenant works signed out', async () => {
    const res = await t.app.request('/tenant');
    expect(res.status).toBe(200);
  });

  it('GET /discover maps an email domain (and its subdomains) to a campus', async () => {
    for (const domain of ['umass.edu', 'cs.umass.edu', 'UMASS.EDU']) {
      const res = await t.app.request(`/discover?domain=${domain}`);
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ tenant: 'umass', status: 'LIVE' });
    }
  });

  it('GET /discover never accepts a full email address', async () => {
    const res = await t.app.request('/discover?domain=owl@umass.edu');
    expect(res.status).toBe(400);
  });

  it('GET /discover: unknown campus → 404 TENANT_NOT_FOUND', async () => {
    const res = await t.app.request('/discover?domain=example.edu');
    expect(res.status).toBe(404);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe('TENANT_NOT_FOUND');
  });

  it('GET /campuses lists campuses for the picker', async () => {
    const res = await t.app.request('/campuses');
    const body = (await res.json()) as { items: { tenant: string }[] };
    expect(body.items.map((i) => i.tenant)).toContain('umass');
  });

  it('POST /campus-requests counts demand per domain, stores no email', async () => {
    for (let i = 0; i < 3; i++) {
      const res = await t.app.request('/campus-requests', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ emailDomain: 'mtholyoke.edu', campusName: 'Mount Holyoke' }),
      });
      expect(res.status).toBe(202);
    }
    const bad = await t.app.request('/campus-requests', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ emailDomain: 'me@mtholyoke.edu', campusName: 'Mount Holyoke' }),
    });
    expect(bad.status).toBe(400);
    expect(await topCampusRequests(t.db)).toEqual([
      { emailDomain: 'mtholyoke.edu', campusName: 'Mount Holyoke', requests: 3 },
    ]);
  });

  it('GET /ops/campus-requests is admin-only', async () => {
    expect((await t.req('student1', 'GET', '/ops/campus-requests')).status).toBe(403);
    const r = await t.req('admin1', 'GET', '/ops/campus-requests');
    expect(r.status).toBe(200);
    expect(r.body.items[0].emailDomain).toBe('mtholyoke.edu');
  });
});
