import type { ConnectorCapabilities, TenantConfig, TenantStatus } from '@freeroom/shared';

/**
 * Pure tenant rules for FreeRoom Global (docs/global/PRD-GLOBAL.md §3).
 * No I/O, no clock: callers pass everything in.
 */

/** Subdomains that are never tenants. */
export const RESERVED_SUBDOMAINS: ReadonlySet<string> = new Set([
  'www',
  'app',
  'api',
  'admin',
  'ops',
  'status',
  'demo',
  'docs',
  'mail',
]);

const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$/;

/** True if `s` is a well-formed tenant slug (2–32 chars). */
export const isTenantSlug = (s: string): boolean => s.length >= 2 && SLUG_RE.test(s);

/**
 * Tenant slug from a request host: `umass.freeroom.app` → `umass` (port ignored, case-insensitive).
 * Returns null for the apex, reserved names, nested subdomains and foreign hosts.
 */
export function tenantFromHost(host: string, baseDomain: string): string | null {
  const h = host.trim().toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '');
  const base = baseDomain.toLowerCase();
  if (!h.endsWith(`.${base}`)) return null;
  const sub = h.slice(0, -(base.length + 1));
  if (!sub || sub.includes('.') || RESERVED_SUBDOMAINS.has(sub)) return null;
  return isTenantSlug(sub) ? sub : null;
}

/** Lowercased domain of an email address, or null if it is not one. */
export function emailDomainOf(email: string): string | null {
  const at = email.trim().lastIndexOf('@');
  if (at < 1) return null;
  const domain = email
    .trim()
    .slice(at + 1)
    .toLowerCase();
  return /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(domain) ? domain : null;
}

/**
 * Home-realm discovery: which tenant owns this email domain. Subdomains match their parent
 * (`cs.umass.edu` → the tenant that lists `umass.edu`); the longest listed domain wins.
 * SUSPENDED tenants are never returned.
 */
export function tenantForEmailDomain(
  domain: string,
  tenants: readonly Pick<TenantConfig, 'id' | 'emailDomains' | 'status'>[],
): string | null {
  const d = domain.toLowerCase();
  let best: { id: string; len: number } | null = null;
  for (const t of tenants) {
    if (t.status === 'SUSPENDED') continue;
    for (const listed of t.emailDomains) {
      if ((d === listed || d.endsWith(`.${listed}`)) && (!best || listed.length > best.len)) {
        best = { id: t.id, len: listed.length };
      }
    }
  }
  return best?.id ?? null;
}

/** BR-12: only LIVE tenants accept reservations, claims and invites. */
export const reservationsEnabled = (status: TenantStatus): boolean => status === 'LIVE';

export type GoLiveCheck =
  { ok: true } | { ok: false; reason: 'CLASS_DATA_INCOMPLETE' | 'SUSPENDED' };

/** BR-12 Class Data Gate: a tenant may switch to LIVE only with complete class data. */
export function canGoLive(status: TenantStatus, caps: ConnectorCapabilities): GoLiveCheck {
  if (status === 'SUSPENDED') return { ok: false, reason: 'SUSPENDED' };
  if (caps.classes !== 'complete') return { ok: false, reason: 'CLASS_DATA_INCOMPLETE' };
  return { ok: true };
}

/**
 * BR-11: the tenant always comes from the verified token; the host must agree.
 * A token without a tenant claim is rejected rather than defaulted.
 */
export function checkTenantMatch(
  tokenTenant: string | undefined,
  hostTenant: string | null,
): { ok: true; tenantId: string } | { ok: false; code: 'TENANT_MISMATCH' } {
  if (!tokenTenant || !hostTenant || tokenTenant !== hostTenant) {
    return { ok: false, code: 'TENANT_MISMATCH' };
  }
  return { ok: true, tenantId: tokenTenant };
}

/** BR-5 amended: HMAC input for a University ID is scoped by tenant, so IDs never collide across campuses. */
export const scopedUniversityIdInput = (tenantId: string, universityId: string): string =>
  `${tenantId}:${universityId.trim()}`;

/** BR-5 amended: validate an ID against the tenant's pattern (null pattern = IDs not collected). */
export function isValidTenantUniversityId(pattern: string | null, universityId: string): boolean {
  if (pattern === null) return false;
  return new RegExp(pattern).test(universityId.trim());
}

/**
 * Sync cadence per campus (PRD §8.1, in the campus's own zone): every tick 06:00–22:59, and only
 * the first tick of the hour overnight. `now` is the 10-minute scheduler tick.
 */
export function dueForSync(timeZone: string, now: Date): boolean {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const num = (type: string) => Number(parts.find((p) => p.type === type)!.value);
  const hour = num('hour');
  return (hour >= 6 && hour <= 22) || num('minute') < 10;
}
