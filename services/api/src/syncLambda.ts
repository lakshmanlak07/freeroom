/**
 * Schedule sync (PRD §8.1, PRD-GLOBAL §5.4). Two triggers, one handler:
 *  - EventBridge Scheduler tick (every 10 min): fan out one message per campus that is due.
 *  - SQS FIFO message `{ tenant }`: sync that campus. The message group is the tenant, so one
 *    campus never syncs twice at once and its connector's token bucket is a true per-tenant limit.
 * Without SYNC_QUEUE_URL (local, single-campus) the tick syncs the due campuses inline.
 */
import { SQSClient, SendMessageBatchCommand } from '@aws-sdk/client-sqs';
import { dueForSync } from '@freeroom/domain';
import type { TenantConfig } from '@freeroom/shared';
import {
  connectorFor,
  secretsManagerConnectorSecret,
  type LoadConnectorSecret,
} from './connectors';
import { currentCorrelationId, withCorrelationId } from './correlation';
import { makeDb, type Db } from './data/db';
import { getTenant, listTenants } from './data/tenants';
import { createLogger, type Logger } from './logger';
import { metric } from './metrics';
import { loadInjected, syncSchedule, type SyncSummary } from './sync/syncSchedule';
import { fallbackTenant, withTenant } from './tenantContext';
import { createScheduleSource, type ScheduleSource } from './twentyfive/source';

export interface SyncEvent {
  Records?: { messageId: string; body: string }[];
}
export interface SyncHandlerDeps {
  db: Db;
  log: Logger;
  now: () => Date;
  /** The connector of one campus. */
  sourceFor: (tenant: TenantConfig) => Promise<ScheduleSource>;
  /** Queue one sync per campus; absent = sync inline. */
  enqueue?: (tenantIds: string[], tick: string) => Promise<void>;
}

export async function syncTenant(deps: SyncHandlerDeps, tenantId: string): Promise<SyncSummary> {
  const tenant = await getTenant(deps.db, tenantId);
  if (!tenant || tenant.status === 'SUSPENDED') throw new Error(`no active tenant ${tenantId}`);
  try {
    const source = await deps.sourceFor(tenant);
    const summary = await withTenant(
      tenant.id,
      () => syncSchedule({ db: deps.db, source, now: deps.now(), log: deps.log }),
      tenant.timeZone,
    );
    metric('SyncSuccess', summary.status === 'SUCCESS' ? 1 : 0);
    return summary;
  } catch (e) {
    metric('SyncSuccess', 0);
    deps.log.error('sync.tenant_failed', { tenant: tenantId, error: e });
    throw e;
  }
}

export async function handleSync(deps: SyncHandlerDeps, event: SyncEvent = {}) {
  if (event.Records) {
    // Partial batch response: only the campuses that failed are retried (then go to the DLQ).
    const batchItemFailures: { itemIdentifier: string }[] = [];
    for (const r of event.Records) {
      try {
        await syncTenant(deps, String((JSON.parse(r.body) as { tenant?: unknown }).tenant));
      } catch {
        batchItemFailures.push({ itemIdentifier: r.messageId });
      }
    }
    return { batchItemFailures };
  }
  const now = deps.now();
  const due = (await listTenants(deps.db))
    .filter((t) => t.status !== 'SUSPENDED' && dueForSync(t.timeZone, now))
    .map((t) => t.id);
  if (deps.enqueue) {
    await deps.enqueue(due, now.toISOString().slice(0, 15)); // one tick = one 10-minute bucket
    return { enqueued: due };
  }
  const failed: string[] = [];
  for (const id of due) await syncTenant(deps, id).catch(() => failed.push(id));
  if (failed.length) throw new Error(`sync failed for ${failed.join(', ')}`);
  return { synced: due };
}

let deps: SyncHandlerDeps | undefined;
function lambdaSyncDeps(): SyncHandlerDeps {
  const db = makeDb({ table: process.env.TABLE_NAME! });
  const loadSecret: LoadConnectorSecret = secretsManagerConnectorSecret(process.env.STAGE!);
  const queueUrl = process.env.SYNC_QUEUE_URL;
  const sqs = queueUrl ? new SQSClient({}) : undefined;
  return {
    db,
    log: createLogger({ service: 'sync' }),
    now: () => new Date(),
    sourceFor: (tenant) =>
      // The single-campus tenant keeps its v1 secret and its seeded-mock fallback ("Demo data").
      tenant.id === fallbackTenant()
        ? createScheduleSource({
            secretArn: process.env.TWENTYFIVE_LIVE_SECRET_ARN,
            loadInjected: () => loadInjected(db),
          })
        : connectorFor(tenant, { loadSecret }),
    ...(sqs && {
      enqueue: async (tenantIds, tick) => {
        for (let i = 0; i < tenantIds.length; i += 10) {
          const r = await sqs.send(
            new SendMessageBatchCommand({
              QueueUrl: queueUrl,
              Entries: tenantIds.slice(i, i + 10).map((tenant) => ({
                Id: tenant,
                MessageBody: JSON.stringify({ tenant }),
                MessageGroupId: tenant,
                MessageDeduplicationId: `${tenant}-${tick}`,
              })),
            }),
          );
          if (r.Failed?.length) throw new Error(`enqueue failed for ${r.Failed.length} campus(es)`);
        }
      },
    }),
  };
}

export const handler = (event?: SyncEvent) =>
  withCorrelationId(undefined, () => {
    deps ??= lambdaSyncDeps();
    const log = deps.log.child({ correlationId: currentCorrelationId() });
    return handleSync({ ...deps, log }, event);
  });
