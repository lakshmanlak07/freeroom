/**
 * /door/:roomId — a full-screen sign for a tablet by the door: free or busy, until when, what is
 * next, and a QR to book or check in. /poster/:roomId — the same QR on a printable page.
 * Both are public and show no names: a reservation is only ever "Reserved" here (BR-5).
 */
import { campusDayStart } from '@freeroom/domain';
import { useQuery } from '@tanstack/react-query';
import { BookOpen, Lock } from 'lucide-react';
import { useParams } from 'react-router';
import { useAuth } from '@/auth/AuthProvider';
import { QrSvg } from '@/components/invites/Ticket';
import { Button } from '@/components/ui/button';
import { addDays, campusDay, fmtRange, fmtTime, useNow } from '@/lib/time';
import { cn } from '@/lib/utils';

const roomUrl = (roomId: string) =>
  `${window.location.origin}/rooms/${encodeURIComponent(roomId)}?checkin=1`;

function useRoom(roomId: string) {
  const { api } = useAuth();
  return useQuery({ queryKey: ['room', roomId], queryFn: () => api.room(roomId) });
}

export default function DoorPage() {
  const { roomId = '' } = useParams();
  const { api } = useAuth();
  const now = useNow(10_000);
  const day = campusDay(now);
  const room = useRoom(roomId);
  const schedule = useQuery({
    queryKey: ['schedule', roomId, day],
    queryFn: () =>
      api.schedule(
        roomId,
        campusDayStart(day).toISOString(),
        campusDayStart(addDays(day, 1)).toISOString(),
      ),
    refetchInterval: 10_000, // real-time = polling (CLAUDE.md)
  });
  const items = (schedule.data?.items ?? []).filter((x) => Date.parse(x.end) > now.getTime());
  const current = items.find((x) => Date.parse(x.start) <= now.getTime());
  const upcoming = items.filter((x) => x !== current).slice(0, 3);
  const label = (x: (typeof items)[number]) => (x.kind === 'class' ? x.name : 'Reserved');

  return (
    <main
      className={cn(
        'flex min-h-dvh flex-col gap-8 p-8 text-white md:p-14',
        !current ? 'bg-free-ink' : current.kind === 'class' ? 'bg-plum' : 'bg-slate',
      )}
    >
      <header>
        <h1 className="text-4xl font-bold md:text-6xl">{room.data?.name ?? ' '}</h1>
        <p className="text-xl text-white/90 md:text-2xl">{room.data?.buildingName}</p>
      </header>

      <section aria-live="polite" className="flex-1">
        {schedule.isLoading ? null : schedule.isError ? (
          <p className="text-3xl font-semibold">Schedule unavailable</p>
        ) : (
          <>
            {/* Color is never the only signal: icon + words (CLAUDE.md) */}
            <p className="flex items-center gap-4 text-6xl font-extrabold md:text-8xl">
              {current &&
                (current.kind === 'class' ? (
                  <BookOpen className="size-16 md:size-24" aria-hidden />
                ) : (
                  <Lock className="size-16 md:size-24" aria-hidden />
                ))}
              {!current ? 'Free' : current.kind === 'class' ? 'Class' : 'Reserved'}
            </p>
            <p className="mt-3 text-2xl tabular md:text-4xl">
              {current
                ? `${label(current)} · until ${fmtTime(current.end)}`
                : upcoming[0]
                  ? `until ${fmtTime(upcoming[0].start)}`
                  : 'for the rest of the day'}
            </p>
          </>
        )}
      </section>

      <footer className="flex flex-wrap items-end justify-between gap-6">
        <div>
          <h2 className="text-lg font-semibold text-white/90">Next</h2>
          {upcoming.length ? (
            <ul className="mt-1 space-y-1 text-xl tabular md:text-2xl">
              {upcoming.map((x) => (
                <li key={`${x.kind}-${x.start}`}>
                  {fmtRange(x.start, x.end)} · {label(x)}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-1 text-xl">Nothing else today</p>
          )}
        </div>
        <div className="flex items-center gap-4">
          <p className="max-w-40 text-right text-lg font-semibold">Scan to book or check in</p>
          <QrSvg text={roomUrl(roomId)} size={144} label="QR code: open this room in FreeRoom" />
        </div>
      </footer>
    </main>
  );
}

export function PosterPage() {
  const { roomId = '' } = useParams();
  const room = useRoom(roomId);
  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col items-center justify-center gap-6 bg-white p-8 text-center text-black">
      <p className="text-2xl font-bold">FreeRoom</p>
      <h1 className="text-5xl font-extrabold">{room.data?.name ?? ' '}</h1>
      <p className="text-2xl">{room.data?.buildingName}</p>
      <QrSvg text={roomUrl(roomId)} size={320} label="QR code: open this room in FreeRoom" />
      <p className="text-2xl font-semibold">
        Scan to see if this room is free, book it, or check in
      </p>
      <Button className="print:hidden" onClick={() => window.print()}>
        Print
      </Button>
    </main>
  );
}
