/**
 * Room alerts (features.alerts) and the weekly fairness cap, against DynamoDB Local. Every response
 * goes through assertNoPII (helpers.req). Clock starts Mon 2026-11-16 12:00Z.
 */
import { withWeeklyCap } from '@freeroom/domain';
import { beforeAll, describe, expect, it } from 'vitest';
import { getCatalog } from '../src/data/catalog';
import { queryAll } from '../src/data/db';
import { keys } from '../src/data/keys';
import { withTenant } from '../src/tenantContext';
import { setupTestApp } from './helpers';

const NOW = new Date('2026-11-16T12:00:00Z');
const at = (hm: string, day = 16) => `2026-11-${day}T${hm}:00.000Z`;
type T = Awaited<ReturnType<typeof setupTestApp>>;
let t: T;
let rooms: string[];
const room = () => rooms.pop()!;

const freed = async (user: string) =>
  (
    (await t.req(user, 'GET', '/me/notifications')).body.notifications as {
      type: string;
      roomId?: string;
    }[]
  ).filter((n) => n.type === 'room.freed');

beforeAll(async () => {
  t = await setupTestApp({
    now: NOW,
    deps: { features: { alerts: true, checkIn: true }, limits: withWeeklyCap(240) },
  });
  rooms = (await getCatalog(t.db, NOW.getTime())).rooms.map((r) => r.roomId);
});

describe('room alerts', () => {
  it('watchers hear when a booking is cancelled or shortened; the owner and ex-watchers do not', async () => {
    const roomId = room();
    expect((await t.req('student2', 'GET', `/rooms/${roomId}/follow`)).body.following).toBe(false);
    const on = await t.req('student2', 'POST', `/rooms/${roomId}/follow`);
    expect(on.body).toEqual({ following: true, until: at('12:00', 17) });
    await t.req('student1', 'POST', `/rooms/${roomId}/follow`); // the owner watches too

    const a = await t.reserve('student1', roomId, at('15:00'), at('16:00'));
    expect((await t.req('student1', 'DELETE', `/reservations/${a.body.id}`)).status).toBe(200);
    expect(await freed('student2')).toEqual([expect.objectContaining({ roomId })]);
    expect(await freed('student1')).toEqual([]);

    t.clock.now = new Date(at('12:01'));
    const b = await t.reserve('student1', roomId, at('15:00'), at('16:00'));
    const cut = await t.req('student1', 'POST', `/reservations/${b.body.id}/shrink`, {
      end: at('15:30'),
    });
    expect(cut.status).toBe(200);
    expect(await freed('student2')).toHaveLength(2);

    t.clock.now = new Date(at('12:02'));
    const off = await t.req('student2', 'DELETE', `/rooms/${roomId}/follow`);
    expect(off.body).toEqual({ following: false, until: null });
    expect((await t.req('student1', 'DELETE', `/reservations/${b.body.id}`)).status).toBe(200);
    expect(await freed('student2')).toHaveLength(2);
    t.clock.now = NOW;
  });

  it('a watch lasts 24 hours, needs a real room, and is erased with the account', async () => {
    const roomId = room();
    expect((await t.req('student2', 'POST', '/rooms/NOPE-0000/follow')).status).toBe(404);
    await t.req('student2', 'POST', `/rooms/${roomId}/follow`);
    const followers = () =>
      queryAll(t.db, {
        KeyConditionExpression: 'PK = :p',
        ExpressionAttributeValues: {
          ':p': withTenant('umass', () => keys.roomFollowersPk(roomId)),
        },
      });
    expect(await followers()).toHaveLength(1);

    t.clock.now = new Date(at('12:00', 17));
    expect((await t.req('student2', 'GET', `/rooms/${roomId}/follow`)).body.following).toBe(false);
    const r = await t.reserve('student1', roomId, at('15:00', 17), at('16:00', 17));
    await t.req('student1', 'DELETE', `/reservations/${r.body.id}`);
    expect(await freed('student2')).toHaveLength(2); // nothing new: the watch ran out

    expect((await t.req('student2', 'DELETE', '/me', { confirm: 'DELETE' })).status).toBe(200);
    expect(await followers()).toEqual([]);
    t.clock.now = NOW;
  });

  it('routes do not exist while the flag is off', async () => {
    const off = await setupTestApp({ now: NOW, sync: false });
    expect((await off.req('student1', 'GET', '/rooms/LGRT-0101/follow')).status).toBe(404);
  });
});

describe('weekly cap (240 minutes for students and tutors)', () => {
  it('counts the campus week, covers extend, and leaves faculty and next week alone', async () => {
    const who = 'tutor1';
    const first = await t.reserve(who, room(), at('13:00'), at('15:00'));
    const second = await t.reserve(who, room(), at('15:00'), at('16:30'));
    expect([first.status, second.status]).toEqual([201, 201]); // 210 of 240

    const over = await t.reserve(who, room(), at('15:00', 18), at('16:00', 18));
    expect(over.status).toBe(429);
    expect(over.body.error).toMatchObject({
      code: 'QUOTA_EXCEEDED',
      details: { maxWeeklyMinutes: 240, bookedMinutes: 210 },
    });
    // Extending counts too: +30 fits (240), +45 does not.
    const grow = (end: string) =>
      t.req(who, 'POST', `/reservations/${second.body.id}/extend`, { end });
    expect((await grow(at('17:15'))).body.error.code).toBe('QUOTA_EXCEEDED');
    expect((await grow(at('17:00'))).status).toBe(200);

    // A cancelled booking gives its minutes back.
    expect((await t.req(who, 'DELETE', `/reservations/${first.body.id}`)).status).toBe(200);
    expect((await t.reserve(who, room(), at('15:00', 18), at('16:00', 18))).status).toBe(201);

    // Next campus week (Mon 2026-11-23) starts from zero. Faculty have no weekly cap.
    t.clock.now = new Date(at('12:00', 18));
    expect((await t.reserve(who, room(), at('15:00', 23), at('18:00', 23))).status).toBe(201);
    t.clock.now = NOW;
    const f1 = await t.reserve('faculty1', room(), at('13:00'), at('17:00'));
    const f2 = await t.reserve('faculty1', room(), at('13:00', 17), at('17:00', 17));
    expect([f1.status, f2.status]).toEqual([201, 201]);
  });

  it('a transferred booking counts against the new owner too', async () => {
    const mine = await t.reserve('student1', room(), at('15:00', 18), at('18:00', 18));
    const theirs = await t.reserve('faculty1', room(), at('15:00', 19), at('17:00', 19));
    expect([mine.status, theirs.status]).toEqual([201, 201]); // student1: 180 of 240
    const c = await t.req('student1', 'POST', `/reservations/${theirs.body.id}/claims`, {
      partySize: 2,
    });
    expect(c.status).toBe(201);
    const res = await t.req('faculty1', 'POST', `/claims/${c.body.claimId}/approve`, {
      mode: 'TRANSFER',
    });
    expect(res.body.error).toMatchObject({
      code: 'QUOTA_EXCEEDED',
      details: { maxWeeklyMinutes: 240, bookedMinutes: 180 },
    });
    const still = await t.req('faculty1', 'GET', `/reservations/${theirs.body.id}`);
    expect(still.body.isMine).toBe(true);
  });
});

describe('room type filter and last-minute bookings', () => {
  it('GET /rooms?type= returns only that type, and every room says its type', async () => {
    const all = (await t.req('student1', 'GET', '/rooms')).body.rooms as {
      type: string;
      capacity: number;
      equipment: string[];
    }[];
    const labs = (await t.req('student1', 'GET', '/rooms?type=computerLab')).body.rooms;
    expect(labs.length).toBeGreaterThan(0);
    expect(labs.length).toBe(all.filter((r) => r.equipment.includes('computers')).length);
    const halls = (await t.req('student1', 'GET', '/rooms?type=lectureHall')).body.rooms;
    expect(halls.every((r: { capacity: number }) => r.capacity >= 60)).toBe(true);
    expect((await t.req('student1', 'GET', '/rooms?type=castle')).status).toBe(400);
  });

  it('a booking starting within 30 minutes may go one over the limit, and only one', async () => {
    const lm = await setupTestApp({ now: NOW, deps: { lastMinuteMinutes: 30 } });
    const free = (await getCatalog(lm.db, NOW.getTime())).rooms.map((r) => r.roomId);
    const book = (start: string, end: string) => lm.reserve('student1', free.pop()!, start, end);
    expect((await book(at('14:00'), at('15:00'))).status).toBe(201);
    expect((await book(at('15:00'), at('16:00'))).status).toBe(201); // student limit: 2
    expect((await book(at('13:00'), at('14:00'))).body.error.code).toBe('QUOTA_EXCEEDED');
    expect((await book(at('12:30'), at('13:30'))).status).toBe(201); // starts in 30 minutes
    expect((await book(at('12:15'), at('12:45'))).body.error.code).toBe('QUOTA_EXCEEDED');
    // Rule off (the default): no extra booking.
    const off = await setupTestApp({ now: NOW });
    const rest = (await getCatalog(off.db, NOW.getTime())).rooms.map((r) => r.roomId);
    const plain = (start: string, end: string) => off.reserve('student1', rest.pop()!, start, end);
    expect((await plain(at('14:00'), at('15:00'))).status).toBe(201);
    expect((await plain(at('15:00'), at('16:00'))).status).toBe(201);
    expect((await plain(at('12:15'), at('12:45'))).body.error).toMatchObject({
      code: 'QUOTA_EXCEEDED',
      details: { maxActive: 2 },
    });
  });
});
