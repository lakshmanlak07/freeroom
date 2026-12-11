/**
 * The ONLY place DynamoDB key strings are built (CLAUDE.md). Layout: PRD §6.2.
 * FreeRoom Global (PRD-GLOBAL §6, BR-11): every partition key — table and GSI — starts with
 * `T#{tenant}#`, taken from the tenant context. Sort keys are unchanged. Without a tenant in
 * context, building a key throws (see tenantContext.ts).
 */
import { currentTenant } from '../tenantContext';

/** `T#{tenant}#` for the current tenant. */
export const tenantPrefix = () => `T#${currentTenant()}#`;
const t = tenantPrefix;

/** Tenant id of a stored partition key (`T#umass#RES#…` → `umass`), or null. */
export function tenantOfPk(pk: unknown): string | null {
  const m = /^T#([a-z0-9-]{2,32})#/.exec(String(pk ?? ''));
  return m ? m[1]! : null;
}
const roomDay = (roomId: string, day: string) => `${t()}ROOM#${roomId}#DAY#${day}`;

export const keys = {
  building: (id: string) => ({ PK: `${t()}BLDG#${id}`, SK: 'META' }),
  room: (id: string) => ({ PK: `${t()}ROOM#${id}`, SK: 'META' }),
  roomDayPk: roomDay,
  classItem: (roomId: string, day: string, startIso: string, eventId: string) => ({
    PK: roomDay(roomId, day),
    SK: `CLASS#${startIso}#${eventId}`,
  }),
  /** Anonymous room reports (features.reports): no user id is ever stored on these items. */
  roomReportsPk: (roomId: string) => `${t()}ROOM#${roomId}#REPORTS`,
  roomReport: (roomId: string, atIso: string, id: string) => ({
    PK: `${t()}ROOM#${roomId}#REPORTS`,
    SK: `${atIso}#${id}`,
  }),
  /** Room alerts (features.alerts): who wants to hear when this room frees up. */
  roomFollowersPk: (roomId: string) => `${t()}ROOM#${roomId}#FOLLOWERS`,
  roomFollower: (roomId: string, userId: string) => ({
    PK: `${t()}ROOM#${roomId}#FOLLOWERS`,
    SK: `USER#${userId}`,
  }),
  /** The same follow in the user's own partition, so account deletion finds it. */
  followRef: (userId: string, roomId: string) => ({
    PK: `${t()}USER#${userId}`,
    SK: `FOLLOW#${roomId}`,
  }),
  followRefPrefix: 'FOLLOW#',
  syncMeta: (roomId: string, day: string) => ({ PK: roomDay(roomId, day), SK: 'SYNCMETA' }),
  reservation: (id: string) => ({ PK: `${t()}RES#${id}`, SK: 'META' }),
  resPk: (id: string) => `${t()}RES#${id}`,
  resEvent: (id: string, atIso: string, seq: number, eventId: string) => ({
    PK: `${t()}RES#${id}`,
    SK: `EVT#${atIso}#${seq}-${eventId}`,
  }),
  lock: (roomId: string, slotIso: string) => ({
    PK: `${t()}ROOM#${roomId}#SLOT#${slotIso}`,
    SK: 'LOCK',
  }),
  user: (id: string) => ({ PK: `${t()}USER#${id}`, SK: 'PROFILE' }),
  quota: (id: string) => ({ PK: `${t()}USER#${id}`, SK: 'QUOTA' }),
  /** Per-user, per-minute natural-language search counter (TTL'd). */
  nlRate: (id: string, minuteIso: string) => ({
    PK: `${t()}USER#${id}`,
    SK: `NLRATE#${minuteIso}`,
  }),
  idempotency: (userId: string, key: string) => ({
    PK: `${t()}IDEMP#${userId}#${key}`,
    SK: 'IDEMP',
  }),
  /** Pointer to an idempotency record, kept in the user's partition (account deletion). */
  idempotencyRef: (userId: string, key: string) => ({
    PK: `${t()}USER#${userId}`,
    SK: `IDEMPREF#${key}`,
  }),
  /** Generic per-user rate-limit counter (TTL'd): bucket = 'route' | 'invite', window = minute/hour. */
  rate: (id: string, bucket: string, window: string) => ({
    PK: `${t()}USER#${id}`,
    SK: `RATE#${bucket}#${window}`,
  }),
  /** One item per no-show (features.checkIn), in the user's partition; TTL'd after the window. */
  strike: (id: string, atIso: string, resId: string) => ({
    PK: `${t()}USER#${id}`,
    SK: `STRIKE#${atIso}#${resId}`,
  }),
  strikeSk: (atIso: string) => `STRIKE#${atIso}`,
  /** Calendar subscription: only the SHA-256 of the token is stored; the ref lets the owner rotate it. */
  calendarFeed: (tokenHash: string) => ({ PK: `${t()}CALFEED#${tokenHash}`, SK: 'FEED' }),
  calendarFeedRef: (userId: string) => ({ PK: `${t()}USER#${userId}`, SK: 'CALFEED' }),
  /** Group invites: only the SHA-256 of the token is ever stored. */
  invite: (tokenHash: string) => ({ PK: `${t()}INVITE#${tokenHash}`, SK: 'INVITE' }),
  /** The one active invite link of a reservation (creating a new one revokes the old). */
  inviteLink: (resId: string) => ({ PK: `${t()}RES#${resId}`, SK: 'INVITELINK' }),
  attendee: (resId: string, userId: string) => ({
    PK: `${t()}RES#${resId}`,
    SK: `ATTENDEE#${userId}`,
  }),
  syncRun: (source: string, atIso: string) => ({ PK: `${t()}SYNC#${source}`, SK: `RUN#${atIso}` }),
  syncRunPk: (source: string) => `${t()}SYNC#${source}`,
  injectedClass: (eventId: string) => ({ PK: `${t()}MOCK25LIVE`, SK: `INJECT#${eventId}` }),
  get injectedPk() {
    return `${t()}MOCK25LIVE`;
  },
  /** Demo alias → userId map (Cognito subs when deployed); written by postDeploy. */
  get demoIds() {
    return { PK: `${t()}DEMO`, SK: 'IDS' };
  },
  /** When the demo was last reset (admin button or the 2-hourly dev schedule). */
  get demoLastReset() {
    return { PK: `${t()}DEMO`, SK: 'LAST_RESET' };
  },

  // P3: identity, contact, claims, notifications
  userPrivate: (id: string) => ({ PK: `${t()}USER#${id}`, SK: 'PRIVATE' }),
  userPk: (id: string) => `${t()}USER#${id}`,
  uid: (hash: string) => ({ PK: `${t()}UID#${hash}`, SK: 'UID' }),
  claim: (resId: string, claimId: string) => ({ PK: `${t()}RES#${resId}`, SK: `CLAIM#${claimId}` }),
  openClaim: (resId: string, requesterId: string) => ({
    PK: `${t()}RES#${resId}`,
    SK: `OPENCLAIM#${requesterId}`,
  }),
  claimQuota: (userId: string) => ({ PK: `${t()}USER#${userId}`, SK: 'CLAIMQUOTA' }),
  reveal: (resId: string, requesterId: string) => ({
    PK: `${t()}RES#${resId}`,
    SK: `REVEAL#${requesterId}`,
  }),
  audit: (resId: string, atIso: string, id: string) => ({
    PK: `${t()}RES#${resId}`,
    SK: `AUDIT#${atIso}#${id}`,
  }),
  notification: (userId: string, notifId: string) => ({
    PK: `${t()}USER#${userId}`,
    SK: `NOTIF#${notifId}`,
  }),

  // Secondary indexes
  gsi1: {
    get catalog() {
      return `${t()}CATALOG`;
    },
    buildingSk: (id: string) => `BLDG#${id}`,
    buildingPk: (id: string) => `${t()}BLDG#${id}`,
    roomSk: (id: string) => `ROOM#${id}`,
    resPk: roomDay,
    resSk: (startIso: string, id: string) => `RES#${startIso}#${id}`,
  },
  gsi2: {
    userPk: (id: string) => `${t()}USER#${id}`,
    resSk: (startIso: string) => `RES#${startIso}`,
    claimSk: (createdIso: string) => `CLAIM#${createdIso}`,
    /** Bookings I joined through an invite (kept apart from my own RES# items). */
    attendSk: (startIso: string) => `ATT#${startIso}`,
    attendPrefix: 'ATT#',
  },
  gsi3: {
    incomingPk: (ownerId: string) => `${t()}USER#${ownerId}#INCOMING`,
    claimSk: (createdIso: string) => `CLAIM#${createdIso}`,
  },
  gsi4: {
    /** Per tenant: the sweeper runs once per tenant (sweeper.ts). */
    get sweepRes() {
      return `${t()}SWEEP#RES`;
    },
    get sweepClaim() {
      return `${t()}SWEEP#CLAIM`;
    },
    /** CONFIRMED reservations nobody has checked in to yet; due at start + grace (checkin.ts). */
    get sweepNoShow() {
      return `${t()}SWEEP#NOSHOW`;
    },
    sk: (dueIso: string, id: string) => `${dueIso}#${id}`,
    /** Upper bound for "due at or before now". */
    dueBy: (nowIso: string) => `${nowIso}#￿`,
  },

  /** FreeRoom Global tenant directory (PRD-GLOBAL §5.2, §6): not tenant-scoped, holds no PII. */
  tenantConfig: (id: string) => ({ PK: 'TENANTS', SK: `TENANT#${id}` }),
  tenantDirectoryPk: 'TENANTS',
  /** Waitlist demand signal: one item per requested email domain (no PII). */
  campusRequest: (domain: string) => ({ PK: 'CAMPUSREQ', SK: `DOMAIN#${domain}` }),
  campusRequestPk: 'CAMPUSREQ',

  prefix: {
    room: 'ROOM#',
    class: 'CLASS#',
    res: 'RES#',
    evt: 'EVT#',
    run: 'RUN#',
    inject: 'INJECT#',
    claim: 'CLAIM#',
    notif: 'NOTIF#',
    idemp: 'IDEMP#',
    attendee: 'ATTENDEE#',
  },
} as const;
