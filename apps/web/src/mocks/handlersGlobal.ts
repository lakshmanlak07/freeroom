/** MSW: FreeRoom Global public routes (tenant, campus picker, discovery, waitlist). */
import { http, HttpResponse } from 'msw';
import { DEFAULT_TENANT } from '../lib/tenant';

const CAMPUSES = [
  { tenant: 'umass', name: DEFAULT_TENANT.name, shortName: 'UMass', status: 'LIVE' as const },
  { tenant: 'smith', name: 'Smith College', shortName: 'Smith', status: 'PREVIEW' as const },
];
const DOMAINS: Record<string, string> = { 'umass.edu': 'umass', 'smith.edu': 'smith' };

export const handlersGlobal = [
  http.get('/api/tenant', ({ request }) => {
    const id = request.headers.get('x-freeroom-tenant');
    const c = CAMPUSES.find((x) => x.tenant === id);
    return HttpResponse.json(
      c && c.tenant !== 'umass'
        ? {
            ...DEFAULT_TENANT,
            id: c.tenant,
            name: c.name,
            shortName: c.shortName,
            status: c.status,
          }
        : DEFAULT_TENANT,
    );
  }),
  http.get('/api/campuses', () => HttpResponse.json({ items: CAMPUSES })),
  http.get('/api/discover', ({ request }) => {
    const d = new URL(request.url).searchParams.get('domain') ?? '';
    const hit = Object.entries(DOMAINS).find(([k]) => d === k || d.endsWith(`.${k}`));
    const c = hit && CAMPUSES.find((x) => x.tenant === hit[1]);
    return c
      ? HttpResponse.json(c)
      : HttpResponse.json(
          { error: { code: 'TENANT_NOT_FOUND', message: 'Not here yet' } },
          { status: 404 },
        );
  }),
  http.post('/api/campus-requests', () => HttpResponse.json({ ok: true }, { status: 202 })),
];
