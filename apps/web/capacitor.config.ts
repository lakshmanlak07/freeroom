/**
 * FreeRoom native apps (iOS + Android): ONE app for every campus (Apple Guideline 4.3 rejects
 * one-app-per-school clones). The app bundles the SPA (webDir) and talks to the production API.
 *
 * server.hostname: the WebView origin. Placeholder: the API's CORS and the map key do NOT trust
 * it yet (infra/lib/fn.ts NATIVE_APP_ORIGINS is empty). Before shipping, use a domain we own and
 * add it there. Never Capacitor's default localhost origin.
 */
import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'app.freeroom',
  appName: 'FreeRoom',
  webDir: 'dist',
  server: {
    hostname: 'app.freeroom.app',
    androidScheme: 'https',
    iosScheme: 'capacitor',
  },
  ios: { contentInset: 'never', scheme: 'FreeRoom' },
  plugins: {
    SplashScreen: {
      launchShowDuration: 600,
      backgroundColor: '#7b3f00',
      showSpinner: false,
    },
    LocalNotifications: {
      iconColor: '#7b3f00',
    },
  },
};

export default config;
