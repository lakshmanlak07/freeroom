/**
 * Favourite rooms. Kept on this device only (localStorage, one list per campus): nothing about
 * what a person likes is sent to the server.
 */
import { Star } from 'lucide-react';
import { useSyncExternalStore } from 'react';
import { chosenCampus } from '@/lib/tenant';
import { cn } from '@/lib/utils';

const key = () => `freeroom.fav.${chosenCampus() ?? 'default'}`;
const listeners = new Set<() => void>();
let cached: { key: string; raw: string | null; ids: string[] } | null = null;

/** Stable snapshot: the same array until the stored string changes. */
function snapshot(): string[] {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(key());
  } catch {
    // storage blocked: favourites last for this page load only
    return cached?.ids ?? (cached = { key: key(), raw: null, ids: [] }).ids;
  }
  if (cached && cached.key === key() && cached.raw === raw) return cached.ids;
  let ids: string[] = [];
  try {
    const v: unknown = JSON.parse(raw ?? '[]');
    if (Array.isArray(v)) ids = v.filter((x): x is string => typeof x === 'string');
  } catch {
    // corrupt value: start empty
  }
  cached = { key: key(), raw, ids };
  return ids;
}

export function toggleFavourite(roomId: string) {
  const ids = snapshot();
  const next = ids.includes(roomId) ? ids.filter((x) => x !== roomId) : [...ids, roomId];
  try {
    localStorage.setItem(key(), JSON.stringify(next));
    cached = null;
  } catch {
    cached = { key: key(), raw: null, ids: next };
  }
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  window.addEventListener('storage', l); // other tabs
  return () => {
    listeners.delete(l);
    window.removeEventListener('storage', l);
  };
};

export const useFavourites = () => useSyncExternalStore(subscribe, snapshot);

export function FavouriteButton({
  roomId,
  roomName,
  className,
}: {
  roomId: string;
  roomName: string;
  className?: string;
}) {
  const on = useFavourites().includes(roomId);
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={`${on ? 'Remove' : 'Add'} ${roomName} ${on ? 'from' : 'to'} favourites`}
      onClick={() => toggleFavourite(roomId)}
      className={cn(
        'relative z-10 grid size-11 shrink-0 place-items-center rounded-full md:size-9',
        className,
      )}
    >
      <Star className={cn('size-5', on ? 'fill-gold text-gold' : 'text-tan')} aria-hidden />
    </button>
  );
}
