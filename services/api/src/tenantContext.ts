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
import { isTenantSlug } from '@freeroom/domain';

const store = new AsyncLocalStorage<string>();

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
  const t = store.getStore() ?? fallbackTenant();
  if (!t) throw new TenantContextMissing();
  return t;
}

/** Run `fn` with `tenantId` as the tenant for every key built inside it. */
export function withTenant<T>(tenantId: string, fn: () => T): T {
  if (!isTenantSlug(tenantId)) throw new Error(`invalid tenant id ${JSON.stringify(tenantId)}`);
  return store.run(tenantId, fn);
}
