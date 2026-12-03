/**
 * Usage: TABLE_NAME=… pnpm --filter @freeroom/api exec tsx scripts/migrate-tenant.ts [--tenant umass] [--apply]
 * Dry-run unless --apply. Never run against AWS without the owner's go-ahead (CLAUDE.md).
 */
import { makeDb } from '../src/data/db';
import { migrateToTenant } from '../src/migrate/tenantMigration';

const args = process.argv.slice(2);
const tenant = args.includes('--tenant') ? args[args.indexOf('--tenant') + 1]! : 'umass';
const apply = args.includes('--apply');
const table = process.env.TABLE_NAME;
if (!table) throw new Error('Set TABLE_NAME');
const db = makeDb({ table, endpoint: process.env.DYNAMODB_ENDPOINT });

const report = await migrateToTenant(db, tenant, { apply });
console.log(
  JSON.stringify({ mode: apply ? 'APPLY' : 'DRY-RUN', tenant, table, ...report }, null, 2),
);
if (apply && report.copied + report.alreadyThere !== report.legacy) process.exit(1);
