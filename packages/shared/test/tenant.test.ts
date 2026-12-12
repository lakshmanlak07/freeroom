import { describe, expect, it } from 'vitest';
import { CampusRequestSchema, PublicTenantConfigSchema, TenantConfigSchema } from '../src';

const umass = {
  id: 'umass',
  name: 'University of Massachusetts Amherst',
  shortName: 'UMass',
  status: 'PREVIEW',
  region: 'us',
  timeZone: 'America/New_York',
  locale: 'en-US',
  emailDomains: ['umass.edu'],
  connector: '25live',
  universityIdPattern: '^[0-9A-Za-z]{5,12}$',
  center: { lat: 42.3912, lng: -72.5267 },
  brandColor: '#881c1c',
};

describe('TenantConfigSchema', () => {
  it('accepts UMass', () => expect(TenantConfigSchema.safeParse(umass).success).toBe(true));
  it.each([
    ['bad slug', { id: 'UMass!' }],
    ['unknown zone', { timeZone: 'Mars/Olympus' }],
    ['no email domain', { emailDomains: [] }],
    ['unanchored ID pattern', { universityIdPattern: '[0-9]+' }],
    ['unknown connector', { connector: 'excel' }],
  ])('rejects %s', (_, patch) =>
    expect(TenantConfigSchema.safeParse({ ...umass, ...patch }).success).toBe(false),
  );
  it('allows SSO-only tenants (no ID pattern)', () =>
    expect(TenantConfigSchema.safeParse({ ...umass, universityIdPattern: null }).success).toBe(
      true,
    ));
  it('public config drops internal fields', () => {
    const pub = PublicTenantConfigSchema.parse(umass) as Record<string, unknown>;
    expect(pub.emailDomains).toBeUndefined();
    expect(pub.connector).toBeUndefined();
    expect(pub.universityIdPattern).toBeUndefined();
  });
});

describe('CampusRequestSchema', () => {
  it('takes a domain, never a full email', () => {
    expect(
      CampusRequestSchema.safeParse({ emailDomain: 'smith.edu', campusName: 'Smith' }).success,
    ).toBe(true);
    expect(
      CampusRequestSchema.safeParse({ emailDomain: 'me@smith.edu', campusName: 'Smith' }).success,
    ).toBe(false);
  });
});
