# FreeRoom Global: Product Requirements Document

**Version:** 0.1 (proposal) · **Date:** 2026-12-02 · **Status:** Draft for decision
**Builds on:** [docs/PRD.md](../PRD.md) (v1, single campus). This document does not change that PRD. Every v1 business rule (BR-1 … BR-10) still holds, now **per tenant**.
**Market data:** [MARKET_SIZING.md](MARKET_SIZING.md)

---

## 0. Executive summary

| Question | Answer |
|---|---|
| How many universities could we serve? | **~3,000–4,500 technically reachable.** That is 10–20% of the world's ~18.5k–32k HEIs, mostly in the US/Canada, UK, Australia, the Nordics, Benelux and France. |
| How many in year 1? | **10–50 live campuses.** Each needs its own API credential and IT security review. |
| How much engineering? | **~33–39 engineer-weeks** for the full platform (multi-tenant + 7 connectors + multi-region + compliance work). That is **~8–9 months solo, or ~4–5 months with 2 engineers.** A beta for the first 3–5 campuses takes **~12–14 weeks solo**. |
| What else does it need? | A SOC 2 Type II audit (6–12 months, ~$20–60k), HECVAT answers, a GDPR DPA/DPIA kit, legal terms, and someone running campus partnerships. **That is the real critical path, not the code.** |
| Biggest product risk | BR-1 depends on complete class data. A campus whose system cannot export classes **cannot launch** (the Class Data Gate, BR-12). |

---

## 1. Summary

FreeRoom Global turns the single-campus v1 (UMass, 25Live, America/New_York) into a **multi-tenant platform**. Any university whose room or timetable system has an API or feed can be onboarded as a tenant. Each tenant gets its own subdomain, SSO, timezone, language, buildings map and schedule connector. Reservations, claims, invites and directions work exactly as in v1.

### 1.1 Goals
| # | Goal | Metric |
|---|---|---|
| GG1 | Onboard a campus without code changes | A new tenant on an existing connector goes live in ≤ 2 engineer-days after its credentials arrive |
| GG2 | Keep v1 guarantees everywhere | 0 reservations overlapping a class and 0 double bookings in every tenant (same tests, run per connector) |
| GG3 | Hard tenant isolation | 0 cross-tenant reads or writes. Automated isolation suite in CI |
| GG4 | Coverage | Connectors for systems covering ≥ 2,300 institutions (25Live, EMS, Ad Astra, Coursedog, TimeEdit, Syllabus Plus, iCal) |
| GG5 | Residency | EU and AU tenant data stays in-region |
| GG6 | Scale | 300 tenants, 100k rooms and 1M users without an architecture change |

### 1.2 Non-goals
- Writing back to any campus system. All connectors stay read-only.
- Campuses with no machine-readable class data (spreadsheets, PDFs). A manual CSV upload exists for **rooms only**, never in place of live class data (BR-12).
- China (PIPL, ICP licence, no AWS global regions) and Russia. Revisit later.
- Native mobile apps (the PWA continues).
- Scraping without the university's written permission.

---

## 2. Users and roles

The v1 roles (Student, Faculty/Staff, Tutor, Admin) stay **scoped to one tenant**. Two roles are new:

| Role | Who | Can |
|---|---|---|
| **Campus Admin** | A named contact at the university (IT or facilities) | Configure their tenant: SSO, connector credentials, building map, room category filter, quotas, branding. See sync health, the audit log and abuse reports for their tenant only |
| **Platform Operator** | FreeRoom staff | Create and suspend tenants, view health across tenants. **No access to tenant PII.** Emergency access is audited and time-boxed |

A user belongs to exactly one tenant. A person at two universities has two accounts.

---

## 3. Business rules

All v1 rules apply per tenant. Changes and additions:

**BR-1 (amended): classes come from the tenant's connector.** The overlap check runs against that tenant's class cache. The staleness thresholds (`CLASS_CACHE_MAX_STALENESS` 15 min, fail closed after 6 h) become per-connector config. A slow connector (for example a nightly iCal feed) must set a stricter fail-closed window, or it cannot launch.

**BR-5 (amended): the University ID HMAC is scoped by tenant.** `HMAC(pepper, tenantId + ":" + universityId)`. The ID format regex becomes tenant config (v1 uses `^[0-9A-Za-z]{5,12}$`). Some campuses register with SSO only and collect no ID.

**BR-10 (amended): time.** Times are stored in UTC. They are displayed, and grouped into days, in the **tenant's IANA timezone**. Slots stay 15 minutes. DST tests run for at least the 5 launch timezones: America/New_York, America/Los_Angeles, Europe/London, Europe/Stockholm and Australia/Sydney.

**BR-11 (new): tenant isolation.** Every stored item belongs to exactly one tenant, and the tenant is part of its key. The tenant comes from the verified token, never from the request body or path. If the token's tenant and the host's tenant differ, the API returns `403 TENANT_MISMATCH`.

**BR-12 (new): Class Data Gate.** A tenant can switch to `LIVE` only when its connector reports `classes: complete` for every room FreeRoom shows. Until then it can run in `PREVIEW` (browse only, reservations off). Rooms without class coverage are hidden.

**BR-13 (new): data residency.** A tenant is pinned to one home region when it is created (`us`, `eu` or `au`). Its users, reservations, contact data, logs and backups never leave that region. Only the tenant directory is global: slug, name, region and IdP metadata URL, no PII.

**BR-14 (new): connector credentials.** They are stored per tenant in the home region's Secrets Manager. They are never returned by any API and never logged, and only the sync role can read them. They can be rotated without downtime.

New error codes (to add to PRD §7 once approved): `TENANT_NOT_FOUND`, `TENANT_MISMATCH`, `TENANT_SUSPENDED`, `TENANT_PREVIEW_ONLY`.

---

## 4. Connectors

### 4.1 Connector contract
The v1 `ScheduleSource` interface (`services/api/src/twentyfive/source.ts`) is already the right place to plug in. It grows into:

```ts
interface ScheduleSource {
  readonly name: string;                    // '25live' | 'ems' | 'adastra' | ...
  readonly capabilities: {
    classes: 'complete' | 'partial' | 'none'; // drives the Class Data Gate (BR-12)
    roomMetadata: boolean;                  // capacity / equipment available
    incremental: boolean;                   // can fetch "changed since"
    minPollMinutes: number;
  };
  listBuildings(): Promise<SourceBuilding[]>;
  listRooms(): Promise<SourceRoom[]>;
  listEvents(roomIds: readonly string[], from: Date, to: Date): Promise<ClassEvent[]>;
  healthCheck(): Promise<{ ok: boolean; detail?: string }>; // used by the onboarding wizard
}
```

Each connector keeps its field mapping in its own `mapper.ts` (the v1 rule) and has fixture-based contract tests. One shared **connector conformance suite** runs against every connector. It covers overlap, cancellation, DST, pagination, 429 handling and malformed data. `twentyfiveLiveId` on `SourceRoom` becomes a generic `sourceId: string`.

### 4.2 Connector roadmap
| P | Connector | Reach (est.) | Protocol / auth | Effort | Blocker |
|---|---|---:|---|---:|---|
| P0 | 25Live (activate the real one) | 700–1,000 | REST, Basic | 1 wk | A campus credential |
| P1 | EMS Platform Services | 500–800 | REST, JWT client | 2 wk | Sandbox access (separately licensed module) |
| P1 | Ad Astra | 450–550 | REST, session | 1.5 wk | Sandbox access |
| P1 | Coursedog | 250–300 | REST, session token | 1.5 wk | Sandbox access |
| P2 | TimeEdit | 150–170 | REST/SOAP, API key, public docs | 1.5 wk | None (best first non-US target) |
| P2 | Generic iCal (CELCAT, Mazévo, public timetables) | 100–400 | iCalendar, one feed per room | 1 wk | Feeds must be per room and kept current |
| P2 | Syllabus Plus | 150–300 | Web Services, docs not public | 2 wk | Vendor docs |
| P2 | Ellucian Ethos (SIS fallback) | +500–1,000 | REST, API key → JWT | 2 wk | Sections only, no ad-hoc events, so combine with Graph |
| P3 | Microsoft Graph / Google Calendar | supplement only | App-only consent | 1.5 wk each | Never the only source |
| P3 | LibCal | study rooms | OAuth client credentials | 1 wk | Separate product question |

**Combined sources:** a tenant may combine sources, for example Ethos for classes plus Graph for meetings. Events from any source block the room. Rooms come from exactly one primary source.

---

## 5. Architecture changes

### 5.1 Tenancy model: shared table, keyed by tenant
Each region has one DynamoDB table shared by all its tenants. Every key gets a `T#{tenantId}#` prefix. In v1 all key strings are built only in `services/api/src/data/keys.ts`, so the change is one file plus a required `tenantId` argument, and the compiler finds every caller. A test asserts that every generated key starts with `T#`.

Why not one stack per tenant: 300+ stacks would hit CloudFormation and account limits, multiply cost, and make deploys take hours. The cost of sharing is noisy neighbours. Mitigations: a sync token bucket per tenant, WAF rate keys per tenant, and the option to move a very large tenant to its own table later.

IAM: Lambdas that act for a user get `dynamodb:LeadingKeys` conditions on `T#{tenant}#*` through session tags, so a code bug cannot cross tenants.

### 5.2 Routing
- `{slug}.freeroom.app` goes to one CloudFront distribution with a wildcard certificate, which serves the SPA. The SPA reads `/tenant.json` for its host: name, theme, timezone, locale, IdPs and the regional API URL.
- The API is per region (`api.us.freeroom.app`, `api.eu…`, `api.au…`). The JWT's `tenant` claim must match the host's tenant (BR-11).
- A small **global tenant directory** (a DynamoDB global table) maps slug → region, status and public config. It holds no PII.

### 5.3 Identity
- One Cognito user pool per region. Each tenant adds a SAML or OIDC IdP. Login starts with "Enter your university email". The email domain picks the tenant and its IdP (home-realm discovery).
- The pre-token Lambda (v1 `preToken.ts`) adds `tenant` and `role` claims, and rejects a user whose IdP does not belong to that tenant.
- The v1 email/password + University ID registration stays as a per-tenant toggle, for pilots that start before SSO is approved.
- **To verify:** Cognito's per-pool limit on identity providers. If it is too low for one region, split tenants across several pools (for example one pool per ~200 tenants).

### 5.4 Sync at scale
- v1 runs one sync Lambda on a schedule with `reservedConcurrency=1`.
- Global: EventBridge Scheduler triggers a **fan-out Lambda**, which queues one SQS message per (tenant, building). **Sync workers** consume the queue (concurrency around 50). Each tenant has its own token bucket in DynamoDB, so one tenant's 429s do not slow the others.
- Priority: today and tomorrow first (the v1 rule), then active hours in the *tenant's* timezone. A Sydney tenant syncs hardest while the US sleeps.
- Staleness metrics per tenant (CloudWatch dimension `tenant`), with alarms routed to the Platform Operator and that tenant's Campus Admin.

### 5.5 Campus data the connectors don't provide
- **Building coordinates and entrances** are hand-coded in v1 (`campus.ts`). Global: import building footprints from OpenStreetMap (ODbL, attribution required), then the Campus Admin confirms or edits them in an admin map editor. Entrances (used for directions) are optional per building.
- **Room filter:** v1 assumption 9 (show only general-purpose classrooms) becomes a per-tenant filter on the connector's room types and categories.

### 5.6 Internationalisation
- Dates and times use native `Intl.DateTimeFormat` with the tenant's locale and timezone. 12h or 24h follows the locale.
- UI strings move into message catalogs. Launch languages: English, Swedish, Dutch and French (the TimeEdit and CELCAT markets). German and Spanish come later.
- Right-to-left layout is out of scope.
- Accessibility: WCAG 2.2 AA (v1) also meets EN 301 549 for EU public bodies. Publish a VPAT/ACR.

### 5.7 Multi-region
- The same CDK app is deployed once per region (`us-east-1`, `eu-central-1`, `ap-southeast-2`). **This changes the CLAUDE.md "ONE CDK stack" convention** to "one stack per region", so it needs the owner's approval.
- Bedrock NL search uses an in-region model or is turned off per tenant. No cross-region inference for EU tenants unless the DPA allows it.
- Amazon Location: an in-region map resource with OSM-based tiles.

---

## 6. Data model changes (vs v1 §6.2)

| Item | v1 key | Global key |
|---|---|---|
| Every item | `ROOM#…`, `RES#…`, `USER#…` | `T#{tenant}#ROOM#…`, `T#{tenant}#RES#…`, `T#{tenant}#USER#…` |
| GSI partition keys | `CATALOG`, `SWEEP#RES` | `T#{tenant}#CATALOG`. The sweeper GSI stays one per region (`SWEEP#RES`), and each item carries `tenantId` |
| University ID index | `UID#{hmac}` | `T#{tenant}#UID#{hmac(tenant:id)}` |
| New: tenant config | — | `TENANT#{id}` / `CONFIG` (timezone, locale, quotas, filters, IdPs, connector type, status) |
| New: connector state | `SYNC#{source}` | `T#{tenant}#SYNC#{source}` |

**Migrating UMass (tenant #1):** a one-off script copies the v1 items into `T#umass#` keys with conditional writes, runs a verification diff, then switches traffic. Rollback: the v1 items stay untouched for 14 days.

---

## 7. API changes

- All v1 routes keep their paths. The tenant comes from the token and the host.
- New public routes: `GET /tenant` (public config for the SPA) and `GET /discover?domain=` (email domain → tenant slug + IdP). It takes **the domain only**, never the full email, so no PII goes in the URL.
- New Campus Admin routes: `GET/PUT /admin/tenant`, `PUT /admin/connector` (credentials are write-only), `POST /admin/connector/test`, `GET /admin/sync-health`, `GET/PUT /admin/buildings`, `POST /admin/go-live` (enforces BR-12).
- New Platform Operator routes: `POST /ops/tenants`, `PUT /ops/tenants/{id}/status`.
- Every handler test keeps `assertNoPII` and adds `assertTenantScoped`: a response for tenant A never contains tenant B's ids.

---

## 8. Campus onboarding flow

| Step | Owner | Typical time |
|---|---|---|
| 1. Find a sponsor (student government, library, facilities) | FreeRoom partnerships | weeks |
| 2. Security review: HECVAT, SOC 2 report, GDPR DPA + DPIA | University IT + FreeRoom | 1–6 months |
| 3. Create the tenant in `PREVIEW` (slug, region, timezone, locale) | Platform Operator | minutes |
| 4. Enter the connector credential; `connector/test` passes | Campus Admin | 1 day |
| 5. First sync. Filter rooms. Import buildings from OSM and confirm them | Campus Admin | 1–3 days |
| 6. Set up SSO (SAML/OIDC metadata exchange) | Campus IT | 1–4 weeks |
| 7. Pass the Class Data Gate, then switch to `LIVE` | System (BR-12) + Campus Admin | instant |
| 8. Launch announcement and feedback channel | Sponsor | — |

The target is self-serve steps 3–7. Steps 1–2 stay human.

---

## 9. Security, privacy, compliance

| Area | Requirement |
|---|---|
| US: FERPA | FreeRoom acts as a "school official" under contract. Class titles and room schedules are generally not education records, but **instructor names and section enrollment may be**. Hide them by default; each tenant can turn them on. |
| EU/UK: GDPR | DPA template, sub-processor list (AWS, SES), DPIA template, data kept in `eu-central-1`, a data-subject request endpoint (export/delete), retention as in v1 §9. |
| India: DPDP Act 2023 | Not a launch market. Review before any Indian tenant. |
| Australia: Privacy Act / APPs | Data kept in `ap-southeast-2`. |
| Certifications | SOC 2 Type II (most US campuses ask for it), HECVAT Full, VPAT/ACR, a yearly pen test. |
| Secrets | Connector credentials per tenant (BR-14). KMS keys per region for contact data. One pepper per region. |
| Isolation testing | A CI suite creates 2 tenants and calls every route with the tokens and hosts swapped (extends v1 `adversarial.test.ts`). |
| Abuse | WAF rate rule keyed on tenant + IP. Per-tenant quotas (the v1 SSM parameters become tenant config). |

---

## 10. Non-functional requirements at scale

| Area | Target |
|---|---|
| Scale | 300 tenants, 100k rooms, 1M registered users, 50k daily active users at peak |
| Sync | 14-day window refreshed at least every 10 min in active hours, per tenant (as in v1) |
| Latency | v1 targets (p95 search < 300 ms, create < 600 ms) in every region |
| Availability | 99.9% per region. A region outage affects only that region's tenants |
| Cost | Target ≤ $15 per tenant per month in AWS at median campus size (shared DynamoDB on-demand, Lambda, shared CloudFront). Check in beta |
| Observability | All v1 metrics get a `tenant` dimension. Per-tenant status on a public status page |

---

## 11. Effort estimate

Assumes one senior engineer working with Claude Code at the v1 pace. v1 is ~24k lines of TypeScript.

| # | Work package | Eng-weeks | Notes |
|---|---|---:|---|
| W1 | Tenancy core: tenant key prefix in `keys.ts`, tenant config, tenant from token, isolation tests, UMass migration | 3–4 | Tractable because `keys.ts` is the only place keys are built |
| W2 | Timezone and locale per tenant: replace `CAMPUS_TZ` and its helpers (~130 references across domain, API, web and ics) with an injected tenant timezone; DST tests | 1.5–2 | The domain stays pure: the timezone is passed in, like `now` |
| W3 | Identity: home-realm discovery, multi-IdP Cognito, tenant claim in the pre-token Lambda, per-tenant ID rules | 2–3 | |
| W4 | Connector framework: capabilities, conformance suite, fan-out sync, per-tenant token buckets, health checks | 3 | |
| W5 | Connectors P0–P2 (live 25Live, EMS, Ad Astra, Coursedog, TimeEdit, iCal, Syllabus Plus, Ethos) | 12–13 | Each is blocked on a sandbox; they can run in parallel |
| W6 | Campus Admin console, onboarding wizard, OSM building import and editor | 3–4 | |
| W7 | i18n: message catalogs, 4 languages (translation outsourced), locale formats | 2 | |
| W8 | Multi-region: CDK per region, global tenant directory, routing, residency tests | 2–3 | |
| W9 | Compliance engineering: data-subject export/delete, audit hardening, evidence for SOC 2 controls, HECVAT | 3 | The audit itself runs 6–12 months alongside |
| W10 | Operations at scale: per-tenant dashboards and alarms, status page, support runbooks | 1.5–2 | |
| | **Total** | **~33–39** | **≈ 8–9 months solo, or 4–5 months with 2 engineers** |

**Beta cut (first 3–5 campuses):** W1 + W2 + W3 (SSO toggle only) + W4 + live 25Live + one more connector + a minimal admin console comes to **~12–14 engineer-weeks**, in one region (us-east-1) and English only. A Nordic TimeEdit campus needs EU residency (W8), so either pull W8 into the beta or pick a second US campus instead.

**Non-engineering cost (rough, year 1):** SOC 2 Type II audit and tooling $20–60k. Legal (terms, DPA, privacy policy for US/EU/UK/AU) $10–30k. Translation $2–5k. AWS for 50 tenants under $1k/month. Partnerships and sales: at least half a full-time person.

---

## 12. Phases and exit criteria

| Phase | Scope | Exit criteria |
|---|---|---|
| **G0 Foundations** | W1, W2 | UMass runs as tenant `umass` with no behaviour change. All v1 tests and the isolation suite are green |
| **G1 Beta** | W3, W4, live 25Live, a second connector, minimal admin | 3 campuses `LIVE`, each passing the connector conformance suite. 0 BR-1/BR-8 violations over 4 weeks |
| **G2 US scale** | EMS, Ad Astra, Coursedog, full admin console and onboarding wizard | A new tenant on an existing connector goes live in ≤ 2 engineer-days. 25 campuses |
| **G3 International** | W7, W8, iCal, TimeEdit, Syllabus Plus | EU and AU regions live, residency tests green. First UK, Nordic and AU campuses |
| **G4 Enterprise-ready** | W9, W10, Ethos, Graph/Google supplements, SOC 2 Type II report | SOC 2 report issued. 100+ campuses in the pipeline |

The v1 workflow rules still apply: each phase ends with all checks green and a commit, and business-rule tests come first.

---

## 13. Business model (options; needs a decision)
1. **Free for students, paid by the campus:** an annual licence per student FTE (for example $0.25–1 per student per year). This fits the IT review and pays for SOC 2. Slowest sales.
2. **Free, student-led pilots** on public timetables only (TimeEdit guest views, iCal). Fast reach, but no revenue, and a fragile legal position without written permission.
3. **Vendor partnership:** list FreeRoom in the CollegeNET, Accruent or TimeEdit marketplaces as a student-facing add-on. This is the biggest lever on the one-credential-per-campus problem.

Recommendation: start with option 2 at 1–2 friendly campuses to prove it, then sell option 1, and pursue option 3 in parallel from G2.

---

## 14. Risks

| Risk | Impact | Mitigation |
|---|---|---|
| IT security reviews stall onboarding | Few campuses live | SOC 2 early, a HECVAT ready to send, read-only scope, no PII in connectors |
| A connector's API differs from its docs, or there is no sandbox | Delays per connector | Build against a real pilot campus. Contract tests from recorded fixtures |
| Incomplete class data | BR-1 violations, lost trust | Class Data Gate (BR-12), fail-closed staleness, per-tenant conflict metrics |
| Vendors see FreeRoom as a competitor (EMS and 25Live sell student booking) | Access refused | Position FreeRoom as read-only discovery; pursue partnerships |
| Data leaks between tenants | Fatal | Key prefix, IAM LeadingKeys, isolation suite, pen test |
| Universities forbid unofficial room holds | No launch | Keep the "informational, not official" framing; offer an official mode later |
| Cost per tenant grows with sync volume | Margin | Incremental sync where supported; slower polling off-hours |

---

## 15. Decisions needed from the owner
1. Approve the shared multi-tenant model and **"one CDK stack per region"** (changes a CLAUDE.md convention).
2. Choose the business model (§13) and decide whether to start SOC 2 now.
3. Pick the 3 beta campuses. Is UMass 25Live access still pending?
4. Launch regions: US only for the beta, or US + EU?
5. Hide instructor names by default (FERPA caution)?
6. Buy ListEdTech portal data to firm up the market numbers?

## 16. KPIs
- Campuses `LIVE`, campuses in the pipeline, average days from credential to `LIVE`.
- Weekly active users per tenant, reservations per active room.
- BR-1/BR-8 violations (target 0), p95 sync staleness per tenant, cross-tenant incidents (target 0).
