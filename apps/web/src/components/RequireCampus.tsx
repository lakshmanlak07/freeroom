/** Multi-campus app only: no campus picked yet → "Find your campus" first. */
import type { ReactNode } from 'react';
import { Navigate } from 'react-router';
import { useFeature } from '@/config';
import { chosenCampus } from '@/lib/tenant';

export function RequireCampus({ children }: { children: ReactNode }) {
  const picker = useFeature('campusPicker');
  if (picker && !chosenCampus()) return <Navigate to="/campus" replace />;
  return children;
}
