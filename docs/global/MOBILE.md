# FreeRoom native apps (iOS + Android)

One app for every campus, built with [Capacitor 8](https://capacitorjs.com) around the same React
SPA (`apps/web`). It is **not** one app per university: Apple rejects template clones (App Review
Guideline 4.3), so the app opens on "Find your campus" (`/campus`) and remembers the choice.

| | |
|---|---|
| App id / bundle id | `app.freeroom` |
| WebView origin | Placeholder `app.freeroom.app` in capacitor.config.ts, NOT trusted by the API or map key yet. Before shipping, use a domain we own and add it to `NATIVE_APP_ORIGINS` (infra/lib/fn.ts); production never trusts `localhost` |
| Campus | picked in the app, sent as `x-freeroom-tenant`; the token's campus must match (BR-11) |
| Config | `dist/config.json`, generated at build time from the production site's own `config.json` (`scripts/mobile-config.mjs`) |
| Native extras | local reminders (confirm before the 4 h cutoff, "starts in 10 minutes"), location for "Get me there" (rounded to ~10 m, never stored), haptics, the share sheet for invite links, `freeroom://` links |

## Build

```bash
# 1. web bundle + mobile config (points at production; refuses a demo deployment)
FREEROOM_WEB_URL=https://<production site> pnpm --filter @freeroom/web build:mobile
# (build:mobile = vite build → scripts/mobile-config.mjs → cap sync)
```

### Android on Windows

1. Install [Android Studio](https://developer.android.com/studio) (it brings the SDK and an emulator).
2. Run the build above (PowerShell: `$env:FREEROOM_WEB_URL="https://…"; pnpm --filter @freeroom/web build:mobile`).
3. `pnpm --filter @freeroom/web cap:open:android`, pick an emulator, press Run.

### iOS

iOS apps can only be built with Xcode on macOS, and this laptop is Windows, so iOS builds run in
the cloud: **Actions → Mobile → Run workflow** (`.github/workflows/mobile.yml`). It builds, signs
and uploads to TestFlight. One-time setup: [IOS_RELEASE.md](IOS_RELEASE.md).

## What still needs a decision or an account

- **Universal links** (invite URLs opening the app instead of the browser) need a domain you own:
  an `apple-app-site-association` file (with your Team ID) and an Android `assetlinks.json`
  (with the Play signing certificate fingerprint) on that domain, plus the Associated Domains
  capability. Until then `freeroom://` links and in-app navigation work.
- **Sign-in inside the app** uses the same Cognito email + password flow as the web. The token's
  `custom:tenant` claim (PROMPTS-GLOBAL Prompt 10) is what lets one account belong to a campus
  other than UMass in production.
- The app works for **UMass only** in production until a second campus exists in the tenant
  directory; other campuses see the waitlist.
