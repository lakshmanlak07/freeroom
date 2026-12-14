/**
 * Native app glue, mounted once inside the signed-in shell (renders nothing):
 *  - keeps local reminders in step with my upcoming reservations,
 *  - opens invite/universal links (https://…/i/:token) inside the app.
 * Everything is a no-op in the browser.
 */
import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useNavigate } from 'react-router';
import { useAuth } from '@/auth/AuthProvider';
import { isNative } from '@/lib/native';
import { syncReminders } from '@/lib/reminders';

/** Only same-app paths are followed from a link (never an arbitrary URL). */
export function appPathFromUrl(url: string): string | null {
  try {
    const u = new URL(url);
    const path = u.pathname + u.search;
    return /^\/(i\/[A-Za-z0-9_-]{16,64}|rooms\/[\w-]+|me|notifications)(\?.*)?$/.test(path)
      ? path
      : null;
  } catch {
    return null;
  }
}

export function NativeBridge() {
  const { api, me } = useAuth();
  const navigate = useNavigate();
  const native = isNative();

  const mine = useQuery({
    queryKey: ['myReservations', 'upcoming'],
    queryFn: () => api.myReservations('upcoming'),
    enabled: native && !!me,
    refetchInterval: 5 * 60_000,
  });

  useEffect(() => {
    if (!native || !mine.data) return;
    void syncReminders(
      mine.data.reservations
        .filter((r) => r.role !== 'attendee')
        .map((r) => ({
          id: r.id,
          roomName: r.roomId.replace('-', ' '),
          start: r.start,
          status: r.status,
        })),
    ).catch(() => undefined);
  }, [native, mine.data]);

  useEffect(() => {
    if (!native) return;
    let remove: (() => void) | undefined;
    void import('@capacitor/app').then(({ App }) =>
      App.addListener('appUrlOpen', ({ url }) => {
        const path = appPathFromUrl(url);
        if (path) navigate(path);
      }).then((h) => {
        remove = () => void h.remove();
      }),
    );
    return () => remove?.();
  }, [native, navigate]);

  return null;
}
