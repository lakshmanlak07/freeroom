import { ConditionalCheckFailedException } from '@aws-sdk/client-dynamodb';
import {
  GetCommand,
  PutCommand,
  QueryCommand,
  TransactWriteCommand,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb';
import type { AlternativeRoom, Notification } from '@freeroom/shared';
import { AppError } from '../errors';
import { metric } from '../metrics';
import { queryAll, ttlFrom, type Db, type Item } from './db';
import { keys } from './keys';

export interface NotificationDraft {
  userId: string;
  /** `${eventAt}#${eventId}` — deterministic, so redelivered stream records are no-ops. */
  notifId: string;
  type: string;
  reservationId: string | null;
  roomId?: string;
  title: string;
  body: string;
  createdAt: string;
  alternatives?: AlternativeRoom[];
}

/** Idempotent per event id: returns false if this notification already exists. */
export async function putNotification(db: Db, n: NotificationDraft): Promise<boolean> {
  try {
    await db.doc.send(
      new PutCommand({
        TableName: db.table,
        Item: {
          ...keys.notification(n.userId, n.notifId),
          ...n,
          read: false,
          ttl: ttlFrom(new Date(n.createdAt), 30),
        },
        ConditionExpression: 'attribute_not_exists(PK)',
      }),
    );
    return true;
  } catch (e) {
    if (e instanceof ConditionalCheckFailedException) return false;
    throw e;
  }
}

const toNotification = (i: Item): Notification => ({
  id: i.notifId as string,
  type: i.type as string,
  reservationId: (i.reservationId as string | null) ?? null,
  ...(i.roomId ? { roomId: i.roomId as string } : {}),
  title: i.title as string,
  body: i.body as string,
  read: i.read as boolean,
  createdAt: i.createdAt as string,
  ...(i.alternatives ? { alternatives: i.alternatives as AlternativeRoom[] } : {}),
});

const PAGE = 20;

/** Newest first. The cursor is bound to the caller's own partition (no cross-user paging). */
export async function listNotifications(db: Db, userId: string, cursor?: string) {
  let start: Item | undefined;
  if (cursor) {
    try {
      start = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as Item;
    } catch {
      throw new AppError('VALIDATION_ERROR', 'Bad cursor');
    }
    if (start.PK !== keys.userPk(userId) || !String(start.SK).startsWith(keys.prefix.notif)) {
      throw new AppError('VALIDATION_ERROR', 'Bad cursor');
    }
    start = { PK: start.PK, SK: start.SK };
  }
  const r = await db.doc.send(
    new QueryCommand({
      TableName: db.table,
      KeyConditionExpression: 'PK = :p AND begins_with(SK, :n)',
      ExpressionAttributeValues: { ':p': keys.userPk(userId), ':n': keys.prefix.notif },
      ScanIndexForward: false,
      Limit: PAGE,
      ExclusiveStartKey: start,
    }),
  );
  const last = r.LastEvaluatedKey as Item | undefined;
  return {
    notifications: (r.Items ?? []).map(toNotification),
    nextCursor: last
      ? Buffer.from(JSON.stringify({ PK: last.PK, SK: last.SK })).toString('base64url')
      : null,
  };
}

export async function markRead(db: Db, userId: string, ids: readonly string[] | 'all') {
  const targets =
    ids === 'all'
      ? (
          await queryAll(db, {
            KeyConditionExpression: 'PK = :p AND begins_with(SK, :n)',
            FilterExpression: '#r = :f',
            ExpressionAttributeNames: { '#r': 'read' },
            ExpressionAttributeValues: {
              ':p': keys.userPk(userId),
              ':n': keys.prefix.notif,
              ':f': false,
            },
          })
        )
          .slice(0, 500)
          .map((i) => i.notifId as string)
      : ids;
  let updated = 0; // only the caller's own, existing notifications count (ids are scoped to their PK)
  for (const id of targets) {
    try {
      await db.doc.send(
        new UpdateCommand({
          TableName: db.table,
          Key: keys.notification(userId, id),
          UpdateExpression: 'SET #r = :t',
          ConditionExpression: 'attribute_exists(PK)',
          ExpressionAttributeNames: { '#r': 'read' },
          ExpressionAttributeValues: { ':t': true },
        }),
      );
      updated++;
    } catch (e) {
      if (!(e instanceof ConditionalCheckFailedException)) throw e; // unknown id: ignore
    }
  }
  return updated;
}

// ---------- Room alerts (features.alerts, FEATURE_BACKLOG 14) ----------
export const FOLLOW_HOURS = 24;
export const MAX_FOLLOWS = 10;

/** Until when this user is watching the room, or null. */
export async function getFollow(db: Db, userId: string, roomId: string, now: Date) {
  const r = await db.doc.send(
    new GetCommand({ TableName: db.table, Key: keys.followRef(userId, roomId) }),
  );
  const until = r.Item?.until as string | undefined;
  return until && until > now.toISOString() ? until : null;
}

/** Watch a room for 24 hours, or stop. Two items in one transaction: by room, and by user. */
export async function setFollow(db: Db, userId: string, roomId: string, now: Date, on: boolean) {
  const Keys = [keys.roomFollower(roomId, userId), keys.followRef(userId, roomId)];
  if (!on) {
    await db.doc.send(
      new TransactWriteCommand({
        TransactItems: Keys.map((Key) => ({ Delete: { TableName: db.table, Key } })),
      }),
    );
    return null;
  }
  // ponytail: count, then write. Two requests at once can leave 11; make it a counter if abused.
  const mine = await queryAll(db, {
    KeyConditionExpression: 'PK = :p AND begins_with(SK, :f)',
    ExpressionAttributeValues: { ':p': keys.userPk(userId), ':f': keys.followRefPrefix },
  });
  const others = mine.filter((i) => i.roomId !== roomId && (i.until as string) > now.toISOString());
  if (others.length >= MAX_FOLLOWS) {
    throw new AppError('QUOTA_EXCEEDED', `You can watch at most ${MAX_FOLLOWS} rooms at a time`, {
      maxFollows: MAX_FOLLOWS,
    });
  }
  const untilDate = new Date(now.getTime() + FOLLOW_HOURS * 3_600_000);
  const until = untilDate.toISOString();
  await db.doc.send(
    new TransactWriteCommand({
      TransactItems: Keys.map((Key) => ({
        Put: {
          TableName: db.table,
          Item: { ...Key, userId, roomId, until, ttl: ttlFrom(untilDate, 1) },
        },
      })),
    }),
  );
  return until;
}

/**
 * Tell the people watching a room that a booking gave time back (cancelled, released, ended early
 * or shortened). Called after that write succeeded. Best effort: a failure here must not fail the
 * write, so it is counted and dropped. In-app only, never email. Never told: the booking's owner.
 */
export async function notifyFollowers(
  db: Db,
  rec: { id: string; roomId: string; ownerId: string; end: string },
  now: Date,
) {
  const nowIso = now.toISOString();
  if (rec.end <= nowIso) return;
  try {
    const followers = await queryAll(db, {
      KeyConditionExpression: 'PK = :p',
      ExpressionAttributeValues: { ':p': keys.roomFollowersPk(rec.roomId) },
    });
    for (const f of followers) {
      if (f.userId === rec.ownerId || (f.until as string) <= nowIso) continue;
      await putNotification(db, {
        userId: f.userId as string,
        // Per booking and hour: repeated shrinks of one booking alert each watcher once.
        notifId: `${nowIso.slice(0, 13)}:00:00.000Z#freed-${rec.id}`,
        type: 'room.freed',
        reservationId: null,
        roomId: rec.roomId,
        title: 'A room you are watching opened up',
        body: `${rec.roomId.replace(/-/g, ' ')} has free time now. Open it to check and book.`,
        createdAt: nowIso,
      });
    }
  } catch {
    metric('NotificationFailures');
  }
}
