/**
 * FreeRoom Global: the campus this page is serving, from GET /tenant (one per page load: the
 * tenant is fixed by the host). Falls back to UMass when the API is unreachable or predates
 * /tenant, so the single-campus app keeps working.
 */
import { PublicTenantConfigSchema, type PublicTenantConfig } from '@freeroom/shared';
import { createContext, useContext } from 'react';
import { setCampusTime } from './time';

export const DEFAULT_TENANT: PublicTenantConfig = {
  id: 'umass',
  name: 'University of Massachusetts Amherst',
  shortName: 'UMass',
  status: 'LIVE',
  timeZone: 'America/New_York',
  locale: 'en-US',
  center: { lat: 42.3918, lng: -72.5275 },
  brandColor: '#881c1c',
};

export async function loadTenant(apiUrl: string): Promise<PublicTenantConfig> {
  let tenant = DEFAULT_TENANT;
  try {
    const r = await fetch(`${apiUrl}/tenant`, { cache: 'no-store' });
    if (r.ok) {
      const parsed = PublicTenantConfigSchema.safeParse(await r.json());
      if (parsed.success) tenant = parsed.data;
    }
  } catch {
    // keep the default
  }
  setCampusTime(tenant.timeZone, tenant.locale);
  return tenant;
}

export const TenantContext = createContext<PublicTenantConfig>(DEFAULT_TENANT);
export const useTenant = () => useContext(TenantContext);
/** BR-12: PREVIEW campuses are browse-only. */
export const useCanReserve = () => useTenant().status === 'LIVE';
