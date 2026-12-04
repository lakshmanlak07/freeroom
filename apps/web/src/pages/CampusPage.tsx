/**
 * FreeRoom Global: "Find your campus" (first run of the multi-campus app) and the
 * "Bring FreeRoom to my campus" waitlist. Privacy: a typed email address is cut down to its
 * domain on this device; the full address is never sent anywhere.
 */
import { emailDomainOf } from '@freeroom/domain';
import { CheckCircle2, DoorOpen, Eye, GraduationCap, Search } from 'lucide-react';
import { useEffect, useId, useMemo, useState, type FormEvent } from 'react';
import { Button, inputClass } from '@/components/ui/button';
import { useConfig } from '@/config';
import { chooseCampus, chosenCampus } from '@/lib/tenant';
import { cn } from '@/lib/utils';
import { BrandPanel } from './LoginPage';

interface Campus {
  tenant: string;
  name: string;
  shortName: string;
  status: 'LIVE' | 'PREVIEW' | 'SUSPENDED';
}

const DOMAIN = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/;

/** What the user typed → an email domain, if it looks like one (never the full address). */
export function toDomain(text: string): string | null {
  const t = text.trim().toLowerCase();
  if (t.includes('@')) return emailDomainOf(t);
  return DOMAIN.test(t) ? t : null;
}

export function matchCampuses(campuses: readonly Campus[], text: string): Campus[] {
  const t = text.trim().toLowerCase();
  if (!t) return [...campuses];
  return campuses.filter(
    (c) => c.name.toLowerCase().includes(t) || c.shortName.toLowerCase().includes(t),
  );
}

export function CampusPage() {
  const { apiUrl } = useConfig();
  const base = apiUrl.replace(/\/$/, '');
  const [campuses, setCampuses] = useState<Campus[]>([]);
  const [text, setText] = useState('');
  const [found, setFound] = useState<Campus | null>(null);
  const [state, setState] = useState<'idle' | 'looking' | 'notFound' | 'error'>('idle');
  const current = chosenCampus();
  const inputId = useId();

  useEffect(() => {
    let alive = true;
    fetch(`${base}/campuses`)
      .then((r) => (r.ok ? (r.json() as Promise<{ items: Campus[] }>) : { items: [] }))
      .then((b) => alive && setCampuses(b.items))
      .catch(() => alive && setState('error'));
    return () => {
      alive = false;
    };
  }, [base]);

  const domain = toDomain(text);
  const matches = useMemo(
    () => (found ? [found] : domain ? [] : matchCampuses(campuses, text)),
    [campuses, text, domain, found],
  );

  const lookUp = async (e?: FormEvent) => {
    e?.preventDefault();
    setFound(null);
    if (!domain) {
      setState(matches.length ? 'idle' : 'notFound');
      return;
    }
    setState('looking');
    try {
      const r = await fetch(`${base}/discover?domain=${encodeURIComponent(domain)}`);
      if (r.ok) {
        const c = (await r.json()) as Campus;
        setFound(c);
        setState('idle');
      } else setState(r.status === 404 ? 'notFound' : 'error');
    } catch {
      setState('error');
    }
  };

  const pick = (id: string) => {
    chooseCampus(id);
    window.location.assign('/'); // reload: the campus (time zone, map, data) is fixed per load
  };

  return (
    <div className="grid min-h-dvh md:grid-cols-[1.1fr_1fr]">
      <BrandPanel footer="One app for every campus">
        <h1 className="text-4xl leading-tight font-bold md:text-5xl">Find your campus.</h1>
        <p className="mt-4 text-lg text-white/90">
          FreeRoom shows every free classroom at your university, from its own class schedule.
        </p>
      </BrandPanel>

      <main className="flex items-center justify-center bg-surface p-6">
        <div className="w-full max-w-sm">
          <h2 className="text-2xl font-bold">Which university?</h2>
          <form onSubmit={(e) => void lookUp(e)} className="mt-6 space-y-3" role="search">
            <label htmlFor={inputId} className="block text-sm font-semibold">
              Your university email domain or name
            </label>
            <div className="flex gap-2">
              <input
                id={inputId}
                className={inputClass}
                value={text}
                onChange={(e) => {
                  setText(e.target.value);
                  setFound(null);
                  setState('idle');
                }}
                placeholder="umass.edu or UMass Amherst"
                autoComplete="off"
                autoCapitalize="none"
                inputMode="email"
              />
              <Button type="submit" aria-label="Look up" disabled={state === 'looking'}>
                <Search className="size-4" aria-hidden />
              </Button>
            </div>
            {text.includes('@') && (
              <p className="text-xs text-muted">
                Only the part after @ is used. Your email address isn’t sent.
              </p>
            )}
          </form>

          {state === 'error' && (
            <p role="alert" className="mt-4 text-sm text-red-700">
              Can’t reach FreeRoom right now. Check your connection and try again.
            </p>
          )}

          {matches.length > 0 && state !== 'notFound' && (
            <ul className="mt-6 space-y-2" aria-label="Campuses">
              {matches.map((c) => (
                <li key={c.tenant}>
                  <button
                    type="button"
                    onClick={() => pick(c.tenant)}
                    className={cn(
                      'flex min-h-14 w-full items-center gap-3 rounded-2xl border border-line bg-surface px-4 py-3 text-left shadow-card hover:bg-cream',
                      current === c.tenant && 'border-brown',
                    )}
                  >
                    <GraduationCap className="size-6 shrink-0 text-brown-ink" aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">{c.name}</span>
                      <span className="mt-0.5 flex items-center gap-1 text-xs text-muted">
                        {c.status === 'LIVE' ? (
                          <>
                            <DoorOpen className="size-3.5" aria-hidden /> Reservations open
                          </>
                        ) : (
                          <>
                            <Eye className="size-3.5" aria-hidden /> Browse only for now
                          </>
                        )}
                      </span>
                    </span>
                    {current === c.tenant && (
                      <CheckCircle2 className="size-5 text-brown-ink" aria-label="Current campus" />
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}

          {state === 'notFound' && <Waitlist base={base} domain={domain} name={text} />}
        </div>
      </main>
    </div>
  );
}

function Waitlist({ base, domain, name }: { base: string; domain: string | null; name: string }) {
  const [emailDomain, setEmailDomain] = useState(domain ?? '');
  const [campusName, setCampusName] = useState(domain ? '' : name.trim());
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const domainId = useId();
  const nameId = useId();

  const send = async (e: FormEvent) => {
    e.preventDefault();
    const d = toDomain(emailDomain);
    if (!d || campusName.trim().length < 2) return setState('error');
    setState('sending');
    try {
      const r = await fetch(`${base}/campus-requests`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ emailDomain: d, campusName: campusName.trim() }),
      });
      setState(r.ok ? 'sent' : 'error');
    } catch {
      setState('error');
    }
  };

  if (state === 'sent') {
    return (
      <section role="status" className="mt-6 rounded-2xl bg-cream p-5">
        <h3 className="font-bold text-brown-ink">Thanks, we’ve counted your vote.</h3>
        <p className="mt-1 text-sm text-espresso">
          The more students ask, the sooner we come to your campus.
        </p>
      </section>
    );
  }

  return (
    <section aria-labelledby="wait-h" className="mt-6 rounded-2xl border border-line p-5">
      <h3 id="wait-h" className="font-bold">
        FreeRoom isn’t at your campus yet
      </h3>
      <p className="mt-1 text-sm text-muted">
        Ask for it. We use the count to pick where to go next.
      </p>
      <form onSubmit={(e) => void send(e)} className="mt-4 space-y-3">
        <div>
          <label htmlFor={domainId} className="block text-sm font-semibold">
            University email domain
          </label>
          <input
            id={domainId}
            className={cn(inputClass, 'mt-1')}
            value={emailDomain}
            onChange={(e) => setEmailDomain(e.target.value)}
            placeholder="university.edu"
            autoCapitalize="none"
            required
          />
        </div>
        <div>
          <label htmlFor={nameId} className="block text-sm font-semibold">
            University name
          </label>
          <input
            id={nameId}
            className={cn(inputClass, 'mt-1')}
            value={campusName}
            onChange={(e) => setCampusName(e.target.value)}
            required
            minLength={2}
            maxLength={120}
          />
        </div>
        {state === 'error' && (
          <p role="alert" className="text-sm text-red-700">
            Check the domain (like university.edu) and the name, then try again.
          </p>
        )}
        <Button type="submit" className="w-full" disabled={state === 'sending'}>
          Bring FreeRoom to my campus
        </Button>
      </form>
    </section>
  );
}
