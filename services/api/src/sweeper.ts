/**
 * BR-6 backstop: every minute (EventBridge Scheduler), release unconfirmed reservations at cutoff
 * (UNCONFIRMED) and expire PENDING claims at cutoff. Due items come from the sparse GSI4 index.
 * Idempotent: each write is conditional, so re-runs and overlapping runs are no-ops.
 */
import { shouldAutoRelease } from '@freeroom/domain';
import { expireClaim, listDueClaims, listReservationClaims } from './data/claims';
import type { Db } from './data/db';
import { getReservation, listDueUnconfirmed, releaseUnconfirmed } from './data/reservations';
import { listTenants } from './data/tenants';
import { withTenant } from './tenantContext';

export async function sweep(db: Db, now: Date, opts: { reservationId?: string } = {}) {
  const nowIso = now.toISOString();
  const reservations = opts.reservationId
    ? [await getReservation(db, opts.reservationId)].filter((r) => r !== null)
    : await listDueUnconfirmed(db, now);
  const claims = opts.reservationId
    ? await listReservationClaims(db, opts.reservationId)
    : await listDueClaims(db, now);

  // Audit H2: each item is isolated, so one poison record can't block every later release/expiry.
  let released = 0;
  let expired = 0;
  const errors: string[] = [];
  for (const r of reservations) {
    try {
      if (
        shouldAutoRelease({ status: r.status, start: new Date(r.start) }, now) &&
        (await releaseUnconfirmed(db, r, now))
      ) {
        released++;
      }
    } catch (e) {
      errors.push(`reservation ${r.id}: ${(e as Error).name}`);
    }
  }
  for (const c of claims) {
    try {
      if (c.status === 'PENDING' && c.expiresAt <= nowIso && (await expireClaim(db, c, now)))
        expired++;
    } catch (e) {
      errors.push(`claim ${c.claimId}: ${(e as Error).name}`);
    }
  }
  return { released, expired, failed: errors.length, errors };
}

/**
 * FreeRoom Global: sweep every tenant (the GSI4 sweep partitions are per tenant). One tenant's
 * failure never blocks the others; SUSPENDED tenants are still swept so their holds expire.
 */
export async function sweepAllTenants(db: Db, now: Date) {
  const total = { released: 0, expired: 0, failed: 0, errors: [] as string[] };
  for (const t of await listTenants(db)) {
    try {
      const r = await withTenant(t.id, () => sweep(db, now), t.timeZone);
      total.released += r.released;
      total.expired += r.expired;
      total.failed += r.failed;
      total.errors.push(...r.errors.map((e) => `${t.id}: ${e}`));
    } catch (e) {
      total.failed++;
      total.errors.push(`${t.id}: ${(e as Error).name}`);
    }
  }
  return total;
}
