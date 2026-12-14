/**
 * FreeRoom Global tenant seed list (PRD-GLOBAL §5.2). Parsed at module load, so a bad entry
 * fails fast. Seeded into the tenant directory by the dev seed and postDeploy; the API also reads
 * it directly as a fallback, so a fresh table still knows its tenants.
 */
import { TenantConfigSchema, type TenantConfig } from '@freeroom/shared';
import { CAMPUS_BUILDINGS } from '../twentyfive/campus';

const centroid = (pts: readonly { lat: number; lng: number }[]) => ({
  lat: Math.round((pts.reduce((s, p) => s + p.lat, 0) / pts.length) * 1e5) / 1e5,
  lng: Math.round((pts.reduce((s, p) => s + p.lng, 0) / pts.length) * 1e5) / 1e5,
});

const SEED: unknown[] = [
  {
    id: 'umass',
    name: 'University of Massachusetts Amherst',
    shortName: 'UMass',
    // LIVE keeps v1 behaviour unchanged (G0 exit criterion). The class data behind it is the
    // seeded/mock 25Live until UMass IT grants access: flip to PREVIEW (BR-12) before any public
    // launch that is not backed by real class data.
    status: 'LIVE',
    region: 'us',
    timeZone: 'America/New_York',
    locale: 'en-US',
    emailDomains: ['umass.edu'],
    connector: '25live',
    universityIdPattern: '^[0-9A-Za-z]{5,12}$',
    center: centroid(CAMPUS_BUILDINGS),
    brandColor: '#881c1c',
  },
];

export const TENANT_REGISTRY: readonly TenantConfig[] = SEED.map((t) =>
  TenantConfigSchema.parse(t),
);

export const registryTenant = (id: string): TenantConfig | undefined =>
  TENANT_REGISTRY.find((t) => t.id === id);
