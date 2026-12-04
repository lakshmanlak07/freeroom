import './lib/zod-jitless'; // must stay first
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router';
import { ApiError } from './api/client';
import { router } from './App';
import { AuthProvider } from './auth/AuthProvider';
import { ToastProvider } from './components/Toast';
import { ConfigContext, loadConfig } from './config';
import { loadTenant, TenantContext } from './lib/tenant';
import './index.css';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Don't retry client errors (4xx); retry network/5xx twice.
      retry: (count, e) =>
        !(e instanceof ApiError && e.status >= 400 && e.status < 500) && count < 2,
    },
  },
});

async function boot() {
  if (import.meta.env.VITE_USE_MOCKS === 'true') {
    const { worker } = await import('./mocks/browser');
    await worker.start({ onUnhandledRequest: 'bypass', quiet: true });
  }
  const config = await loadConfig();
  const tenant = await loadTenant(config.apiUrl);
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <ConfigContext.Provider value={config}>
        <TenantContext.Provider value={tenant}>
          <QueryClientProvider client={queryClient}>
            <ToastProvider>
              <AuthProvider>
                <RouterProvider router={router} />
              </AuthProvider>
            </ToastProvider>
          </QueryClientProvider>
        </TenantContext.Provider>
      </ConfigContext.Provider>
    </StrictMode>,
  );
}

void boot();

// Offline fallback page (public/sw.js). Production web only: not in dev (MSW owns the worker
// there) and not in the native shell, which bundles the app and has no service worker.
if (
  import.meta.env.PROD &&
  'serviceWorker' in navigator &&
  !(window as { Capacitor?: unknown }).Capacitor
) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js').catch(() => undefined);
  });
}
