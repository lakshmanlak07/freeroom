import { describe, expect, it } from 'vitest';
import { planReminders, reminderId } from './reminders';

const NOW = new Date('2026-12-04T12:00:00Z');
const r = (id: string, start: string, status: string) => ({
  id,
  roomName: 'LGRT 0101',
  start,
  status,
});

describe('native reminders', () => {
  it('pending: confirm reminder 30 min before the 4h cutoff, plus a start reminder', () => {
    const plan = planReminders([r('a', '2026-12-04T20:00:00Z', 'PENDING_CONFIRMATION')], NOW);
    expect(plan.map((p) => [p.title, p.at.toISOString()])).toEqual([
      ['Confirm your room', '2026-12-04T15:30:00.000Z'],
      ['Your room starts in 10 minutes', '2026-12-04T19:50:00.000Z'],
    ]);
  });
  it('confirmed: only the start reminder', () => {
    const plan = planReminders([r('b', '2026-12-04T20:00:00Z', 'CONFIRMED')], NOW);
    expect(plan.map((p) => p.title)).toEqual(['Your room starts in 10 minutes']);
  });
  it('nothing for past times or ended/cancelled reservations', () => {
    expect(planReminders([r('c', '2026-12-04T12:05:00Z', 'CONFIRMED')], NOW)).toEqual([]);
    expect(planReminders([r('d', '2026-12-05T20:00:00Z', 'CANCELLED')], NOW)).toEqual([]);
  });
  it('ids are stable, distinct per kind, and positive 31-bit ints (Android)', () => {
    const a = reminderId('res-1', 'confirm');
    expect(a).toBe(reminderId('res-1', 'confirm'));
    expect(a).not.toBe(reminderId('res-1', 'start'));
    expect(a).toBeGreaterThan(0);
    expect(a).toBeLessThanOrEqual(0x7fffffff);
  });
});
