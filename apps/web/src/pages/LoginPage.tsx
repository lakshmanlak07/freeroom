import { CalendarPlus, DoorOpen, Handshake, Search } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import { Navigate, useLocation } from 'react-router';
import { FullPageSpinner, useAuth } from '@/auth/AuthProvider';
import { Button, inputClass } from '@/components/ui/button';
import { useConfig } from '@/config';
import { useTenant } from '@/lib/tenant';
import { LegalLinks } from '@/components/LegalLinks';

const DEMO = [
  { id: 'student1', label: 'Student' },
  { id: 'faculty1', label: 'Faculty' },
  { id: 'admin1', label: 'Admin' },
] as const;

export function BrandPanel({
  children,
  footer,
}: {
  children?: React.ReactNode;
  /** Defaults to the campus name. */
  footer?: React.ReactNode;
}) {
  const tenant = useTenant();
  return (
    <section className="bg-rail relative flex flex-col justify-between gap-8 px-6 py-8 text-white md:px-12 md:py-14">
      <p className="flex items-center gap-2 text-2xl font-bold tracking-tight">
        <DoorOpen className="size-8" aria-hidden /> FreeRoom
      </p>
      <div className="max-w-md">{children}</div>
      <p className="hidden text-sm text-white/80 md:block">{footer ?? tenant.name}</p>
    </section>
  );
}

export function LoginPage() {
  const { status, mode, signIn, signInDev, signUp, confirmSignUp } = useAuth();
  const config = useConfig();
  const location = useLocation();
  // Keep the whole deep link (audit L4): rebook links carry ?start=&end=.
  const loc = (
    location.state as { from?: { pathname: string; search?: string; hash?: string } } | null
  )?.from;
  const from = loc ? `${loc.pathname}${loc.search ?? ''}${loc.hash ?? ''}` : '/';
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [devId, setDevId] = useState('');
  const [step, setStep] = useState<'signIn' | 'signUp' | 'confirm'>('signIn');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const passwordRef = useRef<HTMLInputElement>(null);

  if (status === 'ready') return <Navigate to={from} replace />;
  if (status === 'needsRegistration') return <Navigate to="/register" replace />;
  if (status === 'loading' && !busy) return <FullPageSpinner />;

  const run = (fn: () => Promise<void>) => async (e?: FormEvent) => {
    e?.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed');
    } finally {
      setBusy(false);
    }
  };

  // Demo site only: one-click sign-in for judges. /demo-logins.json is uploaded to the dev bucket
  // after deploy (never in git, never on prod); without it, fall back to typing the password.
  // It holds student and faculty only: "Demo as Admin" always asks for the password.
  const quick = async (id: string) => {
    if (mode === 'dev') return run(() => signInDev(id))();
    const email = `${id}@demo.freeroom.test`;
    setEmail(email);
    const logins = await fetch('/demo-logins.json', { cache: 'no-store' })
      .then((r) => (r.ok ? (r.json() as Promise<Record<string, string>>) : {}))
      .catch(() => ({}) as Record<string, string>);
    const pw = config.demoMode ? (logins as Record<string, string>)[id] : undefined;
    if (pw) return run(() => signIn(email, pw))();
    passwordRef.current?.focus();
  };

  return (
    <div className="grid min-h-dvh md:grid-cols-[1.1fr_1fr]">
      <BrandPanel>
        <h1 className="text-4xl leading-tight font-bold md:text-5xl">
          Google Maps for empty classrooms.
        </h1>
        <p className="mt-4 text-lg text-white/90">
          See every free room on campus right now, reserve it in two taps, and never get kicked out
          by a class.
        </p>
        <ul className="mt-8 hidden gap-3 md:grid">
          {[
            [Search, 'Find', 'Free rooms near you, filtered by size and equipment.'],
            [CalendarPlus, 'Reserve', 'Drag on the timeline. Classes always win.'],
            [Handshake, 'Claim', 'Ask the holder politely — contact shared only if they agree.'],
          ].map(([Icon, title, body]) => {
            const I = Icon as typeof Search;
            return (
              <li
                key={title as string}
                className="flex gap-3 rounded-2xl bg-white/10 p-4 backdrop-blur"
              >
                <I className="size-6 shrink-0" aria-hidden />
                <span>
                  <strong className="block">{title as string}</strong>
                  <span className="text-sm text-white/90">{body as string}</span>
                </span>
              </li>
            );
          })}
        </ul>
      </BrandPanel>

      <main className="flex items-center justify-center bg-surface p-6">
        <div className="w-full max-w-sm">
          <h2 className="text-2xl font-bold">
            {step === 'signIn'
              ? 'Sign in'
              : step === 'signUp'
                ? 'Create account'
                : 'Check your email'}
          </h2>

          {config.demoMode && step === 'signIn' && (
            <section
              aria-labelledby="demo-h"
              className="mt-6 rounded-2xl border-2 border-brown bg-cream p-5 shadow-card"
            >
              <h3 id="demo-h" className="text-lg font-bold text-brown-ink">
                Try the live demo
              </h3>
              <p className="mt-1 text-sm text-espresso">
                Find a room on the <strong>Map</strong>, reserve it on its timeline, request a held
                room, then (as Admin) open <strong>Demo</strong> to inject a class conflict.
              </p>
              <div className="mt-4 grid grid-cols-3 gap-2">
                {DEMO.map((d) => (
                  <Button key={d.id} onClick={() => void quick(d.id)} disabled={busy}>
                    Demo as {d.label}
                  </Button>
                ))}
              </div>
              {mode === 'cognito' && (
                <p className="mt-3 text-xs text-muted">
                  One click signs you in to a demo account (sample data, resets every 2 hours).
                </p>
              )}
            </section>
          )}

          {mode === 'dev' ? (
            <form className="mt-6 space-y-3" onSubmit={run(() => signInDev(devId.trim()))}>
              <p className="text-sm text-muted">
                Local development sign-in (no passwords). Use a new id to try registration.
              </p>
              <label className="block text-sm font-medium">
                Dev user id
                <input
                  className={`${inputClass} mt-1`}
                  value={devId}
                  onChange={(e) => setDevId(e.target.value)}
                  placeholder="newstudent"
                  required
                  pattern="[A-Za-z0-9_\-]{3,40}"
                />
              </label>
              <Button type="submit" className="w-full" disabled={busy}>
                Continue
              </Button>
            </form>
          ) : step === 'confirm' ? (
            <form
              className="mt-6 space-y-3"
              onSubmit={run(() => confirmSignUp(email, code.trim(), password))}
            >
              <p className="text-sm text-muted">We sent a 6-digit code to {email}.</p>
              <label className="block text-sm font-medium">
                Verification code
                <input
                  className={`${inputClass} mt-1 tabular`}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  required
                />
              </label>
              <Button type="submit" className="w-full" disabled={busy}>
                Verify and sign in
              </Button>
            </form>
          ) : (
            <form
              className="mt-6 space-y-3"
              onSubmit={run(async () => {
                if (step === 'signIn') await signIn(email.trim(), password);
                else {
                  await signUp(email.trim(), password);
                  setStep('confirm');
                }
              })}
            >
              <label className="block text-sm font-medium">
                Email
                <input
                  className={`${inputClass} mt-1`}
                  type="email"
                  autoComplete="username"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </label>
              <label className="block text-sm font-medium">
                Password
                <input
                  ref={passwordRef}
                  className={`${inputClass} mt-1`}
                  type="password"
                  autoComplete={step === 'signIn' ? 'current-password' : 'new-password'}
                  minLength={12}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </label>
              {step === 'signUp' && (
                <p className="text-xs text-muted">
                  At least 12 characters with upper, lower, number and symbol.
                </p>
              )}
              <Button type="submit" className="w-full" disabled={busy}>
                {busy ? 'Please wait…' : step === 'signIn' ? 'Sign in' : 'Create account'}
              </Button>
              <button
                type="button"
                className="w-full text-sm font-medium text-brown-ink underline-offset-2 hover:underline"
                onClick={() => setStep(step === 'signIn' ? 'signUp' : 'signIn')}
              >
                {step === 'signIn' ? 'New here? Create an account' : 'Have an account? Sign in'}
              </button>
            </form>
          )}
          {error && (
            <p
              role="alert"
              className="mt-4 rounded-xl bg-amber/10 px-3 py-2 text-sm text-amber-ink"
            >
              {error}
            </p>
          )}
          <LegalLinks className="mt-6" />
        </div>
      </main>
    </div>
  );
}
