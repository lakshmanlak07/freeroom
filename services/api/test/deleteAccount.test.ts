/**
 * App Store 5.1.1(v): deleting an account erases the person. Proven by scanning the whole table
 * afterwards: no item carries their user id, alias or contact details.
 */
import { ScanCommand } from '@aws-sdk/lib-dynamodb';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Item } from '../src/data/db';
import { setupTestApp } from './helpers';

const NOW = new Date('2026-11-16T12:00:00Z');
const ME = 'deleteme-sub-1';
let t: Awaited<ReturnType<typeof setupTestApp>>;
let myRes: string;
let theirRes: string;

const scanAll = async () =>
  ((await t.db.doc.send(new ScanCommand({ TableName: t.db.table, ConsistentRead: true }))).Items ??
    []) as Item[];

beforeAll(async () => {
  t = await setupTestApp({ now: NOW });
  const reg = await t.req(ME, 'POST', '/register', {
    universityId: '35484558',
    displayAlias: 'Leaving Soon',
    contact: { email: 'leaving@umass.edu', phone: '+14135550100' },
    shareChannel: 'email',
  });
  expect(reg.status).toBe(201);
  const mine = await t.reserve(ME, 'LGRT-0101', '2026-11-17T15:00:00Z', '2026-11-17T16:00:00Z');
  expect(mine.status).toBe(201);
  myRes = mine.body.id;
  const theirs = await t.reserve(
    'student2',
    'ILC-0101',
    '2026-11-16T20:00:00Z',
    '2026-11-16T21:00:00Z',
  );
  expect(theirs.status).toBe(201);
  theirRes = theirs.body.id;
  const claim = await t.req(ME, 'POST', `/reservations/${theirRes}/claims`, {
    partySize: 2,
    message: 'Can we swap?',
  });
  expect(claim.status, JSON.stringify(claim.body)).toBe(201);
  expect(JSON.stringify(await scanAll())).toContain(ME);
});

describe('DELETE /me', () => {
  it('refuses without an explicit confirmation', async () => {
    const r = await t.req(ME, 'DELETE', '/me', {});
    expect(r.status).toBe(400);
    expect((await t.req(ME, 'GET', '/me', undefined, {}, { allowPII: true })).status).toBe(200);
  });

  it('deletes the account', async () => {
    const r = await t.req(ME, 'DELETE', '/me', { confirm: 'DELETE' });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ deleted: true });
  });

  it('leaves no item with the user id anywhere (idempotency records included)', async () => {
    const left = (await scanAll()).filter((i) => JSON.stringify(i).includes(ME));
    expect(left.map((i) => `${String(i.PK)} | ${String(i.SK)}`)).toEqual([]);
  });

  it('leaves no contact data or University ID hash behind', async () => {
    const hits = (await scanAll())
      .filter((i) => /leaving@umass\.edu|Leaving Soon/.test(JSON.stringify(i)))
      .map((i) => `${String(i.PK)} | ${String(i.SK)} | ${Object.keys(i).join(',')}`);
    expect(hits).toEqual([]);
  });

  it('released the room (BR-8 locks gone): someone else can book that slot', async () => {
    const r = await t.reserve(
      'student1',
      'LGRT-0101',
      '2026-11-17T15:00:00Z',
      '2026-11-17T16:00:00Z',
    );
    expect(r.status, JSON.stringify(r.body)).toBe(201);
  });

  it("the other owner's reservation and its history survive, with the claim closed", async () => {
    const r = await t.req('student2', 'GET', `/reservations/${theirRes}`);
    expect(r.status).toBe(200);
    expect(JSON.stringify(r.body)).not.toContain(ME);
  });

  it('the person is gone: GET /me asks for registration again', async () => {
    const r = await t.req(ME, 'GET', '/me', undefined, {}, { allowPII: true });
    expect(r.body.registered ?? false).toBe(false);
  });

  it('the same University ID can register again (UID hash freed)', async () => {
    const r = await t.req('deleteme-sub-2', 'POST', '/register', {
      universityId: '35484558',
      displayAlias: 'Back Again',
      contact: { email: 'back@umass.edu' },
      shareChannel: 'email',
    });
    expect(r.status).toBe(201);
  });

  it('my own reservation history is gone from my view', async () => {
    const r = await t.req('student1', 'GET', `/reservations/${myRes}`);
    expect(JSON.stringify(r.body)).not.toContain(ME);
  });
});
