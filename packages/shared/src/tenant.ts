import { z } from 'zod';

/**
 * FreeRoom Global (docs/global/PRD-GLOBAL.md): one tenant = one university.
 * These schemas are the contract between the tenant directory, the API and the SPA.
 */

/** Subdomain slug: `{slug}.freeroom.app`. Lowercase, 2–32 chars, no leading/trailing dash. */
export const TenantSlugSchema = z
  .string()
  .regex(/^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$/, 'invalid tenant slug')
  .min(2);
export type TenantSlug = z.infer<typeof TenantSlugSchema>;

/** BR-12: PREVIEW = browse only; LIVE = reservations on; SUSPENDED = closed. */
export const TenantStatusSchema = z.enum(['PREVIEW', 'LIVE', 'SUSPENDED']);
export type TenantStatus = z.infer<typeof TenantStatusSchema>;

/** BR-13: a tenant's data never leaves its home region. */
export const TenantRegionSchema = z.enum(['us', 'eu', 'au']);
export type TenantRegion = z.infer<typeof TenantRegionSchema>;

export const ConnectorTypeSchema = z.enum([
  '25live',
  'ems',
  'adastra',
  'coursedog',
  'timeedit',
  'ical',
  'syllabusplus',
  'ethos',
  'mock',
]);
export type ConnectorType = z.infer<typeof ConnectorTypeSchema>;

/** What a connector can deliver. `classes` drives the Class Data Gate (BR-12). */
export const ConnectorCapabilitiesSchema = z.object({
  classes: z.enum(['complete', 'partial', 'none']),
  roomMetadata: z.boolean(),
  incremental: z.boolean(),
  minPollMinutes: z.number().int().min(1),
});
export type ConnectorCapabilities = z.infer<typeof ConnectorCapabilitiesSchema>;

const isIanaZone = (tz: string): boolean => {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

/** Email domain such as `umass.edu` (lowercase, at least one dot). */
export const EmailDomainSchema = z
  .string()
  .regex(/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/, 'invalid email domain');

/** Full tenant config (server side). Never contains secrets: credentials live in Secrets Manager (BR-14). */
export const TenantConfigSchema = z.object({
  id: TenantSlugSchema,
  name: z.string().min(2).max(120),
  shortName: z.string().min(1).max(24),
  status: TenantStatusSchema,
  region: TenantRegionSchema,
  timeZone: z.string().refine(isIanaZone, 'unknown IANA time zone'),
  locale: z.string().min(2).max(16),
  emailDomains: z.array(EmailDomainSchema).min(1),
  connector: ConnectorTypeSchema,
  /** BR-5 amended: per-tenant University ID format; null = SSO only, no ID collected. */
  universityIdPattern: z
    .string()
    .max(64)
    .refine((p) => p.startsWith('^') && p.endsWith('$'), 'pattern must be anchored with ^…$')
    .nullable(),
  /** Map centre for the SPA. */
  center: z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }),
  brandColor: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .optional(),
});
export type TenantConfig = z.infer<typeof TenantConfigSchema>;

/** What `GET /tenant` returns to the SPA: no internal fields. */
export const PublicTenantConfigSchema = TenantConfigSchema.pick({
  id: true,
  name: true,
  shortName: true,
  status: true,
  timeZone: true,
  locale: true,
  center: true,
  brandColor: true,
});
export type PublicTenantConfig = z.infer<typeof PublicTenantConfigSchema>;

/** "Bring FreeRoom to my campus" waitlist entry: domain only, never a full email (no PII in URLs). */
export const CampusRequestSchema = z.object({
  emailDomain: EmailDomainSchema,
  campusName: z.string().trim().min(2).max(120),
});
export type CampusRequest = z.infer<typeof CampusRequestSchema>;
