import { checkTenantMatch, isTenantSlug, tenantFromHost, type RoleLimits } from '@freeroom/domain';
import {
  ERROR_STATUS,
  type ApiError,
  type ErrorCode,
  type Role,
  type TenantConfig,
} from '@freeroom/shared';
import { Hono } from 'hono';
import { timingSafeEqual } from 'node:crypto';
import type { VerifyIdToken } from './auth';
import type { ContactService } from './contact';
import type { Db } from './data/db';
import { tenantCache } from './data/tenants';
import { getUser, type UserProfile } from './data/users';
import { withCorrelationId } from './correlation';
import { AppError } from './errors';
import { createLogger, type Logger } from './logger';
import { metric } from './metrics';
import type { NlBedrock } from './nlsearch';
import type { RouteCache, Router } from './directions/router';
import { claimRoutes, contactRevealRoutes } from './routes/claims';
import { directionsRoutes } from './routes/directions';
import { inviteRoutes } from './routes/invites';
import { demoRoutes, mock25liveRoutes } from './routes/dev';
import { notificationRoutes } from './routes/notifications';
import { reservationRoutes } from './routes/reservations';
import { roomRoutes } from './routes/rooms';
import { globalTenantRoutes, tenantRoutes } from './routes/tenants';
import { meRoutes, registerRoutes } from './routes/users';
import { fallbackTenant, withTenant } from './tenantContext';
import type { ScheduleSource } from './twentyfive/source';

export { AppError };

/**
 * Which routes this deployment serves. `privileged` = GET/PATCH /me + GET /claims/:id/contact,
 * deployed as its own Lambda whose role alone holds kms:Decrypt (PRD §9). `main` = everything else.
 */
export type Surface = 'all' | 'main' | 'privileged';

export interface AppDeps {
  db: Db;
  source: ScheduleSource;
  /**
   * FreeRoom Global: the connector of a given tenant, for the on-demand refresh at write time.
   * Defaults to `source` (single-campus mode). May reject: the caller then falls back to the
   * cached schedule and fails closed when that is too old (BR-1).
   */
  sourceFor?: (tenantId: string) => Promise<ScheduleSource>;
  now?: () => Date;
  logger?: Logger;
  /** Cognito ID-token verification (aws-jwt-verify). */
  verifyIdToken?: VerifyIdToken;
  uidPepper?: () => Promise<string>;
  /**
   * Shared secret CloudFront adds as `x-origin-verify` on /api/*. When set, requests without it
   * (i.e. straight to the execute-api URL, around the WAF) are refused.
   */
  originSecret?: () => Promise<string>;
  /** Bedrock for natural-language search; absent = deterministic parser only. */
  nlBedrock?: NlBedrock;
  contacts?: ContactService;
  surface?: Surface;
  /** `x-dev-user` header auth. Only when NODE_ENV=development; refused in prod. */
  devAuth?: boolean;
  /** /mock25live/* endpoints. Refused in prod. */
  mock25live?: boolean;
  /** /demo/* controls (DEMO_MODE). Refused in prod. */
  demo?: boolean;
  limits?: Readonly<Record<Role, RoleLimits>>;
  /** A booking starting within this many minutes may go one over maxActive. Unset = off. */
  lastMinuteMinutes?: number;
  refreshTimeoutMs?: number;
  /** Feature flags (config.json `features`): on in dev, off in prod until approved. */
  features?: {
    directions?: boolean;
    invites?: boolean;
    checkIn?: boolean;
    reports?: boolean;
    alerts?: boolean;
  };
  /** Walking directions provider (Amazon Location Routes v2 when deployed). */
  router?: Router;
  routeCache?: RouteCache;
  /**
   * FreeRoom Global: tenants are `{slug}.{baseDomain}`. Unset (or a non-matching host) falls back
   * to TENANT_FALLBACK, the single-campus mode.
   */
  baseDomain?: string;
  /** Tenant config lookup (defaults to the cached directory). */
  tenants?: (id: string) => Promise<TenantConfig | null>;
}

export interface Ctx extends AppDeps {
  tenants: (id: string) => Promise<TenantConfig | null>;
  sourceFor: (tenantId: string) => Promise<ScheduleSource>;
  now: () => Date;
  logger: Logger;
  refreshTimeoutMs: number;
}

/**
 * `user` is set for registered users. It is absent only on /register, GET /me and anonymous
 * public room reads — those handlers check for it explicitly.
 */
export type Env = {
  Variables: {
    correlationId: string;
    log: Logger;
    sub: string;
    user: UserProfile;
    tenant: TenantConfig;
  };
};

const errorBody = (
  code: ErrorCode,
  message: string,
  details?: Record<string, unknown>,
): ApiError => ({
  error: { code, message, ...(details && { details }) },
});

const CORRELATION_ID = /^[\w-]{1,64}$/;
const PUBLIC = (path: string) =>
  path === '/health' ||
  path.startsWith('/mock25live/') ||
  path === '/tenant' ||
  GLOBAL_PUBLIC(path);
/** FreeRoom Global routes that belong to no tenant (campus discovery and the waitlist). */
const GLOBAL_PUBLIC = (path: string) =>
  path === '/discover' || path === '/campuses' || path === '/campus-requests';
/** Room browsing works signed-out (no JWT authorizer on these routes); a token, if sent, is verified. */
const PUBLIC_READ = (method: string, path: string) =>
  method === 'GET' &&
  (path === '/buildings' ||
    path === '/rooms' ||
    /^\/rooms\/[^/]+(\/schedule)?$/.test(path) ||
    /^\/invites\/[^/]+(\/calendar\.ics)?$/.test(path) || // invite previews work signed out
    /^\/calendar-feeds\/[^/]+\/feed\.ics$/.test(path)); // calendar apps send no credentials
/** Writes a PREVIEW campus still accepts (BR-12): account upkeep only. */
const PREVIEW_ALLOWED = (method: string, path: string) =>
  (method === 'POST' && path === '/register') ||
  (method === 'PATCH' && path === '/me') ||
  (method === 'DELETE' && path === '/me') ||
  (method === 'POST' && path === '/me/notifications/read');
const ALLOWED_UNREGISTERED = (method: string, path: string) =>
  (method === 'POST' && path === '/register') ||
  (method === 'GET' && path === '/me') ||
  (method === 'DELETE' && path === '/me'); // signed up but never registered: still deletable

export function createApp(deps: AppDeps) {
  if (process.env.STAGE === 'prod' && (deps.devAuth || deps.mock25live || deps.demo)) {
    throw new Error('dev auth / mock 25Live / demo endpoints must never be enabled in prod');
  }
  const ctx: Ctx = {
    ...deps,
    now: deps.now ?? (() => new Date()),
    logger: deps.logger ?? createLogger({ service: 'api' }),
    refreshTimeoutMs: deps.refreshTimeoutMs ?? 2000,
    tenants: deps.tenants ?? tenantCache(deps.db),
    sourceFor: deps.sourceFor ?? (async () => deps.source),
  };
  const surface = deps.surface ?? 'all';
  const app = new Hono<Env>();

  app.use('*', async (c, next) => {
    const incoming = c.req.header('x-correlation-id');
    const id = incoming && CORRELATION_ID.test(incoming) ? incoming : crypto.randomUUID();
    c.set('correlationId', id);
    c.set('log', ctx.logger.child({ correlationId: id }));
    c.header('x-correlation-id', id);
    const t0 = Date.now();
    await withCorrelationId(id, next);
    c.get('log').info('http', {
      method: c.req.method,
      // Invite and calendar-feed tokens in the URL are bearer capabilities: never log them.
      path: c.req.path.replace(/^\/(invites|calendar-feeds)\/[^/]+/, '/$1/:token'),
      status: c.res.status,
      ms: Date.now() - t0,
    });
  });

  app.use('*', async (c, next) => {
    if (!ctx.originSecret) return next();
    const got = Buffer.from(c.req.header('x-origin-verify') ?? '');
    const want = Buffer.from(await ctx.originSecret());
    if (got.length !== want.length || !timingSafeEqual(got, want)) {
      throw new AppError('FORBIDDEN', 'Use the FreeRoom site URL');
    }
    return next();
  });

  // FreeRoom Global BR-11: resolve the tenant from the host, then run everything after this
  // middleware inside that tenant's context (keys.ts builds every key from it).
  app.use('*', async (c, next) => {
    if (c.req.path === '/health' || GLOBAL_PUBLIC(c.req.path)) return next();
    // Behind CloudFront the API host is execute-api; the viewer host arrives as x-forwarded-host.
    const host = c.req.header('x-forwarded-host') ?? c.req.header('host') ?? '';
    // The native app (one app for every campus) has no campus host: it names the campus the user
    // picked in x-freeroom-tenant. Like the host, it only selects; the token must still match it.
    const picked = c.req.header('x-freeroom-tenant')?.toLowerCase();
    const tenantId =
      (ctx.baseDomain ? tenantFromHost(host, ctx.baseDomain) : null) ??
      (picked && isTenantSlug(picked) ? picked : null) ??
      fallbackTenant();
    const tenant = tenantId ? await ctx.tenants(tenantId) : null;
    if (!tenant) throw new AppError('TENANT_NOT_FOUND', 'No FreeRoom campus at this address');
    if (tenant.status === 'SUSPENDED') {
      throw new AppError('TENANT_SUSPENDED', 'FreeRoom is paused at this campus');
    }
    // BR-12: a PREVIEW campus is browse-only until its class data is live. Account upkeep
    // (register, profile, deletion, notifications) still works.
    if (
      tenant.status === 'PREVIEW' &&
      !['GET', 'HEAD', 'OPTIONS'].includes(c.req.method) &&
      !PREVIEW_ALLOWED(c.req.method, c.req.path)
    ) {
      throw new AppError(
        'TENANT_PREVIEW_ONLY',
        `Reservations open when ${tenant.shortName} class data is live`,
      );
    }
    c.set('tenant', tenant);
    return withTenant(tenant.id, () => next(), tenant.timeZone);
  });

  app.use('*', async (c, next) => {
    if (PUBLIC(c.req.path)) return next();
    let sub: string | undefined;
    let tokenTenant: string | undefined;
    const devUser = ctx.devAuth ? c.req.header('x-dev-user') : undefined;
    if (devUser) {
      sub = devUser;
      tokenTenant = c.req.header('x-dev-tenant');
    } else {
      const auth = c.req.header('authorization');
      const token = auth?.startsWith('Bearer ') ? auth.slice(7) : undefined;
      if (token && ctx.verifyIdToken) {
        const v = await ctx.verifyIdToken(token).catch(() => undefined);
        sub = v?.sub;
        tokenTenant = v?.tenant;
      }
    }
    if (sub) {
      // The tenant comes from the verified token; the host must agree (never from the body/path).
      const match = checkTenantMatch(tokenTenant ?? fallbackTenant(), c.get('tenant').id);
      if (!match.ok) throw new AppError('TENANT_MISMATCH', 'Signed in to a different campus');
    }
    if (!sub) {
      const credentialsSent = !!c.req.header('authorization') || !!devUser;
      if (!credentialsSent && PUBLIC_READ(c.req.method, c.req.path)) return next(); // anonymous
      throw new AppError('UNAUTHORIZED', 'Sign in required');
    }
    const user = await getUser(ctx.db, sub);
    if (user?.status === 'SUSPENDED') throw new AppError('FORBIDDEN', 'Account suspended');
    c.set('sub', sub);
    if (user) c.set('user', user);
    else if (
      !ALLOWED_UNREGISTERED(c.req.method, c.req.path) &&
      !PUBLIC_READ(c.req.method, c.req.path)
    ) {
      throw new AppError('FORBIDDEN', 'Complete registration first');
    }
    return next();
  });

  app.get('/health', (c) => c.json({ ok: true as const }));
  app.route('/', globalTenantRoutes(ctx));
  app.route('/', tenantRoutes(ctx));
  if (surface !== 'privileged') {
    if (ctx.mock25live) app.route('/mock25live', mock25liveRoutes(ctx));
    app.route('/', registerRoutes(ctx));
    app.route('/', roomRoutes(ctx));
    app.route('/', reservationRoutes(ctx));
    app.route('/', claimRoutes(ctx));
    app.route('/', notificationRoutes(ctx));
    if (ctx.features?.directions) app.route('/', directionsRoutes(ctx));
    if (ctx.features?.invites) app.route('/', inviteRoutes(ctx));
    if (ctx.demo) app.route('/', demoRoutes(ctx));
  }
  if (surface !== 'main') {
    app.route('/', meRoutes(ctx));
    app.route('/', contactRevealRoutes(ctx));
  }

  app.notFound((c) => c.json(errorBody('NOT_FOUND', 'Route not found'), 404));
  app.onError((e, c) => {
    if (e instanceof AppError) {
      if (e.code === 'CLASS_CONFLICT') metric('ClassConflictsBlocked');
      if (e.code === 'SLOT_TAKEN') metric('SlotTakenRaces');
      return c.json(errorBody(e.code, e.message, e.details), ERROR_STATUS[e.code]);
    }
    (c.get('log') ?? ctx.logger).error('unhandled', { error: e });
    return c.json(errorBody('INTERNAL', 'Internal error'), 500);
  });

  return app;
}
