/** FreeRoom Global tenant directory (PRD-GLOBAL §5.2, §6). Not tenant-scoped; holds no PII. */
import { GetCommand, PutCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { TenantConfigSchema, type CampusRequest, type TenantConfig } from '@freeroom/shared';
import { TENANT_REGISTRY, registryTenant } from '../tenants/registry';
import { queryAll, type Db } from './db';
import { keys } from './keys';

const toConfig = (item: Record<string, unknown> | undefined): TenantConfig | null => {
  if (!item) return null;
  const r = TenantConfigSchema.safeParse(item.config);
  return r.success ? r.data : null;
};

export async function putTenant(db: Db, cfg: TenantConfig) {
  const config = TenantConfigSchema.parse(cfg);
  await db.doc.send(
    new PutCommand({
      TableName: db.table,
      Item: { ...keys.tenantConfig(config.id), kind: 'tenant', config },
    }),
  );
}

/**
 * The code registry is authoritative for the tenants it lists (deterministic, no read on the
 * request path); the directory adds tenants created at runtime. When the Campus Admin console
 * can edit tenants (PROMPTS-GLOBAL Prompt 11), flip this to directory-first.
 */
export async function getTenant(db: Db, id: string): Promise<TenantConfig | null> {
  const known = registryTenant(id);
  if (known) return known;
  const r = await db.doc.send(new GetCommand({ TableName: db.table, Key: keys.tenantConfig(id) }));
  return toConfig(r.Item);
}

export async function listTenants(db: Db): Promise<TenantConfig[]> {
  const items = await queryAll(db, {
    KeyConditionExpression: 'PK = :p',
    ExpressionAttributeValues: { ':p': keys.tenantDirectoryPk },
  });
  const byId = new Map<string, TenantConfig>();
  for (const i of items) {
    const c = toConfig(i);
    if (c) byId.set(c.id, c);
  }
  for (const t of TENANT_REGISTRY) byId.set(t.id, t); // registry wins (see getTenant)
  return [...byId.values()];
}

export async function seedTenants(db: Db) {
  for (const t of TENANT_REGISTRY) await putTenant(db, t);
}

/** Cached lookup for the request path (60 s), so every request doesn't read the directory. */
export function tenantCache(db: Db, ttlMs = 60_000, clock: () => number = Date.now) {
  const cache = new Map<string, { at: number; value: TenantConfig | null }>();
  return async (id: string) => {
    const hit = cache.get(id);
    if (hit && clock() - hit.at < ttlMs) return hit.value;
    const value = await getTenant(db, id);
    if (cache.size > 200) cache.clear(); // unknown slugs from anonymous callers can't grow it forever
    cache.set(id, { at: clock(), value });
    return value;
  };
}

/**
 * Waitlist demand signal: one counter per requested email domain. Stores the domain and the
 * campus name only (no email, no IP). Abuse is bounded by the public-route rate limit + WAF.
 */
export async function recordCampusRequest(db: Db, req: CampusRequest, day: string) {
  await db.doc.send(
    new UpdateCommand({
      TableName: db.table,
      Key: keys.campusRequest(req.emailDomain),
      UpdateExpression:
        'SET campusName = if_not_exists(campusName, :n), lastDay = :d, kind = :k ADD #c :one',
      ExpressionAttributeNames: { '#c': 'requests' },
      ExpressionAttributeValues: {
        ':n': req.campusName,
        ':d': day,
        ':k': 'campusRequest',
        ':one': 1,
      },
    }),
  );
}

export async function topCampusRequests(db: Db, limit = 50) {
  const items = await queryAll(db, {
    KeyConditionExpression: 'PK = :p',
    ExpressionAttributeValues: { ':p': keys.campusRequestPk },
  });
  return items
    .map((i) => ({
      emailDomain: String(i.SK).slice('DOMAIN#'.length),
      campusName: String(i.campusName),
      requests: Number(i.requests ?? 0),
    }))
    .sort((a, b) => b.requests - a.requests)
    .slice(0, limit);
}
