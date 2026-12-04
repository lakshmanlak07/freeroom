/** /privacy, /terms, /support: public pages (App Store / Play listing URLs point here). */
import { ArrowLeft, LifeBuoy, Mail, Trash2 } from 'lucide-react';
import { Link } from 'react-router';
import privacy from '../../../../docs/legal/PRIVACY.md?raw';
import terms from '../../../../docs/legal/TERMS.md?raw';
import { Markdown } from '@/lib/markdown';

/** TODO(owner): a mailbox you actually read; App Review checks that support is reachable. */
export const SUPPORT_EMAIL = 'support@freeroom.app';

function Page({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh bg-surface">
      <main className="mx-auto max-w-2xl px-5 pt-[max(1.5rem,env(safe-area-inset-top))] pb-16 text-espresso">
        <Link
          to="/"
          className="mb-6 inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-brown-ink"
        >
          <ArrowLeft className="size-4" aria-hidden /> FreeRoom
        </Link>
        <article className="leading-relaxed">{children}</article>
      </main>
    </div>
  );
}

export const PrivacyPage = () => (
  <Page>
    <Markdown source={privacy} />
  </Page>
);

export const TermsPage = () => (
  <Page>
    <Markdown source={terms} />
  </Page>
);

export function SupportPage() {
  return (
    <Page>
      <h1 className="flex items-center gap-2 text-3xl font-bold">
        <LifeBuoy className="size-7" aria-hidden /> Support
      </h1>
      <p className="mt-3">
        Questions, a problem with a room, or a privacy request? Email us and a student on the
        FreeRoom team will reply, usually within two days.
      </p>
      <a
        href={`mailto:${SUPPORT_EMAIL}`}
        className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-xl bg-brown px-4 font-semibold text-white"
      >
        <Mail className="size-4" aria-hidden /> {SUPPORT_EMAIL}
      </a>
      <h2 className="mt-8 flex items-center gap-2 text-xl font-bold">
        <Trash2 className="size-5" aria-hidden /> Delete your account
      </h2>
      <p className="mt-3">
        In the app: <strong>Profile → Delete account</strong>, then type DELETE. This cancels your
        upcoming reservations and erases your profile, contact details and sign-in. See the{' '}
        <Link to="/privacy" className="font-semibold text-brown-ink underline">
          Privacy Policy
        </Link>{' '}
        for exactly what is removed.
      </p>
      <h2 className="mt-8 text-xl font-bold">Is this an official university booking?</h2>
      <p className="mt-3">
        No. FreeRoom is student-run. Classes and official bookings always come first.
      </p>
    </Page>
  );
}
