/** FreeRoom Global public routes (PRD-GLOBAL §7). No PII in or out. */
import { tenantForEmailDomain } from '@freeroom/domain';
import { CampusRequestSchema, EmailDomainSchema, PublicTenantConfigSchema } from '@freeroom/shared';
import { Hono } from 'hono';
import { z } from 'zod';
import type { Ctx, Env } from '../app';
import { listTenants, recordCampusRequest, topCampusRequests } from '../data/tenants';
import { AppError, parse } from '../errors';

const DiscoverQuerySchema = z.object({ domain: EmailDomainSchema });

/** Routes that belong to no tenant: campus discovery and the waitlist. */
export function globalTenantRoutes(ctx: Ctx) {
  const r = new Hono<Env>();
  /** Home-realm discovery. Takes the email DOMAIN only, never a full address. */
  r.get('/discover', async (c) => {
    const { domain } = parse(DiscoverQuerySchema, { domain: c.req.query('domain')?.toLowerCase() });
    const tenants = await listTenants(ctx.db);
    const id = tenantForEmailDomain(domain, tenants);
    const t = id && tenants.find((x) => x.id === id);
    if (!t) throw new AppError('TENANT_NOT_FOUND', 'FreeRoom is not at this campus yet');
    return c.json({ tenant: t.id, name: t.name, shortName: t.shortName, status: t.status });
  });
  /** Public list for the campus picker: names and status only. */
  r.get('/campuses', async (c) => {
    const tenants = await listTenants(ctx.db);
    return c.json({
      items: tenants
        .filter((t) => t.status !== 'SUSPENDED')
        .map((t) => ({ tenant: t.id, name: t.name, shortName: t.shortName, status: t.status })),
    });
  });
  /** "Bring FreeRoom to my campus": domain + campus name only. */
  r.post('/campus-requests', async (c) => {
    const body = parse(CampusRequestSchema, await c.req.json().catch(() => null));
    // UTC day: this route belongs to no campus, so it has no campus time zone.
    await recordCampusRequest(ctx.db, body, ctx.now().toISOString().slice(0, 10));
    return c.json({ ok: true as const }, 202);
  });
  return r;
}

/** Routes inside a tenant. */
export function tenantRoutes(ctx: Ctx) {
  const r = new Hono<Env>();
  r.get('/tenant', (c) => c.json(PublicTenantConfigSchema.parse(c.get('tenant'))));
  /** Admin demand signal: which campuses students ask for most. */
  r.get('/ops/campus-requests', async (c) => {
    if (c.get('user')?.role !== 'ADMIN') throw new AppError('FORBIDDEN', 'Admins only');
    return c.json({ items: await topCampusRequests(ctx.db) });
  });
  return r;
}
