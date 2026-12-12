import { DEFAULT_ROLE_LIMITS, campusDayStart, canCheckIn, overlaps } from '@freeroom/domain';
import type { ReservationItem, RoomReportKind, RoomStatus } from '@freeroom/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Bell,
  BookOpen,
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  Clock,
  DoorClosed,
  DoorOpen,
  Footprints,
  List,
  Rows3,
  Star,
  TriangleAlert,
  UserRound,
  Users,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { ApiError } from '@/api/client';
import { useAuth } from '@/auth/AuthProvider';
import { ClaimDialog } from '@/components/ClaimDialog';
import { EmptyState, Skeleton } from '@/components/EmptyState';
import { EquipmentList, ROOM_TYPES } from '@/components/Equipment';
import { FavouriteButton } from '@/components/FavouriteButton';
import { ReserveSheet } from '@/components/ReserveSheet';
import { useToast } from '@/components/Toast';
import { StatusChip } from '@/components/StatusChip';
import { TextView, Timeline } from '@/components/Timeline';
import type { ScheduleItem } from '@/components/TimelineBlock';
import { Button, inputClass } from '@/components/ui/button';
import {
  addDays,
  campusDay,
  campusLocalToUtc,
  fmtDay,
  fmtDuration,
  isDay,
  useNow,
} from '@/lib/time';
import { shareLink } from '@/lib/native';
import { cn } from '@/lib/utils';
import { useFeature } from '@/config';
import { useCanReserve } from '@/lib/tenant';

const SLOT = 15 * 60_000;
const VIEW_KEY = 'freeroom.timelineView';
const readView = () => {
  try {
    return localStorage.getItem(VIEW_KEY) === 'text' ? 'text' : 'timeline';
  } catch {
    return 'timeline';
  }
};

function liveStatus(
  items: ScheduleItem[],
  now: Date,
  dayEnd: Date,
): { status: RoomStatus; freeUntil: string | null } {
  const at = { start: now, end: new Date(now.getTime() + 1) };
  const iv = (x: ScheduleItem) => ({ start: new Date(x.start), end: new Date(x.end) });
  if (items.some((x) => x.kind === 'class' && overlaps(iv(x), at)))
    return { status: 'CLASS_IN_PROGRESS', freeUntil: null };
  const res = items.find((x) => x.kind === 'reservation' && overlaps(iv(x), at));
  if (res?.kind === 'reservation')
    return { status: res.claimable ? 'RESERVED_CLAIMABLE' : 'RESERVED', freeUntil: null };
  const next = items
    .map((x) => Date.parse(x.start))
    .filter((s) => s > now.getTime())
    .sort((a, b) => a - b)[0];
  return {
    status: 'FREE',
    freeUntil: new Date(Math.min(next ?? Infinity, dayEnd.getTime())).toISOString(),
  };
}

const REPORTS: Record<RoomReportKind, { ask: string; seen: (n: number) => string }> = {
  OCCUPIED: {
    ask: 'Someone’s in here',
    seen: (n) => `${n} ${n === 1 ? 'person says' : 'people say'} someone is using this room`,
  },
  LOCKED: {
    ask: 'Door is locked',
    seen: (n) => `${n} ${n === 1 ? 'person says' : 'people say'} the door is locked`,
  },
  BROKEN: {
    ask: 'Something’s broken',
    seen: (n) => `${n} ${n === 1 ? 'report' : 'reports'} of broken equipment this week`,
  },
  DIRTY: {
    ask: 'Needs cleaning',
    seen: (n) => `${n} ${n === 1 ? 'report' : 'reports'} that it needs cleaning`,
  },
};

/** "Is it really free?" Anonymous reports from people at the door: counts only, no names. */
function RoomReports({ roomId }: { roomId: string }) {
  const { api } = useAuth();
  const qc = useQueryClient();
  const reports = useQuery({
    queryKey: ['roomReports', roomId],
    queryFn: () => api.roomReports(roomId),
    refetchInterval: 60_000,
  });
  const send = useMutation({
    mutationFn: (kind: RoomReportKind) => api.reportRoom(roomId, kind),
    onSettled: () => void qc.invalidateQueries({ queryKey: ['roomReports', roomId] }),
  });
  const seen = reports.data?.reports ?? [];
  return (
    <section
      aria-labelledby="reports-h"
      className="space-y-3 rounded-2xl border border-line bg-surface p-4 shadow-card"
    >
      <h2 id="reports-h" className="font-semibold">
        Not what you expected?
      </h2>
      {!!seen.length && (
        <ul className="space-y-1 text-sm text-amber-ink" aria-live="polite">
          {seen.map((r) => (
            <li key={r.kind} className="flex items-center gap-1.5">
              <TriangleAlert className="size-4 shrink-0" aria-hidden />
              {REPORTS[r.kind].seen(r.count)}
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        {(Object.keys(REPORTS) as RoomReportKind[]).map((kind) => (
          <Button
            key={kind}
            size="sm"
            variant="outline"
            disabled={send.isPending}
            onClick={() => send.mutate(kind)}
          >
            {REPORTS[kind].ask}
          </Button>
        ))}
      </div>
      <p className="text-xs text-muted" role="status">
        {send.isSuccess
          ? 'Thanks. Others will see this.'
          : send.isError
            ? send.error instanceof ApiError && send.error.code === 'RATE_LIMITED'
              ? 'You already reported this. Thanks!'
              : 'Couldn’t send that. Try again.'
            : 'Reports are anonymous. Only the totals are shown.'}
      </p>
    </section>
  );
}

/** Room alerts: watch this room for 24 hours; a notification arrives when a booking frees time. */
function WatchButton({ roomId }: { roomId: string }) {
  const { api } = useAuth();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['follow', roomId], queryFn: () => api.roomFollow(roomId) });
  const set = useMutation({
    mutationFn: (on: boolean) => api.setRoomFollow(roomId, on),
    onSuccess: (d) => qc.setQueryData(['follow', roomId], d),
  });
  const on = !!q.data?.following;
  return (
    <>
      <button
        type="button"
        aria-disabled={!q.data || set.isPending}
        className="inline-flex min-h-11 items-center gap-1 font-semibold text-brown-ink underline md:min-h-8"
        title="For the next 24 hours, get a notification when a booking here is cancelled or ends early"
        onClick={() => q.data && !set.isPending && set.mutate(!on)}
      >
        <Bell className={cn('size-4', on && 'fill-gold')} aria-hidden />
        {on ? 'Stop watching this room' : 'Tell me when it’s free'}
      </button>
      {set.isError && (
        <span role="alert" className="text-amber-ink">
          Couldn’t save that
        </span>
      )}
    </>
  );
}

/** The door QR lands here: if I hold this room now (or in 10 minutes), offer one-tap check-in. */
function CheckInBanner({ roomId, now }: { roomId: string; now: Date }) {
  const { api } = useAuth();
  const qc = useQueryClient();
  const mine = useQuery({
    queryKey: ['myReservations', 'upcoming'],
    queryFn: () => api.myReservations('upcoming'),
  });
  const r = mine.data?.reservations.find(
    (x) =>
      x.roomId === roomId &&
      canCheckIn(
        {
          status: x.status,
          start: new Date(x.start),
          end: new Date(x.end),
          checkedInAt: x.checkedInAt ?? null,
        },
        now,
      ).ok,
  );
  const checkIn = useMutation({
    mutationFn: (id: string) => api.checkIn(id),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['myReservations'] }),
  });
  if (!r) return null;
  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-free bg-free-50 p-4 text-free-ink"
    >
      <p className="font-semibold">You have this room. Check in so it isn’t released.</p>
      <Button onClick={() => checkIn.mutate(r.id)} disabled={checkIn.isPending}>
        <DoorOpen className="size-4" aria-hidden /> Check in
      </Button>
      {checkIn.isError && (
        <p role="alert" className="w-full text-sm text-amber-ink">
          Couldn’t check in. Try again from My Reservations.
        </p>
      )}
    </div>
  );
}

export function RoomPage() {
  const { roomId = '' } = useParams();
  const directions = useFeature('directions');
  const checkInOn = useFeature('checkIn');
  const reportsOn = useFeature('reports');
  const alertsOn = useFeature('alerts');
  const canReserve = useCanReserve(); // BR-12: browse-only on PREVIEW campuses
  const { api, me } = useAuth();
  const qc = useQueryClient();
  const [sp, setSp] = useSearchParams();
  const now = useNow(30_000);
  const today = campusDay(now);
  const day = isDay(sp.get('date')) ? sp.get('date')! : today;
  const [view, setView] = useState<'timeline' | 'text'>(readView);
  // "Rebook here" (BR-9 alternatives) links here with ?start=&end= to open the sheet prefilled.
  const [range, setRange] = useState<{ start: Date; end: Date } | null>(() => {
    const st = sp.get('start');
    const en = sp.get('end');
    return st && en && !Number.isNaN(Date.parse(st)) && !Number.isNaN(Date.parse(en))
      ? { start: new Date(st), end: new Date(en) }
      : null;
  });
  const [claim, setClaim] = useState<ReservationItem | null>(null);

  const room = useQuery({ queryKey: ['room', roomId], queryFn: () => api.room(roomId) });
  const toast = useToast();
  /** Live room card (backlog 25): the public door page, which shows the live status. */
  const share = async () => {
    const url = `${window.location.origin}/door/${encodeURIComponent(roomId)}`;
    try {
      if (await shareLink(room.data?.name ?? roomId, url)) return;
      await navigator.clipboard.writeText(url);
      toast({ tone: 'success', title: 'Link copied', body: 'It opens the room’s live status.' });
    } catch {
      // share sheet closed, or no clipboard permission: nothing to do
    }
  };
  const from = campusDayStart(day);
  const to = campusDayStart(addDays(day, 1));
  const schedule = useQuery({
    queryKey: ['schedule', roomId, day],
    queryFn: () => api.schedule(roomId, from.toISOString(), to.toISOString()),
    refetchInterval: 10_000, // real-time = polling (CLAUDE.md)
  });
  const items = schedule.data?.items ?? [];
  const refetch = () => {
    void qc.invalidateQueries({ queryKey: ['schedule', roomId] });
    void qc.invalidateQueries({ queryKey: ['rooms'] });
    void qc.invalidateQueries({ queryKey: ['myReservations'] });
  };
  const maxMinutes = DEFAULT_ROLE_LIMITS[me?.role ?? 'STUDENT'].maxDurationMinutes;

  const setDay = (d: string) => setSp(d === today ? {} : { date: d }, { replace: true });
  const switchView = (v: 'timeline' | 'text') => {
    setView(v);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {
      // per-viewer preference only
    }
  };

  /** Keyboard path: first free hour from now (or 07:00) on this day. */
  const reserveNext = () => {
    const dayStart = campusLocalToUtc(`${day}T07:00`).getTime();
    const dayEnd = campusLocalToUtc(`${day}T23:00`).getTime();
    const busy = items.map((x) => [Date.parse(x.start), Date.parse(x.end)] as const);
    for (
      let t = Math.max(dayStart, Math.ceil(now.getTime() / SLOT) * SLOT);
      t < dayEnd;
      t += SLOT
    ) {
      if (busy.some(([s, e]) => s < t + SLOT && t < e)) continue;
      let end = t + SLOT;
      while (
        end < Math.min(dayEnd, t + 4 * SLOT) &&
        !busy.some(([s, e]) => s < end + SLOT && end < e)
      )
        end += SLOT;
      setRange({ start: new Date(t), end: new Date(end) });
      return;
    }
    // Nothing left today (late evening): try the next day instead of doing nothing.
    if (day < addDays(today, 7)) {
      setDay(addDays(day, 1));
      setOpenNext(true);
    }
  };
  const [openNext, setOpenNext] = useState(false);
  useEffect(() => {
    if (!openNext || !schedule.isSuccess || schedule.isFetching) return;
    setOpenNext(false);
    reserveNext();
  }, [openNext, schedule.isSuccess, schedule.isFetching]); // eslint-disable-line react-hooks/exhaustive-deps

  // Walk-up booking (backlog 30): the door QR links here with ?checkin=1. Open the sheet on the
  // next free hour, unless one of today's bookings here is already mine (then I came to check in).
  const walkUp = sp.get('checkin') === '1' && canReserve && !!me && schedule.isSuccess;
  useEffect(() => {
    if (!walkUp) return;
    const mineNow = items.some(
      (x) => x.kind === 'reservation' && x.isMine && Date.parse(x.end) > now.getTime(),
    );
    if (day === today && !mineNow) reserveNext();
    setSp(day === today ? {} : { date: day }, { replace: true });
  }, [walkUp]); // eslint-disable-line react-hooks/exhaustive-deps

  if (room.error instanceof ApiError && room.error.status === 404) {
    return (
      <div className="p-6">
        <EmptyState
          icon={DoorClosed}
          title="Room not found"
          body="It may have been removed from the 25Live catalog."
          action={
            <Link className="font-semibold text-brown-ink underline" to="/">
              Back to search
            </Link>
          }
        />
      </div>
    );
  }

  const lastSynced = schedule.data?.staleness.lastSyncedAt;
  const staleMin = lastSynced
    ? Math.floor((now.getTime() - Date.parse(lastSynced)) / 60_000)
    : null;

  return (
    <div>
      <section className="bg-brand-gradient px-4 pt-6 pb-12 text-white md:px-8 md:pb-14">
        <Link
          to="/"
          className="inline-flex items-center gap-1 rounded-lg text-sm text-white/90 hover:text-white"
        >
          <ArrowLeft className="size-4" aria-hidden /> All rooms
        </Link>
        {room.data ? (
          <div className="mt-2 flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="text-3xl font-bold md:text-4xl">{room.data.name}</h1>
              <p className="text-white/90">{room.data.buildingName}</p>
            </div>
            <FavouriteButton
              roomId={room.data.roomId}
              roomName={room.data.name}
              className="bg-white/15 [&_svg:not(.fill-gold)]:text-white"
            />
          </div>
        ) : (
          <Skeleton className="mt-3 h-12 w-64 bg-white/20" />
        )}
      </section>

      <div className="space-y-5 px-4 py-6 md:px-8">
        {checkInOn && <CheckInBanner roomId={roomId} now={now} />}
        {room.data && (
          <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-surface p-4 shadow-card">
            {day === today && schedule.data && <StatusChip {...liveStatus(items, now, to)} />}
            <span className="inline-flex items-center gap-1 text-sm text-muted tabular">
              <Users className="size-4" aria-hidden /> {room.data.capacity} seats
              {room.data.type && ` · ${ROOM_TYPES[room.data.type]}`}
            </span>
            {day === today &&
              items.map(
                (x) =>
                  x.kind === 'reservation' &&
                  !!x.peopleHere && (
                    <span
                      key={x.id}
                      className="inline-flex items-center gap-1 text-sm text-muted tabular"
                    >
                      <UserRound className="size-4" aria-hidden /> About {x.peopleHere} here now
                    </span>
                  ),
              )}
            <EquipmentList items={room.data.equipment} labels />
            <span className="flex flex-wrap gap-3 text-sm sm:ml-auto">
              {alertsOn && me && <WatchButton roomId={roomId} />}
              <button
                type="button"
                className="min-h-11 font-semibold text-brown-ink underline md:min-h-8"
                onClick={() => void share()}
              >
                Share
              </button>
              <Link
                className="font-semibold text-brown-ink underline"
                to={`/door/${encodeURIComponent(roomId)}`}
              >
                Door display
              </Link>
              <Link
                className="font-semibold text-brown-ink underline"
                to={`/poster/${encodeURIComponent(roomId)}`}
              >
                Print poster
              </Link>
            </span>
          </div>
        )}

        {staleMin !== null && staleMin > 30 && (
          <p
            role="status"
            className="flex items-center gap-2 rounded-xl bg-amber/10 px-3 py-2 text-sm text-amber-ink"
          >
            <Clock className="size-4" aria-hidden /> Schedule last updated{' '}
            {fmtDuration(staleMin * 60_000)} ago — the server re-checks classes before booking.
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            aria-label="Previous day"
            disabled={day <= today}
            onClick={() => setDay(addDays(day, -1))}
          >
            <ChevronLeft className="size-4" />
          </Button>
          <label className="sr-only" htmlFor="day">
            Date
          </label>
          <input
            id="day"
            type="date"
            className={cn(inputClass, 'w-auto tabular')}
            min={today}
            max={addDays(today, 7)}
            value={day}
            onChange={(e) => e.target.value && setDay(e.target.value)}
          />
          <Button
            variant="outline"
            size="sm"
            aria-label="Next day"
            disabled={day >= addDays(today, 7)}
            onClick={() => setDay(addDays(day, 1))}
          >
            <ChevronRight className="size-4" />
          </Button>
          <span className="ml-1 text-sm font-medium">{fmtDay(day)}</span>
          <div className="flex w-full flex-wrap gap-2 sm:ml-auto sm:w-auto sm:flex-nowrap">
            <div
              className="flex flex-1 rounded-xl border border-line bg-surface p-0.5 sm:flex-none"
              role="group"
              aria-label="View"
            >
              {(
                [
                  ['timeline', Rows3, 'Timeline'],
                  ['text', List, 'Text view'],
                ] as const
              ).map(([v, Icon, label]) => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={view === v}
                  onClick={() => switchView(v)}
                  className={cn(
                    'inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-medium whitespace-nowrap',
                    view === v ? 'bg-brown text-white' : 'text-muted hover:bg-cream',
                  )}
                >
                  <Icon className="size-4" aria-hidden /> {label}
                </button>
              ))}
            </div>
            {directions && (
              <Link
                to={`/map?to=${encodeURIComponent(roomId)}`}
                className="inline-flex h-11 items-center gap-1.5 rounded-xl border border-line bg-surface px-3 text-sm font-semibold whitespace-nowrap text-brown-ink hover:bg-cream md:h-10"
              >
                <Footprints className="size-4" aria-hidden /> Get me there
              </Link>
            )}
            {canReserve && (
              <Button onClick={reserveNext} disabled={!room.data} className="whitespace-nowrap">
                <CalendarPlus className="size-4" aria-hidden /> Reserve
                <span className="hidden sm:inline"> a time</span>
              </Button>
            )}
          </div>
        </div>

        <Legend canReserve={canReserve} />

        {schedule.isError ? (
          <EmptyState
            tone="error"
            icon={TriangleAlert}
            title="Couldn’t load the schedule"
            body={schedule.error.message}
            action={<Button onClick={() => void schedule.refetch()}>Try again</Button>}
          />
        ) : schedule.isLoading ? (
          <Skeleton className="h-36" />
        ) : view === 'timeline' ? (
          <>
            <Timeline
              day={day}
              items={items}
              now={now}
              maxMinutes={maxMinutes}
              onSelect={(start, end) => canReserve && setRange({ start, end })}
              onRequest={setClaim}
            />
            {canReserve ? (
              <p className="text-xs text-muted">
                <span className="pointer-coarse:hidden">
                  Click or drag on open space to reserve (15-minute steps). Hover or focus a block
                  for details.
                </span>
                <span className="hidden pointer-coarse:inline">
                  Tap a start time, then an end time (15-minute steps). Swipe to see the whole day;
                  tap a block for details.
                </span>
              </p>
            ) : (
              <p className="text-xs text-muted">Tap or focus a block for details.</p>
            )}
          </>
        ) : (
          <TextView
            day={day}
            items={items}
            now={now}
            onSelect={(start, end) => canReserve && setRange({ start, end })}
          />
        )}
        {reportsOn && room.data && <RoomReports roomId={roomId} />}
      </div>

      {room.data && canReserve && (
        <ReserveSheet
          room={room.data}
          day={day}
          range={range}
          items={items}
          onClose={() => {
            setRange(null);
            if (sp.has('start')) setSp(day === today ? {} : { date: day }, { replace: true });
          }}
          onChanged={refetch}
        />
      )}
      <ClaimDialog
        reservation={claim}
        roomName={room.data?.name ?? ''}
        onClose={() => setClaim(null)}
      />
    </div>
  );
}

/** BR-2: color AND pattern/icon. */
function Legend({ canReserve }: { canReserve: boolean }) {
  return (
    <ul className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-muted" aria-label="Legend">
      <li className="inline-flex items-center gap-1.5">
        <span className="stripes-class grid size-4 place-items-center rounded bg-plum text-on-accent">
          <BookOpen className="size-2.5" aria-hidden />
        </span>
        Class (25Live)
      </li>
      <li className="inline-flex items-center gap-1.5">
        <span className="grid size-4 place-items-center rounded bg-slate text-on-accent">
          <UserRound className="size-2.5" aria-hidden />
        </span>
        Reservation
      </li>
      <li className="inline-flex items-center gap-1.5">
        <span className="grid size-4 place-items-center rounded bg-slate text-gold outline-2 outline-offset-1 outline-gold">
          <Star className="size-2.5 fill-gold" aria-hidden />
        </span>
        Yours
      </li>
      <li className="inline-flex items-center gap-1.5">
        <span className="size-4 rounded border border-free bg-free-50" aria-hidden />
        {canReserve ? 'Free — click or drag to reserve' : 'Free'}
      </li>
    </ul>
  );
}
