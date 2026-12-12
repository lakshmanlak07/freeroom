/** BR-12: a PREVIEW campus is browse-only until its class data is live. */
import { Eye } from 'lucide-react';
import { useTenant } from '@/lib/tenant';

export function PreviewBanner() {
  const tenant = useTenant();
  if (tenant.status !== 'PREVIEW') return null;
  return (
    <p
      role="status"
      className="flex items-center gap-2 border-b border-line bg-cream px-4 py-2 text-sm text-espresso md:px-6"
    >
      <Eye className="size-4 shrink-0" aria-hidden />
      Browse only: reservations open when {tenant.shortName} class data is live.
    </p>
  );
}
