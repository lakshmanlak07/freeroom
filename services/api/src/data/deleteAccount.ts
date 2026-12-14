/**
 * In-app account deletion (App Store Review Guideline 5.1.1(v); GDPR erasure).
 *
 * 1. Business first, through the normal state machines: cancel my active reservations (BR-8 lock
 *    release in the usual transaction), leave the bookings I joined, close my open claims.
 * 2. Then erase: delete everything in my user partition (profile, encrypted contact, quotas,
 *    rate counters, notifications) and my UID hash item; in every reservation partition that
 *    mentions me, delete the items keyed by my id and replace my id with a random tombstone in the
 *    rest. Immutable audit events are kept (other people's history depends on them) but no longer
 *    say who I was.
 *
 * Idempotency records (PK IDEMP#{userId}#{key}) are found through the IDEMPREF# pointers written
 * with them; records created before those pointers existed expire by TTL within 1 day.
 */
import { randomUUID } from 'node:crypto';
import { BatchWriteCommand, PutCommand } from '@aws-sdk/lib-dynamodb';
import { closeByActor, listUserClaims } from './claims';
import { queryAll, type Db, type Item } from './db';
import { leaveReservation } from './invites';
import { keys } from './keys';
import { cancelReservation, getReservation } from './reservations';
import { getUser } from './users';

const ACTIVE = new Set(['PENDING_CONFIRMATION', 'CONFIRMED']);
const GSI_FOR_USER = ['GSI2PK', 'GSI2SK', 'GSI3PK', 'GSI3SK'] as const;

/** Replace every occurrence of `userId` in an item's values (strings, string arrays, maps). */
function scrub(v: unknown, userId: string, tomb: string): unknown {
  if (v === userId) return tomb;
  if (Array.isArray(v)) return v.map((x) => scrub(x, userId, tomb));
  if (v instanceof Set) return new Set([...v].map((x) => scrub(x, userId, tomb)));
  if (v && typeof v === 'object') {
    return Object.fromEntries(
      Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, scrub(x, userId, tomb)]),
    );
  }
  return v;
}

const mentions = (i: Item, userId: string) => JSON.stringify(i, replacer).includes(`"${userId}"`);
const replacer = (_k: string, v: unknown) => (v instanceof Set ? [...v] : v);

async function deleteKeys(db: Db, list: { PK: unknown; SK: unknown }[]) {
  for (let i = 0; i < list.length; i += 25) {
    let pending = list
      .slice(i, i + 25)
      .map((k) => ({ DeleteRequest: { Key: { PK: k.PK, SK: k.SK } } }));
    for (let attempt = 0; pending.length && attempt < 8; attempt++) {
      const r = await db.doc.send(new BatchWriteCommand({ RequestItems: { [db.table]: pending } }));
      pending = (r.UnprocessedItems?.[db.table] ?? []) as typeof pending;
      if (pending.length) await new Promise((res) => setTimeout(res, 20 * 2 ** attempt));
    }
    if (pending.length) throw new Error(`deleteAccount: ${pending.length} unprocessed delete(s)`);
  }
}

export interface DeletionReport {
  cancelled: number;
  left: number;
  claimsClosed: number;
  deleted: number;
  scrubbed: number;
}

export async function deleteAccount(db: Db, userId: string, now: Date): Promise<DeletionReport> {
  const report: DeletionReport = {
    cancelled: 0,
    left: 0,
    claimsClosed: 0,
    deleted: 0,
    scrubbed: 0,
  };
  const profile = await getUser(db, userId);

  // Everything indexed under me: my reservations (RES#), outgoing claims (CLAIM#), joined (ATT#).
  const mine = await queryAll(db, {
    IndexName: 'GSI2',
    KeyConditionExpression: 'GSI2PK = :p',
    ExpressionAttributeValues: { ':p': keys.gsi2.userPk(userId) },
  });
  const incoming = await queryAll(db, {
    IndexName: 'GSI3',
    KeyConditionExpression: 'GSI3PK = :p',
    ExpressionAttributeValues: { ':p': keys.gsi3.incomingPk(userId) },
  });

  // 1. Business state, through the existing transitions.
  for (const i of mine) {
    const sk = String(i.GSI2SK ?? '');
    const resId = String(i.reservationId ?? i.id ?? i.resId ?? '');
    if (sk.startsWith('RES#') && ACTIVE.has(String(i.status))) {
      const rec = await getReservation(db, String(i.id));
      if (rec && rec.ownerId === userId && (await cancelReservation(db, rec, userId, now)))
        report.cancelled++;
    } else if (sk.startsWith(keys.gsi2.attendPrefix) && resId && profile) {
      const rec = await getReservation(db, resId);
      if (rec && (await leaveReservation(db, rec, userId, profile.displayAlias, now)))
        report.left++;
    }
  }
  if (profile) {
    for (const [direction, action] of [
      ['outgoing', 'withdraw'],
      ['incoming', 'deny'],
    ] as const) {
      for (const c of await listUserClaims(db, userId, direction)) {
        if (c.status !== 'PENDING') continue;
        // Raced to a decision or expiry meanwhile: nothing to close.
        if (await closeByActor(db, c.claimId, action, profile, now).catch(() => false))
          report.claimsClosed++;
      }
    }
  }

  // 2. Erase. Reservation partitions that mention me (as owner, requester or attendee).
  const resPks = new Set<string>();
  for (const i of [...mine, ...incoming]) resPks.add(String(i.PK));
  const tomb = `deleted-${randomUUID()}`;
  const doomed: { PK: unknown; SK: unknown }[] = [];
  for (const pk of resPks) {
    const items = await queryAll(db, {
      KeyConditionExpression: 'PK = :p',
      ExpressionAttributeValues: { ':p': pk },
    });
    for (const i of items) {
      if (String(i.SK).includes(userId)) {
        doomed.push(i as { PK: unknown; SK: unknown }); // ATTENDEE#me, OPENCLAIM#me, REVEAL#me…
      } else if (mentions(i, userId)) {
        const out = scrub(i, userId, tomb) as Item;
        // Drop the per-user index entries so nothing indexes a tombstone as a person.
        for (const a of GSI_FOR_USER) if (String(i[a] ?? '').includes(userId)) delete out[a];
        await db.doc.send(new PutCommand({ TableName: db.table, Item: out }));
        report.scrubbed++;
      }
    }
  }

  // My own partition (profile, contact, quotas, rate counters, notifications) and UID hash.
  const own = await queryAll(db, {
    KeyConditionExpression: 'PK = :p',
    ExpressionAttributeValues: { ':p': keys.userPk(userId) },
  });
  doomed.push(...own.map((i) => ({ PK: i.PK, SK: i.SK })));
  // Idempotency records (they hold response bodies) via their pointers in my partition.
  for (const i of own) {
    const sk = String(i.SK);
    if (sk.startsWith('IDEMPREF#')) doomed.push(keys.idempotency(userId, sk.slice(9)));
    if (sk === 'CALFEED') doomed.push(keys.calendarFeed(String(i.tokenHash)));
    if (sk.startsWith(keys.followRefPrefix)) {
      doomed.push(keys.roomFollower(sk.slice(keys.followRefPrefix.length), userId));
    }
  }
  const uidHash = own.find((i) => i.SK === keys.user(userId).SK)?.uidHash;
  if (typeof uidHash === 'string') doomed.push(keys.uid(uidHash));
  await deleteKeys(db, doomed);
  report.deleted = doomed.length;
  return report;
}
