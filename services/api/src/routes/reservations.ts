import {
  DEFAULT_ROLE_LIMITS,
  addDays,
  bookingPausedUntil,
  can,
  canCheckIn,
  canConfirm,
  canEndEarly,
  canExtend,
  canRunLate,
  canShrink,
  checkWeeklyCap,
  cutoffAt,
  findClassConflicts,
  initialStatusOnCreate,
  isLastMinute,
  transitionReservation,
  validateReservationRequest,
  type ClassEvent,
  type Interval,
  type Result,
} from '@freeroom/domain';
import { campusDayStart, campusDaysOf, campusWeekOf, formatCampus } from '../tenantTime';
import { currentTenant } from '../tenantContext';
import {
  CreateReservationRequestSchema,
  ExtendReservationRequestSchema,
  MyReservationsQuerySchema,
  type AlternativeRoom,
  type MyReservationsResponse,
  type ReservationEventsResponse,
} from '@freeroom/shared';
import { Hono } from 'hono';
import { createHash, randomUUID } from 'node:crypto';
import type { Ctx, Env } from '../app';
import {
  attendeeIdsOf,
  bookedMinutes,
  cancelReservation,
  checkIn,
  classDetails,
  confirmReservation,
  createReservation,
  endEarly,
  extendReservation,
  getIdempotent,
  runLate,
  getReservation,
  listReservationEvents,
  listStrikes,
  listUserReservations,
  shrinkReservation,
  type ReservationRecord,
} from '../data/reservations';
import { getCatalog } from '../data/catalog';
import { getRoomDay } from '../data/schedule';
import { getUser, getUsers, takeRateToken } from '../data/users';
import { AppError, parse } from '../errors';
import { metric } from '../metrics';
import { syncSchedule } from '../sync/syncSchedule';
import { UNKNOWN_OWNER, reservationDetail, reservationItem } from '../views';
import { listReservationClaims } from '../data/claims';
import { listAttendees, listJoined } from '../data/invites';

const STALE_MS = 15 * 60_000; // CLASS_CACHE_MAX_STALENESS
const FAIL_CLOSED_MS = 6 * 3_600_000; // §8.1: unreachable 25Live + data older than 6h → 503
const IDEMPOTENCY_KEY = /^[\w-]{8,128}$/;
const CHANGES_PER_HOUR = 20; // end early + shrink + extend, per user

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  return Promise.race([
    p,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`timed out after ${ms}ms`)), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

/** BR-1 at write time: classes for the room/days, refreshed on demand when stale (PRD §8.1). */
async function freshClasses(
  ctx: Ctx,
  roomId: string,
  iv: Interval,
  now: Date,
  log: Env['Variables']['log'],
) {
  const days = campusDaysOf(iv);
  const load = () => Promise.all(days.map((d) => getRoomDay(ctx.db, roomId, d)));
  let data = await load();
  const synced = data.map((d) => d.lastSyncedAt);
  const oldest = synced.includes(null) ? null : Math.min(...(synced as string[]).map(Date.parse));
  if (oldest === null || now.getTime() - oldest > STALE_MS) {
    try {
      await withTimeout(
        syncSchedule(
          { db: ctx.db, source: await ctx.sourceFor(currentTenant()), now, log },
          {
            roomIds: [roomId],
            from: campusDayStart(days[0]!),
            to: campusDayStart(addDays(days.at(-1)!, 1)),
          },
        ),
        ctx.refreshTimeoutMs,
      );
      data = await load();
    } catch (e) {
      log.warn('schedule.refresh_failed', { roomId, error: e });
      if (oldest === null || now.getTime() - oldest > FAIL_CLOSED_MS) {
        throw new AppError(
          'SCHEDULE_UNAVAILABLE',
          'Class schedule is unavailable; try again shortly',
        );
      }
    }
  }
  return data.flatMap((d) => d.classes) as ClassEvent[];
}

type WeeklyGuard = (
  user: Env['Variables']['user'],
  start: Date,
  addMinutes: number,
) => Promise<void>;

export function reservationRoutes(ctx: Ctx) {
  const r = new Hono<Env>();
  const limits = ctx.limits ?? DEFAULT_ROLE_LIMITS;

  const load = async (id: string) => {
    const rec = await getReservation(ctx.db, id);
    if (!rec) throw new AppError('NOT_FOUND', 'Reservation not found');
    return rec;
  };
  const detail = async (rec: ReservationRecord, viewerId: string) =>
    reservationDetail(
      rec,
      (await getUser(ctx.db, rec.ownerId)) ?? UNKNOWN_OWNER,
      viewerId,
      ctx.now(),
    );

  /** Weekly fairness cap (FEATURE_BACKLOG 31): only for roles that have maxWeeklyMinutes. */
  const weeklyGuard: WeeklyGuard = async (user, start, addMinutes) => {
    const cap = limits[user.role].maxWeeklyMinutes;
    if (cap === undefined) return;
    // ponytail: read, then write. Requests sent at the same moment all read the same total, so a
    // burst can exceed the cap; maxActive (checked in the create transaction) still bounds it.
    // Keep a per-week sum on the quota item and condition on it if the cap must be exact.
    const booked = await bookedMinutes(ctx.db, user.userId, campusWeekOf(start));
    const v = checkWeeklyCap(booked, addMinutes, cap);
    if (!v.ok) {
      throw new AppError(
        'QUOTA_EXCEEDED',
        `Weekly limit reached: ${cap / 60} hours of bookings a week, and you have ${booked / 60}`,
        v.details,
      );
    }
  };

  r.post('/reservations', async (c) => {
    const user = c.get('user');
    const key = c.req.header('idempotency-key');
    if (!key || !IDEMPOTENCY_KEY.test(key)) {
      throw new AppError('VALIDATION_ERROR', 'Idempotency-Key header (8–128 chars) is required');
    }
    const body = parse(CreateReservationRequestSchema, await c.req.json().catch(() => null));
    const requestHash = createHash('sha256').update(JSON.stringify(body)).digest('hex');
    const prior = await getIdempotent(ctx.db, user.userId, key);
    if (prior) {
      if (prior.requestHash !== requestHash) {
        throw new AppError('VALIDATION_ERROR', 'Idempotency-Key reused with a different request');
      }
      return c.json(prior.body as object, prior.status as 201);
    }

    const now = ctx.now();
    if (ctx.features?.checkIn) {
      // ponytail: read, then create. A burst sent at once gets past the pause (still bounded by
      // maxActive); fine for a nudge.
      const until = bookingPausedUntil(await listStrikes(ctx.db, user.userId, now), now);
      if (until) {
        throw new AppError(
          'QUOTA_EXCEEDED',
          `Three missed check-ins in 30 days: new bookings are paused until ${formatCampus(until, 'EEE MMM d, h:mm a')}`,
          { pausedUntil: until.toISOString() },
        );
      }
    }
    const iv = { start: new Date(body.start), end: new Date(body.end) };
    const room = (await getCatalog(ctx.db, now.getTime())).rooms.find(
      (x) => x.roomId === body.roomId,
    );
    if (!room) throw new AppError('NOT_FOUND', 'Room not found');
    if (body.partySize > room.capacity) {
      throw new AppError('VALIDATION_ERROR', 'Party size exceeds room capacity', {
        capacity: room.capacity,
      });
    }
    const vctx = { role: user.role, now, limits };
    const cheap = validateReservationRequest(
      { ...iv, roomId: room.roomId },
      { ...vctx, classes: [] },
    );
    if (!cheap.ok) throw new AppError(cheap.code, cheap.code, cheap.details);
    const classes = await freshClasses(ctx, room.roomId, iv, now, c.get('log'));
    const full = validateReservationRequest({ ...iv, roomId: room.roomId }, { ...vctx, classes });
    if (!full.ok) throw new AppError(full.code, 'A class is scheduled in this room', full.details);
    await weeklyGuard(user, iv.start, (iv.end.getTime() - iv.start.getTime()) / 60_000);

    const status = initialStatusOnCreate(iv.start, now);
    const rec: ReservationRecord = {
      id: randomUUID(),
      roomId: room.roomId,
      ownerId: user.userId,
      start: iv.start.toISOString(),
      end: iv.end.toISOString(),
      partySize: body.partySize,
      ...(body.purpose ? { purpose: body.purpose } : {}),
      status,
      releaseReason: null,
      createdAt: now.toISOString(),
      cutoffAt: cutoffAt(iv.start).toISOString(),
      confirmedAt: status === 'CONFIRMED' ? now.toISOString() : null,
      version: 1,
    };
    const response = reservationDetail(rec, user, user.userId, now);
    const outcome = await createReservation(ctx.db, {
      rec,
      // Last-minute bookings (FEATURE_BACKLOG 32): one over the limit, only when the rule is set.
      maxActive:
        limits[user.role].maxActive + (isLastMinute(iv.start, now, ctx.lastMinuteMinutes) ? 1 : 0),
      idempotency: { userId: user.userId, key, requestHash, status: 201, body: response },
      now,
    });
    c.get('log').info('reservation.create', {
      reservationId: rec.id,
      roomId: rec.roomId,
      outcome: outcome.kind,
    });
    if (outcome.kind === 'created') metric('ReservationsCreated');
    return outcome.kind === 'created'
      ? c.json(response, 201)
      : c.json(outcome.body as object, outcome.status as 201);
  });

  /** Full detail for owner, claimants and admins; everyone else gets the public projection. */
  const canSeeDetail = async (rec: ReservationRecord, user: Env['Variables']['user']) =>
    rec.ownerId === user.userId ||
    can(user, 'admin:audit') ||
    (await listReservationClaims(ctx.db, rec.id)).some((x) => x.requesterId === user.userId);

  r.get('/reservations/:id', async (c) => {
    const user = c.get('user');
    const rec = await load(c.req.param('id'));
    if (await canSeeDetail(rec, user)) return c.json(await detail(rec, user.userId));
    const owner = (await getUser(ctx.db, rec.ownerId)) ?? UNKNOWN_OWNER;
    return c.json(reservationItem(rec, owner, user.userId, ctx.now()));
  });

  r.get('/me/reservations', async (c) => {
    const user = c.get('user');
    const { scope } = parse(MyReservationsQuerySchema, c.req.query());
    const now = ctx.now();
    const recs = await listUserReservations(ctx.db, user.userId, scope, now);
    if (!ctx.features?.invites) {
      const body: MyReservationsResponse = {
        reservations: recs.map((rec) => reservationDetail(rec, user, user.userId, now)),
      };
      return c.json(body);
    }
    // Invites: who's coming to mine, and the sessions I joined (aliases only).
    const joined = scope === 'upcoming' ? await listJoined(ctx.db, user.userId, now) : [];
    const owners = await getUsers(ctx.db, [...new Set(joined.map((r) => r.ownerId))]);
    const withPeople = async (rec: ReservationRecord, role: 'owner' | 'attendee') => ({
      ...reservationDetail(
        rec,
        role === 'owner' ? user : (owners.get(rec.ownerId) ?? UNKNOWN_OWNER),
        user.userId,
        now,
      ),
      role,
      attendees: (await listAttendees(ctx.db, rec.id)).map((x) => ({ alias: x.alias })),
    });
    const all = await Promise.all([
      ...recs.map((rec) => withPeople(rec, 'owner')),
      ...joined.map((rec) => withPeople(rec, 'attendee')),
    ]);
    all.sort((x, y) => x.start.localeCompare(y.start));
    const body: MyReservationsResponse = { reservations: all };
    return c.json(body);
  });

  r.post('/reservations/:id/confirm', async (c) => {
    const user = c.get('user');
    const rec = await load(c.req.param('id'));
    if (rec.ownerId !== user.userId) throw new AppError('FORBIDDEN', 'Only the owner can confirm');
    const check = (x: ReservationRecord, now: Date) => {
      const v = canConfirm({ status: x.status, start: new Date(x.start) }, now);
      if (!v.ok) throw new AppError(v.code, v.code);
    };
    check(rec, ctx.now());
    // Server clock inside the conditional write (BR-6).
    const now = ctx.now();
    if (!(await confirmReservation(ctx.db, rec, now))) {
      check(await load(rec.id), now);
      throw new AppError('INVALID_TRANSITION', 'Reservation changed; reload');
    }
    return c.json(await detail(await load(rec.id), user.userId));
  });

  r.delete('/reservations/:id', async (c) => {
    const user = c.get('user');
    const rec = await load(c.req.param('id'));
    if (!can(user, 'reservation:cancel', { ownerId: rec.ownerId })) {
      throw new AppError('FORBIDDEN', 'Only the owner can cancel');
    }
    const t = transitionReservation(rec.status, 'CANCEL');
    if (!t.ok || !(await cancelReservation(ctx.db, rec, user.userId, ctx.now()))) {
      throw new AppError('INVALID_TRANSITION', `Reservation is ${rec.status}`);
    }
    return c.json(await detail(await load(rec.id), user.userId));
  });

  r.get('/reservations/:id/events', async (c) => {
    const user = c.get('user');
    const rec = await load(c.req.param('id'));
    if (!(await canSeeDetail(rec, user))) {
      throw new AppError('FORBIDDEN', 'Not allowed');
    }
    const events = await listReservationEvents(ctx.db, rec.id);
    const actors = await getUsers(
      ctx.db,
      events.flatMap((e) => (e.actorId ? [e.actorId] : [])),
    );
    const body: ReservationEventsResponse = {
      events: events.map((e) => ({
        eventId: e.eventId,
        type: e.type,
        at: e.at,
        actorAlias: e.actorId
          ? (actors.get(e.actorId)?.displayAlias ?? UNKNOWN_OWNER.displayAlias)
          : null,
        ...(e.reason ? { reason: e.reason } : {}),
        // Allowlist: only class details + alternatives leave the server (no user ids).
        ...(e.data?.class || e.data?.alternatives
          ? {
              details: {
                ...(e.data.class ? { class: e.data.class as Record<string, unknown> } : {}),
                ...(e.data.alternatives
                  ? { alternatives: e.data.alternatives as AlternativeRoom[] }
                  : {}),
              },
            }
          : {}),
      })),
    };
    return c.json(body);
  });

  if (ctx.features?.checkIn) checkInRoutes(r, ctx, limits, load, detail, weeklyGuard);
  return r;
}

/**
 * Check-in, running late, end early, extend (feature flag `features.checkIn`). Each write is one
 * conditional transaction; extend re-checks classes (BR-1) and takes slot locks (BR-8).
 */
function checkInRoutes(
  r: Hono<Env>,
  ctx: Ctx,
  limits: NonNullable<Ctx['limits']>,
  load: (id: string) => Promise<ReservationRecord>,
  detail: (rec: ReservationRecord, viewerId: string) => Promise<unknown>,
  weeklyGuard: WeeklyGuard,
) {
  /** End early, shrink and extend each notify every watcher of the room: cap them per user. */
  const changeLimit = async (userId: string) => {
    if (!(await takeRateToken(ctx.db, userId, 'reschange', ctx.now(), CHANGES_PER_HOUR, 'hour'))) {
      throw new AppError('RATE_LIMITED', `At most ${CHANGES_PER_HOUR} booking changes an hour`);
    }
  };

  const view = (x: ReservationRecord) => ({
    status: x.status,
    start: new Date(x.start),
    end: new Date(x.end),
    checkedInAt: x.checkedInAt ?? null,
  });
  const guard = (v: Result) => {
    if (!v.ok) throw new AppError(v.code, v.code, v.details);
  };
  const ownerOnly = (rec: ReservationRecord, userId: string) => {
    if (rec.ownerId !== userId) throw new AppError('FORBIDDEN', 'Only the owner can do this');
  };
  const changed = () => new AppError('INVALID_TRANSITION', 'Reservation changed; reload');

  /** The owner, or anyone who joined through an invite, can check the group in. */
  r.post('/reservations/:id/check-in', async (c) => {
    const user = c.get('user');
    const rec = await load(c.req.param('id'));
    if (
      rec.ownerId !== user.userId &&
      !(await attendeeIdsOf(ctx.db, rec.id)).includes(user.userId)
    ) {
      throw new AppError('FORBIDDEN', 'Only the owner or an invited attendee can check in');
    }
    const now = ctx.now();
    guard(canCheckIn(view(rec), now));
    if (!(await checkIn(ctx.db, rec, user.userId, now))) throw changed();
    return c.json((await detail(await load(rec.id), user.userId)) as object);
  });

  r.post('/reservations/:id/running-late', async (c) => {
    const user = c.get('user');
    const rec = await load(c.req.param('id'));
    ownerOnly(rec, user.userId);
    const now = ctx.now();
    guard(canRunLate(view(rec), now));
    if (!(await runLate(ctx.db, rec, now))) throw changed();
    return c.json((await detail(await load(rec.id), user.userId)) as object);
  });

  r.post('/reservations/:id/end-early', async (c) => {
    const user = c.get('user');
    const rec = await load(c.req.param('id'));
    ownerOnly(rec, user.userId);
    await changeLimit(user.userId);
    const now = ctx.now();
    guard(canEndEarly(view(rec), now));
    if (!(await endEarly(ctx.db, rec, now))) throw changed();
    return c.json((await detail(await load(rec.id), user.userId)) as object);
  });

  r.post('/reservations/:id/shrink', async (c) => {
    const user = c.get('user');
    const rec = await load(c.req.param('id'));
    ownerOnly(rec, user.userId);
    await changeLimit(user.userId);
    const body = parse(ExtendReservationRequestSchema, await c.req.json().catch(() => null));
    const newEnd = new Date(body.end);
    const now = ctx.now();
    guard(canShrink(view(rec), newEnd, now));
    if (!(await shrinkReservation(ctx.db, rec, newEnd, now))) throw changed();
    return c.json((await detail(await load(rec.id), user.userId)) as object);
  });

  r.post('/reservations/:id/extend', async (c) => {
    const user = c.get('user');
    const rec = await load(c.req.param('id'));
    ownerOnly(rec, user.userId);
    await changeLimit(user.userId);
    const body = parse(ExtendReservationRequestSchema, await c.req.json().catch(() => null));
    const newEnd = new Date(body.end);
    const now = ctx.now();
    guard(canExtend(view(rec), newEnd, now, limits[user.role].maxDurationMinutes));
    await weeklyGuard(user, new Date(rec.start), (newEnd.getTime() - Date.parse(rec.end)) / 60_000);
    // BR-1 at write time: fresh classes for the added time, exactly like creating.
    const added = { start: new Date(rec.end), end: newEnd };
    const classes = await freshClasses(ctx, rec.roomId, added, now, c.get('log'));
    const conflicts = findClassConflicts({ ...added, roomId: rec.roomId }, classes);
    if (conflicts.length) {
      throw new AppError('CLASS_CONFLICT', 'A class is scheduled in this room', {
        classes: conflicts.map(classDetails),
      });
    }
    if (!(await extendReservation(ctx.db, rec, newEnd, now))) throw changed();
    return c.json((await detail(await load(rec.id), user.userId)) as object);
  });
}
