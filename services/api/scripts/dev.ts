import { straightLineRouter } from '../src/directions/router';
/**
 * `pnpm dev:api` = DynamoDB Local + table + seed users + mock 25Live sync + API on :3001,
 * plus the sweeper (every 60s) and the stream → onChange notifier running in-process.
 */
import { serve } from '@hono/node-server';
import { createHash } from 'node:crypto';
import { createApp } from '../src/app';
import { ContactService, LocalKeyProvider } from '../src/contact';
import { makeDb } from '../src/data/db';
import { createTableIfMissing } from '../src/data/table';
import { DEMO_USERS, seedDemoUsers } from '../src/data/users';
import { LOCAL_DEMO_IDS, seedDemoOnce } from '../src/demoSeed';
import { putTenant, seedTenants } from '../src/data/tenants';
import { createLogger } from '../src/logger';
import { TENANT_REGISTRY } from '../src/tenants/registry';
import { withTenant } from '../src/tenantContext';
import { onChange } from '../src/notify/onChange';
import { createStreamPoller } from '../src/notify/streamPoller';
import { sweep } from '../src/sweeper';
import { loadInjected, syncSchedule } from '../src/sync/syncSchedule';
import { MockSource } from '../src/twentyfive/mock';
import { ensureDynamoLocal } from './ddbLocal';

process.env.NODE_ENV ??= 'development'; // local-only entry point
process.env.TENANT_FALLBACK ??= 'umass'; // single-campus mode unless a campus is picked
const endpoint = process.env.DYNAMODB_ENDPOINT ?? 'http://localhost:8000';
const port = Number(process.env.PORT ?? 3001);
const log = createLogger({ service: 'dev' });

const stop = await ensureDynamoLocal(endpoint);
const db = makeDb({ table: process.env.TABLE_NAME ?? 'FreeRoomTable', endpoint });
await createTableIfMissing(db.raw, db.table);

// Dev-only stand-ins for KMS and the Secrets Manager pepper (stable across restarts).
const contacts = new ContactService(
  new LocalKeyProvider(createHash('sha256').update('freeroom-dev-only-kms').digest()),
);
await seedDemoUsers(db, contacts);
// FreeRoom Global (dev only): the registry campuses + a browse-only demo campus for the picker.
await seedTenants(db);
await putTenant(db, {
  ...TENANT_REGISTRY[0]!,
  id: 'smith',
  name: 'Smith College (demo)',
  shortName: 'Smith',
  status: 'PREVIEW',
  emailDomains: ['smith.edu'],
});
const source = new MockSource({ loadInjected: () => loadInjected(db) });
log.info('seed.sync.start');
await syncSchedule({ db, source, now: new Date(), log });
log.info('seed.demo', { result: await seedDemoOnce(db, LOCAL_DEMO_IDS, new Date()) });
// The demo PREVIEW campus gets the same demo users and mock rooms, so it can be browsed.
await withTenant('smith', async () => {
  await seedDemoUsers(db, contacts);
  await syncSchedule({ db, source, now: new Date(), log });
});

const poller = createStreamPoller(db, endpoint, (records) => onChange({ db, log }, records), {
  start: 'LATEST',
  onError: (e) => log.error('stream.poll_failed', { error: e }),
});
poller.start(1000);
const sweeper = setInterval(
  () =>
    sweep(db, new Date(), { noShow: true }).then(
      (r) => (r.released || r.expired || r.noShows) && log.info('sweep', r),
      (e) => log.error('sweep.failed', { error: e }),
    ),
  60_000,
);
process.on('SIGINT', () => {
  poller.stop();
  clearInterval(sweeper);
  stop();
  process.exit(0);
});

const app = createApp({
  db,
  source,
  logger: log,
  contacts,
  uidPepper: async () => 'dev-only-uid-pepper',
  devAuth: process.env.NODE_ENV === 'development',
  mock25live: true,
  demo: true,
  // Both new features on locally; directions use an offline straight-line walker (no AWS).
  features: { directions: true, invites: true, checkIn: true, reports: true, alerts: true },
  router: straightLineRouter(),
});
serve({ fetch: app.fetch, port }, () =>
  log.info('api.ready', {
    url: `http://localhost:${port}`,
    devUsers: DEMO_USERS.map((u) => u.userId),
  }),
);
