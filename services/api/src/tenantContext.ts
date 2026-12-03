/**
 * FreeRoom Global BR-11: the tenant of the current unit of work (HTTP request, sweeper / sync /
 * stream invocation). Like the correlation id, it lives in AsyncLocalStorage so the data layer
 * never takes it as an argument and can never forget it: keys.ts reads it for every key it builds
 * and throws when there is none (fail closed, never "default to some tenant").
 *
 * The only fallback is TENANT_FALLBACK: the single-campus compatibility mode (dev, tests, and the
 * current UMass-only deployment). A multi-tenant deployment leaves it unset.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { CAMPUS_TZ, isTenantSlug } from '@freeroom/domain';

interface TenantScope {
  id: string;
  /** IANA zone of the campus; absent = the v1 campus zone (CAMPUS_TZ). */
  timeZone?: string;
}

const store = new AsyncLocalStorage<TenantScope>();

export class TenantContextMissing extends Error {
  constructor() {
    super('No tenant in context: wrap the unit of work in withTenant()');
    this.name = 'TenantContextMissing';
  }
}

export const fallbackTenant = (): string | undefined => {
  const t = process.env.TENANT_FALLBACK;
  return t && isTenantSlug(t) ? t : undefined;
};

export function currentTenant(): string {
  const t = store.getStore()?.id ?? fallbackTenant();
  if (!t) throw new TenantContextMissing();
  return t;
}

/**
 * BR-10 (FreeRoom Global): the campus time zone of the current unit of work. Falls back to the
 * v1 campus zone only in single-campus mode (no scope, or a scope without a zone).
 */
export function currentTimeZone(): string {
  const scope = store.getStore();
  if (scope?.timeZone) return scope.timeZone;
  currentTenant(); // fail closed exactly like keys do
  return CAMPUS_TZ;
}

/** Run `fn` with `tenantId` (and its campus time zone) as the tenant for everything inside it. */
export function withTenant<T>(tenantId: string, fn: () => T, timeZone?: string): T {
  if (!isTenantSlug(tenantId)) throw new Error(`invalid tenant id ${JSON.stringify(tenantId)}`);
  return store.run({ id: tenantId, ...(timeZone && { timeZone }) }, fn);
}
