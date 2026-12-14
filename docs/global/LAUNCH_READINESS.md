# FreeRoom launch readiness — 2026-12-12

Branch `claude/freeroom-global-expansion-4e51c3` (PR #1), measured after six feature batches and a
three-part audit. Every number below comes from a run on this date; "local" means DynamoDB Local
plus the real API and web app on this machine. "Dev" means this branch deployed to `FreeRoom-dev`
(us-east-2) on 2026-12-12, with the UMass data migrated to tenant keys. Prod still runs `main` (v1.4.0).

## Headline numbers

| Measure | Before this pass | Now |
| --- | --- | --- |
| CI on the branch | Red on 4 pushes in a row (cdk-nag, then a test hook timeout) | Green on the last 3 pushes |
| Full API suite on DynamoDB Local | Never fully clean (one file timed out each run) | 292 / 292, then 293 / 293 (new demo test), two clean runs |
| All unit + integration tests | — | **569** (domain 179, shared 15, web 50, infra 30, API 295) |
| Playwright (desktop, iPhone 14, Pixel 7) | 22 passed, 23 failed (wrong local users, then real bugs) | **61 passed, 0 real failures**, 8 skipped by design (deployed-only, campus picker, store screenshots). 1 test (people count) flaked once under full-suite load; it passed in the 2 earlier full runs and 3 of 3 alone |
| Playwright against deployed dev | not run on this branch | **55 passed** + 1 test bug fixed and rerun (invites 7 / 7); 9 skipped by design (local-only data setup, campus picker, store screenshots) |
| Lighthouse accessibility, signed in | not measured on this branch | **100** on home, room and map, light and dark, locally and on dev (target ≥ 95). Dev performance: home 100, room 98–99, map 65–67 |
| axe serious/critical violations | 2 pages failing (My Reservations: introduced and caught in this pass; room timeline: older) | 0 (14 of 14 axe page checks, light and dark) |
| `pnpm audit` | 4 advisories (3 moderate, 1 low) | **0** |
| Audit findings, medium or worse, open | 10 | **0** (2 more turned out not to be bugs) |

## v1 release gate (PRD §0.1): 6 of 7 met, 1 partial

| # | Gate item | Status | Evidence / what is missing |
| --- | --- | --- | --- |
| 1 | Deployed from `main` by GitHub Actions with OIDC, HTTPS on CloudFront | **Partial** | `main` (v1.4.0) is live, deployed 2026-11-15. The OIDC deploy is blocked by the AWS account's SCP (`iam:CreateOpenIDConnectProvider` denied), so deploys run from a maintainer machine. This branch is on dev, not merged to `main` and not in prod |
| 2 | BR-1/5/6/8/9 enforced on the server, tested, CI green | **Met** | 293 API integration tests incl. the 50-way concurrency test; CI green on `ce74d85` |
| 3 | No PII leaks | **Met** | `assertNoPII` on every handler test. Fixed in this pass: calendar-feed tokens were written to the http log |
| 4 | Abuse protection | **Met** | WAF + managed rules, stage throttling, quotas, zod everywhere. Added: 20 booking changes an hour per user |
| 5 | Operability | **Met** | Alarms, dashboard, PITR, RUNBOOK (infra tests). Gap (low): the new `NotificationFailures` metric has no alarm |
| 6 | Playwright against the deployed URL, keyboard UI, Lighthouse a11y ≥ 95 | **Met (dev)** | Playwright and Lighthouse against `FreeRoom-dev`, numbers above. Repeat on prod after the prod deploy |
| 7 | README, DEPLOY, RUNBOOK, SECURITY | **Met** | All present; README test counts updated in this pass |

FreeRoom Global G0 exit ("UMass runs as tenant `umass` with no behaviour change; all v1 tests and
the isolation suite green"): **met on dev** (migration copied all 27,520 v1 items; originals kept). G1 (3 live campuses) needs owner decisions, below.

## Audit (2026-12-12): what was found and what happened

Three independent read-only reviews of the branch diff (security/privacy, correctness,
accessibility), then a local Playwright run that found more.

| Source | Found | Fixed | Not a bug | Deferred |
| --- | --- | --- | --- | --- |
| Security / privacy | 9 (0 critical, 0 high, 2 medium, 7 low) | 4 | 0 | 5 |
| Correctness | 11 (4 medium, 7 low) | 6 | 2 | 3 |
| Accessibility | 10 | 6 | 0 | 4 |
| Playwright on the local stack | 4 | 4 | 0 | 0 |

### Fixed (each with a test unless noted)

| Severity | Finding | Fix |
| --- | --- | --- |
| High (demo) | The demo seed books rooms for demo users "now"; nobody checks in, the no-show sweep releases them and writes strikes, and 3 strikes pause the account for a week. On a demo with check-in on, "Demo as Faculty" was locked out 15 minutes after a reset | Bookings already under way are seeded as checked in. Test fails without the fix (3 strikes), passes with it |
| Medium | Calendar-feed tokens (bearer links) appeared in the http log line | Redacted like invite tokens (no test: one regex) |
| Medium | Ended-early bookings vanished from availability while their slot locks stayed, so a room looked free but booking it said SLOT_TAKEN | Room views treat an ended-early booking as busy until its new end |
| Medium | A timetable file with a Windows time zone name or a bad date crashed the search page on every visit (saved in the browser) | Each event is read on its own; unreadable and cancelled events are skipped; files without events are refused with a message |
| Medium | Walk-up booking skipped the sheet if you had an earlier, finished booking in that room today | Only a booking that has not ended counts (checked in the browser, no unit test) |
| Medium | Two calendar-link rotations at once could leave a live link that revoke could not remove | The write is conditioned on the token read, with retry |
| Medium | Shrink/extend in a loop sent a watcher one alert per call, with no rate limit | 20 changes an hour per user; one alert per booking per hour (dedupe tested; the limit reuses the existing rate helper) |
| Medium | "Reserve" did nothing after 11 PM (no free slot left today) | Rolls to the next day and opens there (Playwright phone test) |
| Low | The calendar feed had no IAM permission in AWS (`CALFEED#*`), so it would fail AccessDenied once deployed | Granted with invites on; infra test |
| Low | Suspended accounts' calendar feeds kept working | Same answer as a revoked link (no test) |
| Low | An ended-early booking showed as cancelled in exported calendars | Kept, with its shorter time (no test) |
| A11y | No visible focus on the timetable file input, no feedback, noisy result-count announcements, contradictory watch-button name, small text-button targets, identical action names per row | Fixed; action names keep the visible text (WCAG 2.5.3) and take the room as description. axe caught that my first attempt broke 2.5.3; fixed and rechecked |
| Deps | `@hono/node-server` (local dev server only) and `minimatch` (lint and Lighthouse tooling only) | Upgraded / overridden; `pnpm audit` clean |
| A11y (older bug) | Wide timeline blocks read "Early Bird7:30 PM": the visible text was not inside the spoken name (WCAG 2.5.3). Only showed when someone else held a booking of 1 h or more | One space; axe page check |
| CI | cdk-nag failed on the public calendar-feed route; two test setups timed out | Documented the intentional public route; 300 s limit for setups that run several campus syncs |

### Not bugs (checked)

- Transfer resetting the "running late" no-show time: unreachable, because transfers are only
  allowed before start − 4 h and running late or check-in only happen around the start.
- Extending a confirmed booking inside the last 4 hours: consistent with BR-6 as built, since a
  booking created inside that window is also confirmed at once.

### Deferred, with reasons

| Finding | Why deferred |
| --- | --- |
| Weekly cap and strike pause can be passed by many requests sent at the same moment (still bounded by `maxActive`) | Exact enforcement needs a per-week sum on the quota item updated by every booking path; the cap is off everywhere by default. Code comments now state the real bound |
| Check-in does not prove presence (the door QR is a static link) | Needs a rotating code on the door display; product decision |
| `/campus-requests` has no rate limit | Not publicly routed today (needs the JWT); add a WAF/IP limit when it is |
| Deleting an account resets strikes and the weekly total | Would mean keeping data about a deleted user; privacy trade-off for the owner |
| One account can post "broken"/"locked" reports on any room (6 an hour) | Reports only change displayed counts; needs a 2-reporter threshold if abused |
| Cancel racing a shrink returns "changed, reload" | Safe and retryable |
| Report rate token spent before the duplicate check | Low impact |
| Mock API differs from the real one (attendee check-in, extend limits) | Mock mode is for UI work; integration tests cover the real API |
| Focus not returned after the walk-up sheet closes; focus lost after a row action; reports list live region; door page empty heading while loading | Beyond WCAG AA blockers; Lighthouse and axe pass |
| No alarm on `NotificationFailures` | Alerts are best effort; add when alerts go to prod |

## Found by the dev deploy (fixed)

| Finding | Fix |
| --- | --- |
| API Gateway HTTP APIs refuse `capacitor://` CORS origins, so the deploy failed and rolled back | Only the `https://` native origin goes to API Gateway. `ponytail:` note: the iOS app shell needs Lambda-side CORS before it ships |
| `postDeploy.ts` wrote test users with no tenant and crashed | It runs in single-campus mode (`TENANT_FALLBACK=umass`), like the Lambdas |
| v1 data invisible to the new code until migrated | Ran the UMass migration on dev: 12,845 copied + 14,675 already present = 27,520 of 27,520. **Prod needs the same step right after its deploy** |
| The invite e2e test only worked with local dev sign-in | Uses the shared sign-in helper (Cognito when deployed) |

## Hardening round (2026-12-12, whole codebase)

Two independent read-only security reviews of the whole app (API; infra and web client, with
header checks against the live dev site). **0 critical, 0 high.** Every fix below has a test or
an infra assertion unless marked.

| Severity | Finding | Fix |
| --- | --- | --- |
| Medium | A join/leave loop on an invite link sent the owner one notification (and email, with SES on) per call | 30 joins + leaves an hour per user (`RATE_LIMITED`); test |
| Medium (dev) | `/demo-logins.json` on the dev site held the demo passwords, including `admin1` | admin1 removed from the public file and its password rotated (2026-12-12); student and faculty keep one-click sign-in. Verified: the public file lists student1 and faculty1 only, admin1 signs in with the new password |
| Low | Calendar-feed links never expired | Expire a year after creation (checked on read, DynamoDB TTL cleans up); test |
| Low | Control, line-separator and bidi-override characters accepted in aliases, purposes and messages, and copied into calendar files | Refused in all user text (line breaks still allowed); stripped in calendar text; tests |
| Low | Unknown campus names from anonymous callers grew the tenant cache without limit | Capped at 200 entries |
| Low | Directions cache and door positions were shared across campuses; calendar files said "UMass Amherst" for every campus | Cache key carries the campus; door positions are UMass-only; the location uses the campus name; test updated |
| Low | Access logs could not identify an abuser | IP and the opaque user id added (route template only, never the raw path, which can hold invite tokens) |
| Low | A repeat room report used up the hourly report allowance | Duplicate check first |
| Low | No alarm on failed notifications | `NotificationFailures` alarm (> 5 in 5 min) + RUNBOOK entry |

Checked and fine (from the reviews): dev auth and demo endpoints refused in prod at synth time and
at cold start; IDOR on reservations, claims, invites, notifications and contact reveal; token
entropy, hashing and timing-safe compares; SSRF guard on connector fetches; no open redirect;
zod strips unknown keys; no ReDoS-prone regexes; strict CSP (`script-src 'self'`), HSTS preload,
`frame-ancestors 'none'`; S3 private behind OAC; no source maps shipped; only the reveal Lambda
can decrypt contact info; `pnpm audit` clean; no secrets tracked in git.

Not changed, with reasons: per-route API throttles (the public routes are the same ones signed-in
users browse; per-IP limits are the prod WAF's job); `/campus-requests` rate limit (API Gateway
already requires a sign-in); tokens in `localStorage` (only exploitable through XSS, which the CSP
blocks); the `custom:tenant` attribute does not exist yet; when it is added it must be
non-writable by users (noted for W3).

## What blocks launch (owner decisions)

1. **Merge and deploy to prod.** Dev is done. Prod needs the deploy, then the UMass migration
   (`services/api/scripts/migrate-tenant.ts --apply`), then Playwright and Lighthouse on the prod URL.
2. **Feature flags in prod.** `checkIn`, `reports`, `alerts`, `directions`, `invites` are off in
   prod. Turning on check-in needs a PRD line and door posters.
3. **Open self-sign-up (AUDIT M1)** and **OIDC deploys (AUDIT M2, account SCP)** are still open from
   the November audit.
4. **Live 25Live data and campus SSO** wait on UMass IT credentials; Bedrock search waits on the
   Anthropic use-case form in the Bedrock console.
5. PR #1's title still describes only the first commit (market sizing and PRD).
6. ~~**`app.freeroom.app`** trusted for CORS and the map key.~~ Resolved: not owned, so removed.
   Before the native apps ship, pick a domain you own for `server.hostname` and add it to
   `NATIVE_APP_ORIGINS` (infra/lib/fn.ts).
