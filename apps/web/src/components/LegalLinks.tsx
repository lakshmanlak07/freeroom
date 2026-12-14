/** Privacy, terms and support: required links for the App Store and Play listings. */
import { Link } from 'react-router';
import { cn } from '@/lib/utils';

export function LegalLinks({
  onRail = false,
  className,
}: {
  onRail?: boolean;
  className?: string;
}) {
  const link = onRail
    ? 'text-white/75 underline-offset-2 hover:text-white hover:underline'
    : 'text-muted underline-offset-2 hover:text-espresso hover:underline';
  return (
    <nav
      aria-label="Legal"
      className={cn('mt-3 flex flex-wrap gap-x-3 gap-y-1 text-xs', className)}
    >
      <Link to="/privacy" className={link}>
        Privacy
      </Link>
      <Link to="/terms" className={link}>
        Terms
      </Link>
      <Link to="/support" className={link}>
        Support
      </Link>
    </nav>
  );
}
