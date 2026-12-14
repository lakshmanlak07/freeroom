import { lazy, Suspense } from 'react';
import { Navigate, createBrowserRouter } from 'react-router';
import { Skeleton } from './components/EmptyState';
import { DemoPage } from './pages/DemoPage';
import { LandingPage } from './pages/LandingPage';
import { MyReservationsPage } from './pages/MyReservationsPage';
import { NotificationsPage } from './pages/NotificationsPage';

// MapLibre is large: load the map page only when visited.
const MapPage = lazy(() => import('./pages/MapPage'));
// Group invites: public page (works signed out), loaded only when someone opens a link.
const InvitePage = lazy(() => import('./pages/InvitePage'));
// Door display and printable poster: public, opened on a tablet or printed, so loaded on demand.
const DoorPage = lazy(() => import('./pages/DoorPage'));
const PosterPage = lazy(() => import('./pages/DoorPage').then((m) => ({ default: m.PosterPage })));
import { RequireAuth } from './auth/AuthProvider';
import { AppShell } from './components/AppShell';
import { RouteError } from './components/ErrorBoundary';
import { LoginPage } from './pages/LoginPage';
import { RegisterPage } from './pages/RegisterPage';
import { RoomPage } from './pages/RoomPage';
import { SearchPage } from './pages/SearchPage';
import { NotFoundPage } from './pages/SimplePages';
import { CampusPage } from './pages/CampusPage';
import { PrivacyPage, SupportPage, TermsPage } from './pages/LegalPages';
import { RequireCampus } from './components/RequireCampus';
import { useConfig } from './config';

/** Demo controls exist only on demo deployments; production shows Not Found. */
function DemoOnly() {
  return useConfig().demoMode ? <DemoPage /> : <NotFoundPage />;
}

export const router = createBrowserRouter([
  { path: '/campus', element: <CampusPage />, errorElement: <RouteError /> },
  { path: '/privacy', element: <PrivacyPage />, errorElement: <RouteError /> },
  { path: '/terms', element: <TermsPage />, errorElement: <RouteError /> },
  { path: '/support', element: <SupportPage />, errorElement: <RouteError /> },
  {
    path: '/welcome',
    element: (
      <RequireCampus>
        <LandingPage />
      </RequireCampus>
    ),
    errorElement: <RouteError />,
  },
  {
    path: '/login',
    element: (
      <RequireCampus>
        <LoginPage />
      </RequireCampus>
    ),
    errorElement: <RouteError />,
  },
  {
    path: '/register',
    element: (
      <RequireCampus>
        <RegisterPage />
      </RequireCampus>
    ),
    errorElement: <RouteError />,
  },
  {
    path: '/i/:token',
    element: (
      <Suspense fallback={<Skeleton className="m-6 h-96" />}>
        <InvitePage />
      </Suspense>
    ),
    errorElement: <RouteError />,
  },
  ...(
    [
      ['/door/:roomId', DoorPage],
      ['/poster/:roomId', PosterPage],
    ] as const
  ).map(([path, Page]) => ({
    path,
    element: (
      <RequireCampus>
        <Suspense fallback={<Skeleton className="m-6 h-96" />}>
          <Page />
        </Suspense>
      </RequireCampus>
    ),
    errorElement: <RouteError />,
  })),
  {
    element: (
      <RequireCampus>
        <RequireAuth>
          <AppShell />
        </RequireAuth>
      </RequireCampus>
    ),
    errorElement: <RouteError />,
    children: [
      { index: true, element: <SearchPage /> },
      { path: 'rooms/:roomId', element: <RoomPage /> },
      {
        path: 'map',
        element: (
          <Suspense fallback={<Skeleton className="m-6 h-96" />}>
            <MapPage />
          </Suspense>
        ),
      },
      { path: 'me', element: <MyReservationsPage /> },
      { path: 'me/reservations', element: <Navigate to="/me" replace /> },
      { path: 'notifications', element: <NotificationsPage /> },
      { path: 'demo', element: <DemoOnly /> }, // demo deployments only; 404 elsewhere
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]);
