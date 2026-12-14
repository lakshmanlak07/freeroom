/**
 * Local reminders for the native app (no server push needed):
 *  - "Confirm your reservation" 30 min before the confirm window closes (BR-6 cutoff = start − 4h),
 *  - "Your room starts in 10 minutes".
 * plan() is pure (tested); sync() replaces all scheduled FreeRoom reminders with the plan, so a
 * cancelled or released reservation never leaves a stale reminder behind.
 */
import { cutoffAt } from '@freeroom/domain';
import { isNative } from './native';

export interface ReminderSource {
  id: string;
  roomName: string;
  start: string;
  status: string;
}

export interface Reminder {
  id: number;
  title: string;
  body: string;
  at: Date;
}

const MIN = 60_000;

/** Stable positive 31-bit id per (reservation, kind): Android notification ids are ints. */
export function reminderId(resId: string, kind: 'confirm' | 'start'): number {
  let h = kind === 'confirm' ? 7 : 13;
  for (const ch of resId) h = (Math.imul(h, 31) + ch.charCodeAt(0)) | 0;
  return h & 0x7fffffff || 1;
}

export function planReminders(items: readonly ReminderSource[], now: Date): Reminder[] {
  const out: Reminder[] = [];
  for (const r of items) {
    const start = new Date(r.start);
    if (r.status === 'PENDING_CONFIRMATION') {
      const at = new Date(cutoffAt(start).getTime() - 30 * MIN);
      if (at > now) {
        out.push({
          id: reminderId(r.id, 'confirm'),
          title: 'Confirm your room',
          body: `${r.roomName}: confirm in the next 30 minutes or it’s released.`,
          at,
        });
      }
    }
    if (r.status === 'CONFIRMED' || r.status === 'PENDING_CONFIRMATION') {
      const at = new Date(start.getTime() - 10 * MIN);
      if (at > now) {
        out.push({
          id: reminderId(r.id, 'start'),
          title: 'Your room starts in 10 minutes',
          body: r.roomName,
          at,
        });
      }
    }
  }
  return out;
}

let asked = false;

export async function syncReminders(items: readonly ReminderSource[], now = new Date()) {
  if (!isNative()) return;
  const { LocalNotifications } = await import('@capacitor/local-notifications');
  if (!asked) {
    asked = true;
    const perm = await LocalNotifications.checkPermissions();
    if (perm.display === 'prompt') await LocalNotifications.requestPermissions();
  }
  if ((await LocalNotifications.checkPermissions()).display !== 'granted') return;
  const pending = await LocalNotifications.getPending();
  if (pending.notifications.length) {
    await LocalNotifications.cancel({
      notifications: pending.notifications.map((n) => ({ id: n.id })),
    });
  }
  const plan = planReminders(items, now);
  if (plan.length) {
    await LocalNotifications.schedule({
      notifications: plan.map((r) => ({
        id: r.id,
        title: r.title,
        body: r.body,
        schedule: { at: r.at },
      })),
    });
  }
}
