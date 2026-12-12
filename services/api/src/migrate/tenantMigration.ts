/**
 * FreeRoom Global one-off (PRD-GLOBAL §6 "Migrating UMass"): copy every v1 item into
 * `T#{tenant}#…` partition keys. Dry-run by default. Copies use attribute_not_exists, so a
 * re-run never overwrites an item already written under the new key. The v1 items are never
 * deleted: rollback = point the code back at the old keys (keep them ≥ 14 days).
 */
import { ScanCommand, PutCommand } from '@aws-sdk/lib-dynamodb';
import type { Db, Item } from '../data/db';

/** Partition-key attributes (table + GSIs). Sort keys are unchanged by FreeRoom Global. */
const PK_ATTRS = ['PK', 'GSI1PK', 'GSI2PK', 'GSI3PK', 'GSI4PK'] as const;
/** Global partitions that are not tenant data. */
const GLOBAL_PKS = new Set(['TENANTS', 'CAMPUSREQ']);

export const isLegacyItem = (i: Item) =>
  typeof i.PK === 'string' && !i.PK.startsWith('T#') && !GLOBAL_PKS.has(i.PK);

/** The tenant-scoped copy of a v1 item. */
export function toTenantItem(i: Item, tenantId: string): Item {
  const prefix = `T#${tenantId}#`;
  const out: Item = { ...i };
  for (const a of PK_ATTRS) {
    const v = out[a];
    if (typeof v === 'string' && !v.startsWith('T#')) out[a] = prefix + v;
  }
  return out;
}

/** Item type for the report: the PK's first segment + the SK's first segment. */
const typeOf = (i: Item) => `${String(i.PK).split('#')[0]}/${String(i.SK).split('#')[0]}`;

export interface MigrationReport {
  scanned: number;
  legacy: number;
  copied: number;
  alreadyThere: number;
  byType: Record<string, number>;
}

export async function migrateToTenant(
  db: Db,
  tenantId: string,
  opts: { apply: boolean },
): Promise<MigrationReport> {
  const report: MigrationReport = { scanned: 0, legacy: 0, copied: 0, alreadyThere: 0, byType: {} };
  let start: Item | undefined;
  do {
    const page = await db.doc.send(
      new ScanCommand({ TableName: db.table, ExclusiveStartKey: start, ConsistentRead: true }),
    );
    for (const i of (page.Items ?? []) as Item[]) {
      report.scanned++;
      if (!isLegacyItem(i)) continue;
      report.legacy++;
      const t = typeOf(i);
      report.byType[t] = (report.byType[t] ?? 0) + 1;
      if (!opts.apply) continue;
      try {
        await db.doc.send(
          new PutCommand({
            TableName: db.table,
            Item: toTenantItem(i, tenantId),
            ConditionExpression: 'attribute_not_exists(PK)',
          }),
        );
        report.copied++;
      } catch (e) {
        if ((e as Error).name !== 'ConditionalCheckFailedException') throw e;
        report.alreadyThere++;
      }
    }
    start = page.LastEvaluatedKey as Item | undefined;
  } while (start);
  return report;
}
