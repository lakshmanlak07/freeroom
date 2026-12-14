import { describe, expect, it } from 'vitest';
import {
  canGoLive,
  checkTenantMatch,
  emailDomainOf,
  isTenantSlug,
  isValidTenantUniversityId,
  reservationsEnabled,
  scopedUniversityIdInput,
  tenantForEmailDomain,
  tenantFromHost,
} from '../src/tenant';

const complete = {
  classes: 'complete',
  roomMetadata: true,
  incremental: false,
  minPollMinutes: 10,
} as const;

describe('tenantFromHost', () => {
  it.each([
    ['umass.freeroom.app', 'umass'],
    ['UMass.FreeRoom.app', 'umass'],
    ['umass.freeroom.app:443', 'umass'],
    ['uni-stockholm.freeroom.app.', 'uni-stockholm'],
  ])('%s → %s', (host, slug) => expect(tenantFromHost(host, 'freeroom.app')).toBe(slug));

  it.each([
    'freeroom.app',
    'www.freeroom.app',
    'api.freeroom.app',
    'a.b.freeroom.app',
    'umass.evil.app',
    'freeroom.app.evil.com',
    'x.freeroom.app',
    '-bad.freeroom.app',
  ])('%s → null', (host) => expect(tenantFromHost(host, 'freeroom.app')).toBeNull());
});

describe('isTenantSlug', () => {
  it.each(['umass', 'uni-stockholm', 'a1'])('%s ok', (s) => expect(isTenantSlug(s)).toBe(true));
  it.each(['a', 'UMass', '-x', 'x-', 'a'.repeat(33)])('%s bad', (s) =>
    expect(isTenantSlug(s)).toBe(false),
  );
});

describe('emailDomainOf', () => {
  it('lowercases and trims', () => expect(emailDomainOf('  Owl@UMass.EDU ')).toBe('umass.edu'));
  it.each(['nope', '@umass.edu', 'a@localhost', 'a@umass.e', 'a@-x.edu'])('rejects %s', (e) =>
    expect(emailDomainOf(e)).toBeNull(),
  );
});

describe('tenantForEmailDomain (home-realm discovery)', () => {
  const tenants = [
    { id: 'umass', emailDomains: ['umass.edu'], status: 'LIVE' as const },
    { id: 'umass-cics', emailDomains: ['cs.umass.edu'], status: 'PREVIEW' as const },
    { id: 'gone', emailDomains: ['old.edu'], status: 'SUSPENDED' as const },
  ];
  it('exact match', () => expect(tenantForEmailDomain('umass.edu', tenants)).toBe('umass'));
  it('subdomain matches parent', () =>
    expect(tenantForEmailDomain('isenberg.umass.edu', tenants)).toBe('umass'));
  it('longest listed domain wins', () =>
    expect(tenantForEmailDomain('cs.umass.edu', tenants)).toBe('umass-cics'));
  it('look-alike domains do not match', () =>
    expect(tenantForEmailDomain('notumass.edu', tenants)).toBeNull());
  it('suspended tenants are skipped', () =>
    expect(tenantForEmailDomain('old.edu', tenants)).toBeNull());
});

describe('BR-12 Class Data Gate', () => {
  it('only LIVE allows reservations', () => {
    expect(reservationsEnabled('LIVE')).toBe(true);
    expect(reservationsEnabled('PREVIEW')).toBe(false);
    expect(reservationsEnabled('SUSPENDED')).toBe(false);
  });
  it('complete class data can go live', () =>
    expect(canGoLive('PREVIEW', complete)).toEqual({ ok: true }));
  it.each(['partial', 'none'] as const)('%s class data cannot go live', (classes) =>
    expect(canGoLive('PREVIEW', { ...complete, classes })).toEqual({
      ok: false,
      reason: 'CLASS_DATA_INCOMPLETE',
    }),
  );
  it('suspended cannot go live', () =>
    expect(canGoLive('SUSPENDED', complete)).toEqual({ ok: false, reason: 'SUSPENDED' }));
});

describe('BR-11 tenant isolation', () => {
  it('token and host agree', () =>
    expect(checkTenantMatch('umass', 'umass')).toEqual({ ok: true, tenantId: 'umass' }));
  it.each([
    ['umass', 'smith'],
    [undefined, 'umass'],
    ['umass', null],
  ])('token %s vs host %s → mismatch', (tok, host) =>
    expect(checkTenantMatch(tok, host)).toEqual({ ok: false, code: 'TENANT_MISMATCH' }),
  );
});

describe('BR-5 amended: tenant-scoped University IDs', () => {
  it('same ID at two campuses yields different HMAC inputs', () =>
    expect(scopedUniversityIdInput('umass', '33012345')).not.toBe(
      scopedUniversityIdInput('smith', '33012345'),
    ));
  it('trims the ID', () => expect(scopedUniversityIdInput('umass', ' 123 ')).toBe('umass:123'));
  it('uses the tenant pattern', () => {
    expect(isValidTenantUniversityId('^[0-9]{8}$', '35484558')).toBe(true);
    expect(isValidTenantUniversityId('^[0-9]{8}$', 'abc')).toBe(false);
  });
  it('SSO-only tenants collect no ID', () =>
    expect(isValidTenantUniversityId(null, '35484558')).toBe(false));
});

describe('dueForSync', () => {
  it('every tick by day, hourly overnight, in the campus zone', async () => {
    const { dueForSync } = await import('../src/tenant');
    const t = (iso: string) => new Date(iso);
    // 14:20 in New York (UTC-5 in December) is daytime.
    expect(dueForSync('America/New_York', t('2026-12-08T19:20:00Z'))).toBe(true);
    // 02:20 in New York: overnight, not the first tick of the hour.
    expect(dueForSync('America/New_York', t('2026-12-08T07:20:00Z'))).toBe(false);
    expect(dueForSync('America/New_York', t('2026-12-08T07:00:00Z'))).toBe(true);
    // The same instant is mid-afternoon in Sydney.
    expect(dueForSync('Australia/Sydney', t('2026-12-08T07:20:00Z'))).toBe(true);
    // Half-hour zones: 02:50 in Kolkata is overnight, 03:00 is the hourly tick.
    expect(dueForSync('Asia/Kolkata', t('2026-12-08T21:20:00Z'))).toBe(false);
    expect(dueForSync('Asia/Kolkata', t('2026-12-08T21:30:00Z'))).toBe(true);
  });
});
