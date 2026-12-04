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

const CAMPUS_KEY = 'freeroom.campus';
const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])$/;

/** The campus the user picked (multi-campus app only). Storage can throw in some webviews. */
export function chosenCampus(): string | null {
  try {
    const v = localStorage.getItem(CAMPUS_KEY);
    return v && SLUG.test(v) ? v : null;
  } catch {
    return null;
  }
}

export function chooseCampus(id: string | null) {
  try {
    if (id) localStorage.setItem(CAMPUS_KEY, id);
    else localStorage.removeItem(CAMPUS_KEY);
  } catch {
    // in-memory only for this page load
  }
}

/** Sent on every API call so the API knows the campus when the host doesn't say (native app). */
export const campusHeader = (): Record<string, string> => {
  const id = chosenCampus();
  return id ? { 'x-freeroom-tenant': id } : {};
};

export async function loadTenant(apiUrl: string): Promise<PublicTenantConfig> {
  let tenant = DEFAULT_TENANT;
  try {
    const r = await fetch(`${apiUrl}/tenant`, { cache: 'no-store', headers: campusHeader() });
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
