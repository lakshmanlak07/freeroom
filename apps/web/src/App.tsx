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
import { RequireAuth } from './auth/AuthProvider';
import { AppShell } from './components/AppShell';
import { RouteError } from './components/ErrorBoundary';
import { LoginPage } from './pages/LoginPage';
import { RegisterPage } from './pages/RegisterPage';
import { RoomPage } from './pages/RoomPage';
import { SearchPage } from './pages/SearchPage';
import { NotFoundPage } from './pages/SimplePages';
import { CampusPage } from './pages/CampusPage';
import { RequireCampus } from './components/RequireCampus';

export const router = createBrowserRouter([
  { path: '/campus', element: <CampusPage />, errorElement: <RouteError /> },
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
      { path: 'demo', element: <DemoPage /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]);
