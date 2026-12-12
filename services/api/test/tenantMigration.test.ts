/**
 * Round trip: real data written by the app (under `umass`), stripped back to v1 keys in a second
 * table, then migrated. The migrated items must equal the originals exactly, and the app must
 * read them.
 */
import { randomUUID } from 'node:crypto';
import { PutCommand, ScanCommand } from '@aws-sdk/lib-dynamodb';
import { beforeAll, describe, expect, it } from 'vitest';
import { makeDb, type Db, type Item } from '../src/data/db';
import { createTableIfMissing } from '../src/data/table';
import { getReservation } from '../src/data/reservations';
import { getUser } from '../src/data/users';
import { isLegacyItem, migrateToTenant, toTenantItem } from '../src/migrate/tenantMigration';
import { ENDPOINT, setupTestApp } from './helpers';

const NOW = new Date('2026-11-16T12:00:00Z');
const scan = async (db: Db) =>
  ((await db.doc.send(new ScanCommand({ TableName: db.table, ConsistentRead: true }))).Items ??
    []) as Item[];
const strip = (i: Item): Item => {
  const out: Item = { ...i };
  for (const a of ['PK', 'GSI1PK', 'GSI2PK', 'GSI3PK', 'GSI4PK']) {
    if (typeof out[a] === 'string') out[a] = (out[a] as string).replace(/^T#umass#/, '');
  }
  return out;
};
const sortKey = (i: Item) => `${String(i.PK)}|${String(i.SK)}`;
const canon = (items: Item[]) => items.map((i) => JSON.stringify(i, Object.keys(i).sort())).sort();

let original: Item[];
let v1: Db;
let resId: string;

// Several full campus syncs: slower than the default hook limit when files run in parallel.
beforeAll(async () => {
  const t = await setupTestApp({ now: NOW });
  const r = await t.reserve(
    'student1',
    'LGRT-0101',
    '2026-11-17T15:00:00Z',
    '2026-11-17T16:00:00Z',
  );
  expect(r.status).toBe(201);
  resId = r.body.id;
  original = (await scan(t.db)).filter((i) => String(i.PK).startsWith('T#umass#'));
  v1 = makeDb({ table: `t-${randomUUID()}`, endpoint: ENDPOINT });
  await createTableIfMissing(v1.raw, v1.table);
  for (const i of original) {
    await v1.doc.send(new PutCommand({ TableName: v1.table, Item: strip(i) }));
  }
}, 300_000);

describe('UMass migration to T#umass# keys', () => {
  it('the v1 copy really is unprefixed', async () => {
    const items = await scan(v1);
    expect(items.length).toBe(original.length);
    expect(items.every(isLegacyItem)).toBe(true);
  });

  it('dry run counts and writes nothing', async () => {
    const r = await migrateToTenant(v1, 'umass', { apply: false });
    expect(r.legacy).toBe(original.length);
    expect(r.copied).toBe(0);
    expect(Object.keys(r.byType)).toEqual(expect.arrayContaining(['RES/META', 'USER/PROFILE']));
    expect((await scan(v1)).length).toBe(original.length);
  });

  it('apply recreates the original items exactly, and keeps the v1 items', async () => {
    const r = await migrateToTenant(v1, 'umass', { apply: true });
    expect(r.copied).toBe(original.length);
    const after = await scan(v1);
    const migrated = after.filter((i) => !isLegacyItem(i));
    expect(canon(migrated)).toEqual(canon(original));
    expect(after.filter(isLegacyItem).length).toBe(original.length); // rollback copy kept
    expect(migrated.map(sortKey).sort()).toEqual(original.map(sortKey).sort());
  });

  it('a re-run is a no-op', async () => {
    const r = await migrateToTenant(v1, 'umass', { apply: true });
    expect(r.copied).toBe(0);
    expect(r.alreadyThere).toBe(original.length);
  });

  it('the app reads the migrated data', async () => {
    expect((await getReservation(v1, resId))?.ownerId).toBe('student1');
    expect((await getUser(v1, 'student1'))?.displayAlias).toBe('Night Owl');
  });

  it('global partitions are left alone', () => {
    expect(isLegacyItem({ PK: 'TENANTS', SK: 'TENANT#umass' })).toBe(false);
    expect(toTenantItem({ PK: 'RES#1', SK: 'META', GSI4PK: 'SWEEP#RES' }, 'umass')).toEqual({
      PK: 'T#umass#RES#1',
      SK: 'META',
      GSI4PK: 'T#umass#SWEEP#RES',
    });
  });
});
