/**
 * Check-in, no-show release, running late, end early, extend (features.checkIn) against DynamoDB
 * Local. Every response goes through assertNoPII (helpers.req). Clock starts Mon 2026-11-16 12:00Z.
 */
import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { getCatalog } from '../src/data/catalog';
import { queryAll } from '../src/data/db';
import { keys } from '../src/data/keys';
import { getLocks } from '../src/data/schedule';
import { putUser } from '../src/data/users';
import { sweep } from '../src/sweeper';
import { withTenant } from '../src/tenantContext';
import { setupTestApp } from './helpers';

const NOW = new Date('2026-11-16T12:00:00Z');
const at = (hm: string) => `2026-11-16T${hm}:00.000Z`;
type T = Awaited<ReturnType<typeof setupTestApp>>;
let t: T;
let rooms: string[];

let n = 0;
async function newUser() {
  const userId = `c${++n}-${randomUUID().slice(0, 8)}`;
  await putUser(t.db, { userId, role: 'STUDENT', displayAlias: `Checker ${n}`, status: 'ACTIVE' });
  return userId;
}
/** A fresh room per test, so tests never share slots. */
const room = () => rooms.pop()!;
const setClock = (hm: string) => (t.clock.now = new Date(at(hm)));
const post = (user: string, id: string, action: string, body?: unknown) =>
  t.req(user, 'POST', `/reservations/${id}/${action}`, body);
const lockOwners = async (roomId: string, hms: string[]) => {
  const locks = await getLocks(
    t.db,
    hms.map((hm) => ({ roomId, slotIso: at(hm) })),
  );
  return hms.map((hm) => (locks.get(`${roomId}|${at(hm)}`)?.resId as string | undefined) ?? null);
};

beforeAll(async () => {
  t = await setupTestApp({ now: NOW, deps: { features: { checkIn: true, reports: true } } });
  rooms = (await getCatalog(t.db, NOW.getTime())).rooms.map((r) => r.roomId);
});

describe('check-in', () => {
  it('opens 10 min before start, works once, owner or attendee only', async () => {
    setClock('12:00');
    const [owner, other] = [await newUser(), await newUser()];
    const r = await t.reserve(owner, room(), at('13:00'), at('14:00'));
    expect(r.body).toMatchObject({ status: 'CONFIRMED', checkedInAt: null });

    expect((await post(owner, r.body.id, 'check-in')).body.error.code).toBe('TOO_EARLY');
    setClock('12:50');
    expect((await post(other, r.body.id, 'check-in')).status).toBe(403);
    const ok = await post(owner, r.body.id, 'check-in');
    expect(ok.status).toBe(200);
    expect(ok.body.checkedInAt).toBe(at('12:50'));
    expect((await post(owner, r.body.id, 'check-in')).body.error.code).toBe('INVALID_TRANSITION');

    const events = await t.req(owner, 'GET', `/reservations/${r.body.id}/events`);
    expect(events.body.events.map((e: { type: string }) => e.type)).toContain('CHECKED_IN');
  });

  it('routes do not exist while the flag is off', async () => {
    const off = await setupTestApp({ now: NOW, sync: false });
    const res = await off.req('student1', 'POST', `/reservations/${randomUUID()}/check-in`);
    expect(res.status).toBe(404);
  });
});

describe('no-show release', () => {
  it('releases at start + 15 min only when nobody checked in, and frees the slots', async () => {
    setClock('12:00');
    const [ghost, present, walkUp] = [await newUser(), await newUser(), await newUser()];
    const [roomA, roomB] = [room(), room()];
    const a = await t.reserve(ghost, roomA, at('13:00'), at('14:00'));
    const b = await t.reserve(present, roomB, at('13:00'), at('14:00'));
    setClock('13:01');
    expect((await post(present, b.body.id, 'check-in')).status).toBe(200);

    setClock('13:14');
    expect((await sweep(t.db, t.clock.now, { noShow: true })).noShows).toBe(0);
    // Flag off (the default): the sweeper never touches confirmed reservations.
    setClock('13:15');
    expect(await sweep(t.db, t.clock.now)).toEqual({
      released: 0,
      expired: 0,
      failed: 0,
      errors: [],
    });
    expect((await sweep(t.db, t.clock.now, { noShow: true })).noShows).toBe(1);
    expect((await sweep(t.db, t.clock.now, { noShow: true })).noShows).toBe(0); // idempotent

    expect((await t.req(ghost, 'GET', `/reservations/${a.body.id}`)).body).toMatchObject({
      status: 'RELEASED',
      releaseReason: 'NO_SHOW',
    });
    expect((await t.req(present, 'GET', `/reservations/${b.body.id}`)).body.status).toBe(
      'CONFIRMED',
    );
    expect(await lockOwners(roomA, ['13:00', '13:30', '13:45'])).toEqual([null, null, null]);
    expect((await t.reserve(walkUp, roomA, at('13:30'), at('14:00'))).status).toBe(201);
  });

  it('running late (once, before + 15) moves the release to start + 30 min', async () => {
    setClock('12:00');
    const [owner, tooLate] = [await newUser(), await newUser()];
    const r = await t.reserve(owner, room(), at('13:00'), at('14:00'));
    const r2 = await t.reserve(tooLate, room(), at('13:00'), at('14:00'));
    setClock('13:10');
    expect((await post(owner, r.body.id, 'running-late')).body.runningLate).toBe(true);
    expect((await post(owner, r.body.id, 'running-late')).body.error.code).toBe(
      'INVALID_TRANSITION',
    );
    setClock('13:15');
    expect((await post(tooLate, r2.body.id, 'running-late')).body.error.code).toBe('CUTOFF_PASSED');
    expect((await sweep(t.db, t.clock.now, { noShow: true })).noShows).toBe(1); // r2 only
    setClock('13:29');
    expect((await sweep(t.db, t.clock.now, { noShow: true })).noShows).toBe(0);
    setClock('13:30');
    expect((await sweep(t.db, t.clock.now, { noShow: true })).noShows).toBe(1);
  });
});

describe('end early', () => {
  it('completes the reservation at the next slot boundary and frees the rest', async () => {
    setClock('12:00');
    const [owner, next] = [await newUser(), await newUser()];
    const roomId = room();
    const r = await t.reserve(owner, roomId, at('13:00'), at('14:00'));
    expect((await post(owner, r.body.id, 'end-early')).body.error.code).toBe('TOO_EARLY');
    setClock('13:20');
    expect((await post(next, r.body.id, 'end-early')).status).toBe(403);
    const done = await post(owner, r.body.id, 'end-early');
    expect(done.body).toMatchObject({ status: 'COMPLETED', end: at('13:30') });
    // Until 13:30 the room still shows busy, matching the locks it keeps.
    const sched = await t.req(
      next,
      'GET',
      `/rooms/${roomId}/schedule?from=${at('13:00')}&to=${at('14:00')}`,
    );
    expect(sched.body.items.map((x: { id?: string }) => x.id)).toContain(r.body.id);
    expect(await lockOwners(roomId, ['13:00', '13:15', '13:30', '13:45'])).toEqual([
      r.body.id,
      r.body.id,
      null,
      null,
    ]);
    expect((await t.reserve(next, roomId, at('13:30'), at('14:00'))).status).toBe(201);
    // Quota freed: the owner (limit 2) can hold two new reservations.
    expect((await t.reserve(owner, room(), at('15:00'), at('16:00'))).status).toBe(201);
    expect((await t.reserve(owner, room(), at('16:00'), at('17:00'))).status).toBe(201);
  });
});

describe('extend', () => {
  it('takes locks for the added slots; BR-8 and BR-1 still hold; role limit applies', async () => {
    setClock('12:00');
    const [owner, neighbour] = [await newUser(), await newUser()];
    const roomId = room();
    const r = await t.reserve(owner, roomId, at('15:00'), at('16:00'));
    await t.reserve(neighbour, roomId, at('16:30'), at('17:00'));

    expect((await post(neighbour, r.body.id, 'extend', { end: at('16:30') })).status).toBe(403);
    expect((await post(owner, r.body.id, 'extend', { end: at('16:10') })).body.error.code).toBe(
      'INVALID_SLOT_BOUNDARY',
    );
    const ok = await post(owner, r.body.id, 'extend', { end: at('16:30') });
    expect(ok.body).toMatchObject({ status: 'CONFIRMED', end: at('16:30') });
    expect(await lockOwners(roomId, ['16:00', '16:15'])).toEqual([r.body.id, r.body.id]);

    // BR-8: the neighbour's slots are never taken.
    const taken = await post(owner, r.body.id, 'extend', { end: at('17:00') });
    expect(taken.body.error.code).toBe('SLOT_TAKEN');
    expect((await t.req(owner, 'GET', `/reservations/${r.body.id}`)).body.end).toBe(at('16:30'));

    expect((await post(owner, r.body.id, 'extend', { end: at('18:15') })).body.error.code).toBe(
      'DURATION_EXCEEDED',
    );
  });

  it('BR-1: never extends over a class', async () => {
    setClock('12:00');
    const owner = await newUser();
    const roomId = room();
    const r = await t.reserve(owner, roomId, at('15:00'), at('16:00'));
    const cls = await t.req('admin1', 'POST', '/demo/inject-class', {
      roomId,
      start: at('16:15'),
      end: at('17:15'),
      name: 'CS 187 Lecture',
    });
    expect(cls.status).toBe(201);
    const res = await post(owner, r.body.id, 'extend', { end: at('16:30') });
    expect(res.body.error.code).toBe('CLASS_CONFLICT');
    expect(await lockOwners(roomId, ['16:00'])).toEqual([null]);
    // Up to the class is fine.
    expect((await post(owner, r.body.id, 'extend', { end: at('16:15') })).status).toBe(200);
  });
});

describe('shorten', () => {
  it('gives back the last slots, keeps the booking and the quota entry', async () => {
    setClock('12:00');
    const [owner, next] = [await newUser(), await newUser()];
    const roomId = room();
    const r = await t.reserve(owner, roomId, at('15:00'), at('16:00'));

    expect((await post(next, r.body.id, 'shrink', { end: at('15:30') })).status).toBe(403);
    expect((await post(owner, r.body.id, 'shrink', { end: at('16:00') })).body.error.code).toBe(
      'INVALID_SLOT_BOUNDARY',
    );
    const ok = await post(owner, r.body.id, 'shrink', { end: at('15:30') });
    expect(ok.body).toMatchObject({ status: 'CONFIRMED', end: at('15:30') });
    expect(await lockOwners(roomId, ['15:00', '15:15', '15:30', '15:45'])).toEqual([
      r.body.id,
      r.body.id,
      null,
      null,
    ]);
    expect((await t.reserve(next, roomId, at('15:30'), at('16:00'))).status).toBe(201);
    const events = await t.req(owner, 'GET', `/reservations/${r.body.id}/events`);
    expect(events.body.events.map((e: { type: string }) => e.type)).toContain('SHORTENED');

    // Still counts as one active booking: limit 2, so one more fits and a third does not.
    expect((await t.reserve(owner, room(), at('17:00'), at('18:00'))).status).toBe(201);
    expect((await t.reserve(owner, room(), at('18:00'), at('19:00'))).body.error.code).toBe(
      'QUOTA_EXCEEDED',
    );
    // In progress: an end that already passed is refused (end early covers that).
    setClock('15:20');
    expect((await post(owner, r.body.id, 'shrink', { end: at('15:15') })).body.error.code).toBe(
      'IN_PAST',
    );
  });
});

describe('people here now', () => {
  it('shows the party size only while a checked-in booking is in progress', async () => {
    setClock('12:00');
    const [owner, viewer] = [await newUser(), await newUser()];
    const roomId = room();
    const r = await t.reserve(owner, roomId, at('13:00'), at('14:00'));
    const here = async () => {
      const s = await t.req(
        viewer,
        'GET',
        `/rooms/${roomId}/schedule?from=${at('00:00')}&to=${at('23:45')}`,
      );
      return s.body.items.find((x: { id?: string }) => x.id === r.body.id)?.peopleHere;
    };
    setClock('12:55');
    await post(owner, r.body.id, 'check-in');
    expect(await here()).toBeUndefined(); // checked in, not started
    setClock('13:05');
    expect(await here()).toBe(r.body.partySize);
    setClock('14:00');
    expect(await here()).toBeUndefined();
  });
});

describe('room reports (features.reports)', () => {
  it('counts anonymous reports, one per person per kind per hour, and stores no identity', async () => {
    setClock('12:00');
    const [a, b] = [await newUser(), await newUser()];
    const roomId = room();
    const send = (user: string, kind: string) =>
      t.req(user, 'POST', `/rooms/${roomId}/reports`, { kind });

    expect((await send(a, 'OCCUPIED')).status).toBe(201);
    expect((await send(a, 'OCCUPIED')).body.error.code).toBe('RATE_LIMITED');
    expect((await send(b, 'OCCUPIED')).status).toBe(201);
    expect((await send(b, 'BROKEN')).status).toBe(201);
    expect((await send(a, 'NOPE')).body.error.code).toBe('VALIDATION_ERROR');
    expect((await t.req(a, 'POST', '/rooms/NO-SUCH-ROOM/reports', { kind: 'DIRTY' })).status).toBe(
      404,
    );

    const counts = async () =>
      Object.fromEntries(
        (await t.req(a, 'GET', `/rooms/${roomId}/reports`)).body.reports.map(
          (r: { kind: string; count: number }) => [r.kind, r.count],
        ),
      );
    expect(await counts()).toEqual({ OCCUPIED: 2, BROKEN: 1 });

    // Stored items say what and when, never who.
    const stored = await queryAll(t.db, {
      KeyConditionExpression: 'PK = :p',
      ExpressionAttributeValues: { ':p': withTenant('umass', () => keys.roomReportsPk(roomId)) },
    });
    expect(stored).toHaveLength(3);
    for (const i of stored)
      expect(Object.keys(i).sort()).toEqual(['PK', 'SK', 'at', 'kind', 'ttl']);

    // "Someone is in here" goes stale after an hour; a broken projector stays for the week.
    setClock('13:01');
    expect(await counts()).toEqual({ BROKEN: 1 });
    // The dedupe lasts as long as the report counts: b cannot add a second BROKEN this week,
    // but a's stale OCCUPIED can be sent again.
    expect((await send(b, 'BROKEN')).body.error.code).toBe('RATE_LIMITED');
    expect((await send(a, 'OCCUPIED')).status).toBe(201);
    expect(await counts()).toEqual({ OCCUPIED: 1, BROKEN: 1 });
  });

  it('routes do not exist while the flag is off', async () => {
    const off = await setupTestApp({ now: NOW, sync: false });
    expect((await off.req('student1', 'GET', '/rooms/LGRT-0101/reports')).status).toBe(404);
  });
});

describe('search: free for at least N minutes', () => {
  it('keeps only rooms that are free now and stay free that long', async () => {
    setClock('12:00');
    const roomId = room();
    await t.reserve(await newUser(), roomId, at('12:45'), at('13:45'));
    const ids = async (minFree: number) =>
      (await t.req('student1', 'GET', `/rooms?minFreeMinutes=${minFree}`)).body.rooms.map(
        (r: { roomId: string }) => r.roomId,
      );
    expect(await ids(45)).toContain(roomId);
    expect(await ids(60)).not.toContain(roomId);
    expect((await t.req('student1', 'GET', '/rooms?minFreeMinutes=5')).status).toBe(400);
  });
});

describe('no-show strikes', () => {
  it('3 no-shows in 30 days pause new bookings for 7 days; existing rules resume after', async () => {
    const user = await newUser();
    for (const h of [18, 19, 20]) {
      setClock(`${h - 1}:30`);
      expect((await t.reserve(user, room(), at(`${h}:00`), at(`${h}:30`))).status).toBe(201);
      setClock(`${h}:15`);
      await sweep(t.db, t.clock.now, { noShow: true });
    }
    const blocked = await t.reserve(user, room(), at('21:00'), at('21:30'));
    expect(blocked.status).toBe(429);
    expect(blocked.body.error).toMatchObject({
      code: 'QUOTA_EXCEEDED',
      details: { pausedUntil: '2026-11-23T20:15:00.000Z' },
    });
    // Someone with fewer strikes is not affected.
    expect((await t.reserve(await newUser(), room(), at('21:00'), at('21:30'))).status).toBe(201);

    t.clock.now = new Date('2026-11-23T20:15:00.000Z');
    const again = await t.reserve(
      user,
      room(),
      '2026-11-23T21:00:00.000Z',
      '2026-11-23T21:30:00.000Z',
    );
    expect(again.status).toBe(201);
  });
});
