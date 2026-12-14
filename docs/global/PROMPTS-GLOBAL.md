# FreeRoom Global: week plan + Claude Code prompts

**Date:** 2026-12-02 · **Branch:** `claude/freeroom-global-expansion-4e51c3`
**Spec:** [PRD-GLOBAL.md](PRD-GLOBAL.md) · [MARKET_SIZING.md](MARKET_SIZING.md)

Run the prompts **in order**, one Claude Code session each, from the worktree root. Each one ends
green (tests, typecheck, lint) and with a commit, as CLAUDE.md requires.

---

## Status (2026-12-08): Prompt 9 and 11 backlog features are built

- **Prompt 9 is built**: connector contract (`capabilities`, `healthCheck`, `sourceId`), the
  conformance suite, SQS FIFO fan-out with a dead-letter queue and alarm, and the generic iCal
  connector with an SSRF guard (`services/api/src/connectors/`). **TimeEdit is not built**, and the
  real 25Live connector is unchanged. Prompts 10, 11 and 12 are not started.
- **11 of the 50 ideas in [FEATURE_BACKLOG.md](FEATURE_BACKLOG.md) are built** (its §0 lists them),
  behind the `checkIn` and `reports` flags: on in dev, off in prod.
- A deploy also needs the IAM fix in commit `0946503`: without it DynamoDB calls are denied, because
  the policies did not match tenant-prefixed keys.

## Status (2026-12-03): Prompts 1–8 are built

All on branch `claude/freeroom-global-expansion-4e51c3` (PR #1), one commit per prompt, every check
green: 491 tests (api 238, domain 161, web 50, infra 28, shared 14), lint, typecheck, web build,
plus Playwright in Chrome for the new screens (campus picker + axe, waitlist, preview mode,
legal pages, account deletion).

**Before merging or deploying (important):**
1. Every DynamoDB key now starts with `T#umass#`. Deploying without running
   `services/api/scripts/migrate-tenant.ts` first makes existing data invisible to the app.
   Merging to `main` auto-deploys **dev** (its demo data re-seeds every 2 h, so dev recovers);
   **prod needs the migration first**: dry run, then `--apply`, against the prod table.
2. The deploy adds CORS for the native app origins and a CloudFront header change: review the
   `cdk diff`.

Deviations from the prompt text, on purpose:
- Prompt 2: the tenant comes from a fail-closed AsyncLocalStorage context (like correlation ids)
  instead of a new first argument on ~140 call sites. Missing context throws; the isolation suite
  proves the boundary. The sweeper's GSI4 partitions are per tenant (stricter than the PRD).
- Prompt 2: UMass keeps its v1 University-ID hash input, so no re-hashing is needed; other campuses
  hash `tenant:ID`.
- Prompt 4: the native app names its campus in `x-freeroom-tenant` (it has no campus host); the
  token must still match.
- Prompt 6: the app's WebView origin is `app.freeroom.app`, not `localhost`, because production
  must never trust a localhost origin (an existing infra test).

Found and fixed along the way: three in-memory caches served one campus's data to every campus;
idempotency records kept a deleted user's alias (now erased via pointers); a CI-blocking critical
`cross-spawn` advisory.

## What is already done (G0, step 1)

Uncommitted in this worktree, all tests green (domain: 153 tests, 100% coverage; shared: 14 tests):

| File | What |
|---|---|
| `packages/shared/src/tenant.ts` | zod contract: `TenantConfig`, `PublicTenantConfig`, slug/status/region/connector enums, `ConnectorCapabilities`, `CampusRequest` (waitlist; domain only, no PII) |
| `packages/domain/src/tenant.ts` | pure rules: `tenantFromHost`, `emailDomainOf`, `tenantForEmailDomain` (home-realm discovery), `canGoLive` / `reservationsEnabled` (BR-12), `checkTenantMatch` (BR-11), `scopedUniversityIdInput` (BR-5 amended) |
| `packages/domain/src/time.ts` | every campus time helper takes an optional `tz` (defaults to `CAMPUS_TZ`, so there are **zero caller changes**). This is the W2 seam |
| `packages/domain/test/tenant.test.ts`, `timeGlobal.test.ts`, `packages/shared/test/tenant.test.ts` | isolation, discovery, Class Data Gate, DST in London/Sydney, +5:30/+5:45/+9:30 slot alignment (property test) |

First thing to do: `git add -A && git commit -m "feat(global): tenant contract, tenant rules, per-tenant time zones (G0 step 1)"`.

---

## The week (Wed Dec 2 → Mon Dec 7)

| Day | Engineering (Claude Code) | You (only a human can do these) |
|---|---|---|
| **Wed** | Commit G0 step 1. Prompt 1 (tenant directory + `GET /tenant`) | **Enroll in the Apple Developer Program today** ($99/yr; approval can take 1–2 days). Email UMass IT again about 25Live read access. Check whether UMass publishes a public **25Live Publisher** calendar |
| **Thu** | Prompt 2 (tenant-scoped keys, UMass migration), Prompt 3 (time zone from tenant) | Pick a name/subdomain plan (`freeroom.app`?) and buy the domain |
| **Fri** | Prompt 4 (campus picker + waitlist), Prompt 5 (App Store blockers: account deletion, privacy page, manifest) | Write the privacy policy text with Prompt 5's draft; set up a support email |
| **Sat** | Prompt 6 (Capacitor iOS/Android shell), Prompt 7 (cloud iOS build → TestFlight) | Create the app in App Store Connect; add yourself + 10 friends as TestFlight testers |
| **Sun** | Prompt 8 (store listing assets) | Run the TestFlight build on real phones around campus |
| **Mon** | Fixes from testers | **Submit for review only if real class data exists for at least one campus** (see the partner memo) |

Prompts 9–12 (connectors, SSO, multi-region, admin console) are the G1+ roadmap, after launch.

---

## Prompt 1: tenant directory and `GET /tenant`

```
Read CLAUDE.md, docs/PRD.md and docs/global/PRD-GLOBAL.md (§3, §5.2, §6, §7).
G0 step 1 is committed: packages/shared/src/tenant.ts and packages/domain/src/tenant.ts.

Build the tenant directory (PRD-GLOBAL §5.2, §6):
1. services/api/src/tenants/registry.ts: a typed seed list of TenantConfig. Tenant #1 is
   `umass` (status PREVIEW until real 25Live data flows, region us, America/New_York, en-US,
   emailDomains ['umass.edu'], connector '25live', universityIdPattern '^[0-9A-Za-z]{5,12}$',
   center = the centroid of CAMPUS_BUILDINGS in twentyfive/campus.ts). Parse every entry with
   TenantConfigSchema at module load so a bad seed fails fast.
2. keys.ts: add `tenantConfig: (id) => ({ PK: `TENANT#${id}`, SK: 'CONFIG' })` and
   `tenantDirectoryPk: 'TENANTS'`. Keep keys.ts the only place key strings are built.
3. services/api/src/data/tenants.ts: getTenant(id), listTenants(), putTenant(cfg). Seed the
   registry in the dev seed script and in postDeploy.
4. Public routes (no auth): GET /tenant (host → tenantFromHost → PublicTenantConfig; unknown
   host falls back to `umass` ONLY when TENANT_FALLBACK=umass is set, which is true in dev and
   the current single-campus prod) and GET /discover?domain= (domain only, never a full email;
   returns { tenant, status } or 404 TENANT_NOT_FOUND).
5. Add TENANT_NOT_FOUND, TENANT_MISMATCH, TENANT_SUSPENDED, TENANT_PREVIEW_ONLY to
   packages/shared/src/errors.ts and to the PRD §7 table (I approve this PRD change).
6. Tests: route tests with assertNoPII; /discover must reject `?domain=a@b.edu`; GET /tenant
   never returns emailDomains, connector or universityIdPattern.
Acceptance: pnpm test, pnpm typecheck and pnpm lint are green; v1 behaviour unchanged.
Commit: "feat(global): tenant directory, GET /tenant, GET /discover".
```

## Prompt 2: tenant-scoped keys and the UMass migration (BR-11)

```
Read docs/global/PRD-GLOBAL.md §3 (BR-11), §5.1 and §6.

Make every DynamoDB key tenant-scoped:
1. keys.ts: every builder takes `tenantId` as its FIRST, REQUIRED argument and prefixes
   `T#${tenantId}#` on PK (and on GSI partition keys: gsi1 catalog/building/resPk, gsi2,
   gsi3). The gsi4 sweep partitions stay regional (`SWEEP#RES`, `SWEEP#CLAIM`), and every swept
   item gets a `tenantId` attribute so the sweeper knows its tenant. Add a test that walks every
   builder and asserts PK starts with `T#`.
2. Let the compiler find every caller. Thread tenantId from the request context: the API gets
   it from the verified token's `tenant` claim via checkTenantMatch (domain) against the host.
   Until Prompt 10 adds the claim, the dev-auth path and the Cognito path use TENANT_FALLBACK.
   Sync, sweeper, onChange, demo reset: take tenantId from the item or loop over listTenants().
3. BR-5: University ID HMAC input becomes scopedUniversityIdInput(tenantId, id).
   IMPORTANT: this changes existing UMass hashes. Write the migration to re-key UID# items
   (we still have the HMAC only, so: keep the old UID item readable as a fallback lookup for
   tenant `umass` for 30 days, and write the new key on next login/registration).
4. scripts/migrate-tenant.ts: copy every v1 item into `T#umass#…` keys with conditional writes
   (attribute_not_exists), verify counts per item type, print a diff. Dry-run by default;
   --apply to write. Never delete the v1 items (rollback = point traffic back).
5. Extend test/adversarial.test.ts into an isolation suite: create tenants `umass` and `test2`,
   then call every route with the token's tenant and the host's tenant swapped. Every call must
   return 403 TENANT_MISMATCH, and no response may contain the other tenant's ids.
6. BR-1/BR-8 tests (slot locks, the 50-way concurrency test, class locks) must still pass
   unchanged, now under a tenant.
Acceptance: all checks green. Do not run the migration against AWS. Ask me first.
Commit: "feat(global): tenant-scoped keys, isolation suite, UMass migration script".
```

## Prompt 3: time zone and locale come from the tenant (BR-10)

```
Read docs/global/PRD-GLOBAL.md BR-10 and §5.6.
packages/domain/src/time.ts already accepts an optional `tz` on campusDay, formatCampus,
campusDayStart, campusDaysOf and campusLocalToUtc (default CAMPUS_TZ).

1. API: every call site of those helpers (routes/reservations, rooms, directions, dev,
   twentyfive/mock, sync/syncSchedule, data/reservations, ics, nlsearch/*) passes the
   tenant's timeZone from the request context. Add an ESLint rule (no-restricted-imports or
   a grep test) so that, outside packages/domain/src/time.ts and tests, CAMPUS_TZ is no longer
   imported.
2. Web: apps/web/src/lib/time.ts reads timeZone and locale from the GET /tenant response
   (fetch once at boot next to /config.json, expose through a TenantContext). Use
   Intl.DateTimeFormat with the tenant locale; 12h/24h follows the locale.
3. The Bedrock NL-search prompt states the tenant's time zone, not "New York".
4. ICS files carry the tenant's TZID.
5. Tests: a reservation flow run end to end for a Europe/Stockholm test tenant and an
   Asia/Kolkata one (the +5:30 offset), plus the existing America/New_York suite.
Acceptance: green; screenshots of UMass unchanged.
Commit: "feat(global): per-tenant time zone and locale".
```

## Prompt 4: campus picker and "Bring FreeRoom to my campus"

```
Read docs/global/PRD-GLOBAL.md §1, §5.2 and §8. Design language = the existing app
(fox mascot, light/dark, 44px targets, bottom sheets on mobile).

1. Web: a first-run "Find your campus" screen: one field, "Your university email domain or
   name". Live campuses → go to that campus. PREVIEW campuses → open in browse-only mode with a
   clear banner ("Reservations open when <campus> class data is live"). Unknown → the waitlist
   form (CampusRequestSchema: email domain + campus name only).
2. API: POST /campus-requests (public, WAF/IP rate-limited, idempotent per domain per day,
   stores domain + campus name + count; no email, no IP stored). GET /ops/campus-requests for
   ADMIN only: top requested domains. This is our demand signal for picking the next campuses.
3. In PREVIEW, every write route returns 403 TENANT_PREVIEW_ONLY (BR-12) and the UI hides the
   Reserve buttons instead of showing errors.
4. Remember the chosen campus locally (try/catch around storage); a "Switch campus" item in
   the profile menu.
5. Tests: e2e smoke for picker → preview campus → waitlist; a11y spec on the new screens.
Commit: "feat(global): campus picker, preview mode, campus waitlist".
```

## Prompt 5: App Store blockers

```
Apple will reject FreeRoom as it is today. Fix these:
1. In-app account deletion (App Store Review Guideline 5.1.1(v)): Profile → "Delete account".
   DELETE /me: cancel my future reservations (releasing their slot locks in the same
   transaction pattern as BR-8), withdraw my open claims, delete PROFILE, PRIVATE, QUOTA,
   notifications, the UID# item and the Cognito user. Keep the immutable audit events but
   replace my userId with a tombstone id. Confirm with a typed "DELETE" sheet. Tests: after
   deletion no item contains my userId except tombstoned audit events; assertNoPII.
2. A /privacy page and a /terms page in the SPA (draft text in docs/legal/PRIVACY.md and
   TERMS.md: what we store, KMS-encrypted contact info, HMAC'd IDs, retention, deletion,
   contact email). Mark them DRAFT for owner review. Link both from Login, Register and Profile.
3. A /support page with a contact email (required as the App Store support URL).
4. Web app manifest + icons (from docs/brand), theme-color for light and dark, apple-touch-icon,
   and an offline fallback page.
5. Remove or hide anything labelled "demo" from the production build path the app will load.
Commit: "feat: account deletion, privacy/terms/support pages, web manifest".
```

## Prompt 6: Capacitor shell (one app for every campus)

```
Wrap apps/web as native iOS and Android apps with Capacitor. ONE app for all campuses: never
one app per university (Apple Guideline 4.3 rejects template clones).
1. apps/mobile (or Capacitor inside apps/web): appId app.freeroom, appName FreeRoom. The
   native app loads the BUNDLED SPA (not a remote URL) and talks to the production API.
   Add the API origin to the CSP/connect-src and CORS.
2. Native value, so it is more than a website in a frame (Guideline 4.2):
   - Local notifications: "Confirm your reservation" before the confirm window closes,
     and "Your room is about to start" 10 min before.
   - Geolocation through the Capacitor plugin for "Get me there" (permission text in
     Info.plist explains why; coordinates rounded to ~10 m, as today).
   - Haptics on reserve/confirm; share sheet for group invite links; universal links so
     invite URLs open the app.
3. Cognito sign-in works inside the app (no popups; use the in-app flow).
4. Splash screen and app icons from docs/brand. Dark mode follows the system.
5. A README section: how to run on the Android emulator on Windows, and that iOS builds run in
   the cloud (Prompt 7) because this laptop is Windows.
Commit: "feat(mobile): Capacitor iOS/Android shell with native notifications and location".
```

## Prompt 7: build iOS from Windows and ship to TestFlight

```
I develop on Windows, so iOS must build in the cloud. Add a GitHub Actions workflow
.github/workflows/ios.yml on a macos runner (or a codemagic.yaml, whichever is simpler to set
up from Windows; explain the choice): install deps, build the web bundle, cap sync ios,
build and sign with an App Store Connect API key, upload to TestFlight.
Secrets come from GitHub Actions secrets only (APP_STORE_CONNECT_KEY_ID, ISSUER_ID, the .p8
key, the team ID); never commit or print them. Add docs/global/IOS_RELEASE.md with the exact
steps I must click in App Store Connect and Apple Developer (bundle ID, API key, TestFlight
group). Android: a signed AAB build job for the Play Console internal track.
Do not trigger the upload yourself; I will run it after adding the secrets.
Commit: "ci(mobile): cloud iOS build to TestFlight, Android AAB".
```

## Prompt 8: store listing

```
Produce docs/store/: App Store and Play listing text (name, subtitle ≤ 30 chars, promo text,
description, keywords ≤ 100 chars), the App Privacy "nutrition label" answers derived from what
the code actually collects, the review notes (a demo account for reviewers on the demo tenant,
plus how to reach a reservable room), and screenshots at the required iPhone 6.9" and 6.5"
and iPad sizes captured with Playwright from the mobile build. Make no claim that the code
does not back up (e.g. "official university booking" is false: say "student-run").
Commit: "docs(store): listing, privacy answers, review notes, screenshots".
```

---

## After launch (G1 → G4, from PRD-GLOBAL §12)

- **Prompt 9: connector framework.** Grow `ScheduleSource` into the PRD §4.1 contract
  (capabilities, `healthCheck`, generic `sourceId`), add the shared connector conformance suite
  (overlap, cancellation, DST, pagination, 429, malformed data), fan-out sync over SQS with a
  token bucket per tenant. Then one connector per prompt: real 25Live first, then TimeEdit
  (public docs), then a generic per-room iCal feed.
- **Prompt 10: SSO.** Cognito SAML/OIDC per tenant, home-realm discovery from `/discover`,
  `tenant` + `role` claims in `preToken.ts`, the email/password path kept as a per-tenant toggle.
- **Prompt 11: Campus Admin console.** Connector credentials (write-only), connector test,
  sync health, OSM building import + map editor, room-type filter, go-live button enforcing
  `canGoLive` (BR-12).
- **Prompt 12: multi-region.** One CDK stack per region (needs the CLAUDE.md change approved),
  global tenant directory, residency tests (BR-13).
