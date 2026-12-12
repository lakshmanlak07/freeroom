# FreeRoom launch readiness — 2026-12-12

Branch `claude/freeroom-global-expansion-4e51c3` (PR #1), measured after six feature batches and a
three-part audit. Every number below comes from a run on this date; "local" means DynamoDB Local
plus the real API and web app on this machine, not AWS. Nothing on this branch is deployed yet.

## Headline numbers

| Measure | Before this pass | Now |
| --- | --- | --- |
| CI on the branch | Red on 4 pushes in a row (cdk-nag, then a test hook timeout) | Green on the last 3 pushes |
| Full API suite on DynamoDB Local | Never fully clean (one file timed out each run) | 292 / 292, then 293 / 293 (new demo test), two clean runs |
| All unit + integration tests | — | **566** (domain 179, shared 14, web 50, infra 30, API 293) |
| Playwright (desktop, iPhone 14, Pixel 7) | 22 passed, 23 failed (wrong local users, then real bugs) | **61 passed, 0 real failures**, 8 skipped by design (deployed-only, campus picker, store screenshots). 1 test (people count) flaked once under full-suite load; it passed in the 2 earlier full runs and 3 of 3 alone |
| Lighthouse accessibility, signed in | not measured on this branch | **100** on home, room and map, light and dark (target ≥ 95) |
| axe serious/critical violations | 2 pages failing (My Reservations: introduced and caught in this pass; room timeline: older) | 0 (14 of 14 axe page checks, light and dark) |
| `pnpm audit` | 4 advisories (3 moderate, 1 low) | **0** |
| Audit findings, medium or worse, open | 10 | **0** (2 more turned out not to be bugs) |

## v1 release gate (PRD §0.1): 5 of 7 met, 2 partial

| # | Gate item | Status | Evidence / what is missing |
| --- | --- | --- | --- |
| 1 | Deployed from `main` by GitHub Actions with OIDC, HTTPS on CloudFront | **Partial** | `main` (v1.4.0) is live, deployed 2026-11-15. The OIDC deploy is blocked by the AWS account's SCP (`iam:CreateOpenIDConnectProvider` denied), so deploys run from a maintainer machine. This branch is not merged or deployed |
| 2 | BR-1/5/6/8/9 enforced on the server, tested, CI green | **Met** | 293 API integration tests incl. the 50-way concurrency test; CI green on `ce74d85` |
| 3 | No PII leaks | **Met** | `assertNoPII` on every handler test. Fixed in this pass: calendar-feed tokens were written to the http log |
| 4 | Abuse protection | **Met** | WAF + managed rules, stage throttling, quotas, zod everywhere. Added: 20 booking changes an hour per user |
| 5 | Operability | **Met** | Alarms, dashboard, PITR, RUNBOOK (infra tests). Gap (low): the new `NotificationFailures` metric has no alarm |
| 6 | Playwright against the deployed URL, keyboard UI, Lighthouse a11y ≥ 95 | **Partial** | Met locally (Lighthouse 100, axe clean, Playwright above). Not run against a deployed URL because the branch is not deployed |
| 7 | README, DEPLOY, RUNBOOK, SECURITY | **Met** | All present; README test counts updated in this pass |

FreeRoom Global G0 exit ("UMass runs as tenant `umass` with no behaviour change; all v1 tests and
the isolation suite green"): **met locally**. G1 (3 live campuses) needs owner decisions, below.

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

## What blocks launch (owner decisions)

1. **Merge and deploy this branch.** Needs your go-ahead (CLAUDE.md: ask before deploying to AWS).
   Then run Playwright and Lighthouse against the deployed URL to close gate item 6.
2. **Feature flags in prod.** `checkIn`, `reports`, `alerts`, `directions`, `invites` are off in
   prod. Turning on check-in needs a PRD line and door posters.
3. **Open self-sign-up (AUDIT M1)** and **OIDC deploys (AUDIT M2, account SCP)** are still open from
   the November audit.
4. **Live 25Live data and campus SSO** wait on UMass IT credentials; Bedrock search waits on the
   Anthropic use-case form in the Bedrock console.
5. PR #1's title still describes only the first commit (market sizing and PRD).
