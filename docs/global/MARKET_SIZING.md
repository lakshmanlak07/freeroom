# FreeRoom Global: Market Sizing

**Date:** 2026-12-02 · **Companion to:** [PRD-GLOBAL.md](PRD-GLOBAL.md)
**Question:** How many universities in the world could FreeRoom run at, using a schedule system that has an API?

Sourced facts and our estimates are kept apart. Every sourced number links to its source. Many vendor counts are undated marketing claims, so treat them as ±30%.

---

## 1. The answer

| Funnel stage | Institutions | Basis |
|---|---:|---|
| Higher-education institutions worldwide | **~18,500–32,000** | WHED/IAU lists 18,500+. Webometrics ranks ~32,000 (Jan 2026) |
| Use a dedicated room-scheduling product that analysts track | **~3,600** | ListEdTech: 3,572 institutions, mostly North America (Aug 2025) |
| **Technically reachable** with 7 connectors (system has an API or feed with rooms *and* class times) | **~2,300–3,300** | §3 below (estimate) |
| + Reachable through the SIS instead (Ellucian Ethos) | **+500–1,000 unique** | Ellucian has ~3,000 customers. Most overlap with the row above (estimate) |
| + Public timetable feeds (iCal / TimeEdit guest views, with permission) | **+150–400** | Mostly the Nordics and Benelux (estimate, low confidence) |
| **Total technically reachable** | **~3,000–4,500 (≈10–20% of the world)** | |
| Realistic year-1 live campuses | **10–50** | Each school must issue credentials and pass a security review (§4) |

**Bottom line:** about 3,000–4,500 universities run a system FreeRoom could connect to. Roughly 85% of them are in the US, Canada, the UK, Australia, the Nordics, Benelux and France. India and China (about 49,000 colleges combined) have almost no API-accessible scheduling. **The code is not the limit. School-by-school approval is:** no vendor offers access across all its customers, so every campus is a separate IT approval.

---

## 2. Sourced facts

### 2.1 Institution counts
| Scope | Count | Source |
|---|---:|---|
| World (ranked) | ~32,000 | [Webometrics Jan 2026](https://kpru.ac.th/km-web/files/webometrics-ranking-january2026.pdf) |
| World (WHED) | 18,500+ | [WHED via Maastricht](https://library.maastrichtuniversity.nl/database/worldhigher/) |
| US degree-granting | ~3,800 (of 5,760 Title IV) | [NCES 2024-25](https://ies.ed.gov/learn/news/nces-releases-ipeds-fall-2024-provisional-data) |
| UK | 304 providers | [Universities UK 2024-25](https://www.universitiesuk.ac.uk/latest/insights-and-analysis/higher-education-numbers) |
| Europe | ~3,500 HEIs | [ETER 2023](https://link.springer.com/10.1038/s41597-023-02353-2) |
| India | 1,168 universities + 45,473 colleges | [AISHE 2021-22](https://pib.gov.in/PressReleasePage.aspx?PRID=1999713) |
| China | 3,117 regular HEIs | [gov.cn 2024](https://english.www.gov.cn/archive/statistics/202406/23/content_WS6677b9fcc6d0868f4e8e875e.html) |
| Australia | ~43 universities, ~170 providers | [Universities Australia](https://universitiesaustralia.edu.au/policy-submissions/teaching-learning-funding/australian-higher-education/) |

### 2.2 Market share (room scheduling, higher ed)
- ListEdTech, 2022, ~2,500 colleges: **EMS 21%, CollegeNET 25Live 20%, Ad Astra 10%**, NetSimplicity 9%, Leepfrog 4%, Coursedog 3%, Infosilem 3%. ([source](https://listedtech.com/blog/new-category-in-the-portal-room-scheduling))
- ListEdTech, 2025: 3,572 institutions, 92 products. Per-vendor shares are behind its paywall. ([source](https://listedtech.com/scheduling/))
- EDUCAUSE, 2014 data: Series25 32%, Dean Evans/EMS 25%. ([source](https://www.educause.edu/ecar/research-publications/enterprise-application-market-in-higher-education/2016/room-scheduling))

### 2.3 Systems, install base and API

| System | Install base (claim) | Regions | API with rooms + classes | Access model | Connector priority |
|---|---|---|---|---|---|
| **25Live** (CollegeNET) | 1,000+ ([ARTW](https://www.appsruntheworld.com/apps-top-500-software-vendors/collegenet/)) | US, Canada | Yes. XML/JSON REST, Basic auth ([docs](https://knowledge25.knowledgeowl.com/help/authentication)) | School issues a service account | **Built** (v1) |
| **EMS** (Accruent) | 800+ HE ([Ellucian partner page](https://ellucian.com/partners/ems-software-llc)) | US, UK | Yes. REST "Platform Services", JWT client ([docs](https://docs.emssoftware.com/Content/EMSPlatformServices/ConfigurationGuide/ConfigPSinAdminPortal.html)) | School creates the client. **Separately licensed module** | P1 |
| **Astra Schedule** (Ad Astra) | 550+ ([aais.com](https://www.aais.com/company)) | US, Canada | Yes. REST/JSON, session login ([Mapped](https://docs.mapped.com/connectors/ad-astra)) | School account | P1 |
| **Coursedog** | 300+ ([coursedog.com](https://coursedog.com/company/about)) | US | Yes. REST, read-only integration user ([Mapped](https://docs.mapped.com/connectors/coursedog)) | School account | P1 |
| **Syllabus Plus** (TechnologyOne/Scientia) | 150+ universities. "75% of AU, 50% of UK" ([T1 2021](https://technologyonecorp.co.nz/resources/media-releases/technologyone-acquires-scientia-to-accelerate-international-growth)) | AU, NZ, UK | Web Services module. Docs not public | School licence | P2 |
| **CELCAT** | 200+, 30+ countries (vendor claim) | UK, FR, BE | iCal feeds ([Imperial](https://www.imperial.ac.uk/timetabling/view/icalendar/)). No public API found | Public or school | P2 (iCal) |
| **TimeEdit** | 170+ universities | Nordics, Benelux | Yes. REST + SOAP, **public docs** ([developer.timeedit.com](https://developer.timeedit.com)). Public guest views | API key | P2 |
| **Ellucian Ethos** (Banner/Colleague/Anthology) | ~3,000 customers ([Ellucian 2026](https://www.ellucian.com/newsroom/ellucian-achieves-record-saas-adoption-32-institutional-go-lives-2025)) | Global, mostly US | `instructional-events` (meeting pattern + room) | School API key → JWT | P2 (SIS fallback) |
| Mazévo, Infosilem, UniTime, Workday Student, PeopleSoft | Small or unknown | — | Partial or unknown | School | P3 / on request |
| Microsoft Graph rooms, Google resource calendars | Huge | Global | Rooms + busy times. **Classes usually missing** | Tenant admin consent | Supplement only (§3) |
| LibCal (Springshare) | 3,600+ libraries | Global | Study rooms, OAuth | Library admin | P3 (study-room add-on) |

**Standards:** no higher-ed room or timetable standard exists. OneRoster is K-12 rosters. iCalendar is the only common format in practice.

---

## 3. Our estimates and the math

**Connector reach** (vendor claims, adjusted):
| Connector | Claim | HE campuses we count | Why |
|---|---:|---:|---|
| 25Live | 1,000+ | 700–1,000 | The claim includes some non-campus clients |
| EMS | 800+ HE | 500–800 | Platform Services is an extra licence, so not every customer has it |
| Ad Astra | 550 | 450–550 | |
| Coursedog | 300 | 250–300 | |
| Syllabus Plus | 150–450 | 150–300 | "450+" is unverified |
| CELCAT | 200 | 100–200 | Only where the school will publish iCal |
| TimeEdit | 170 | 150–170 | |
| **Sum** | | **~2,300–3,300** | Little overlap: schools run one scheduler |

**Why Microsoft/Google do not count on their own:** BR-1 needs every class in every room. Schools rarely put classes into room mailboxes, so a Graph-only tenant would offer bookings over real lectures. Graph/Google can *add* ad-hoc meetings to a tenant whose class data comes from a scheduler or SIS. They cannot be the only source. This rule is the PRD's **Class Data Gate** (PRD-GLOBAL BR-12).

**By region** (estimate, technically reachable):
| Region | Reachable | Main connectors |
|---|---:|---|
| US + Canada | 2,000–2,800 | 25Live, EMS, Ad Astra, Coursedog, Ethos |
| UK + Ireland | 150–250 | Syllabus Plus, CELCAT, EMS |
| Australia + NZ | 40–60 | Syllabus Plus |
| Nordics + Benelux | 150–250 | TimeEdit |
| France + rest of EU | 100–300 | CELCAT, TimeEdit, Untis, HIS (DE, not researched) |
| India, China, LatAm, Africa, Middle East | <200 | No meaningful install base found. Spreadsheets or homegrown ERPs |

---

## 4. Why "reachable" ≠ "live"

1. **One credential per campus, always.** Every vendor above hands out API access per institution. None has a multi-tenant partner API, so each campus means a request to its IT department.
2. **Security reviews:** in the US the HECVAT questionnaire, and often a SOC 2 report. In the EU a GDPR DPIA plus a data processing agreement. In the UK the same under UK GDPR. These take 1–6 months per school.
3. **Policy:** many schools do not want students holding rooms through an unofficial channel. PRD v1 assumption 10 ("informational, not official") helps but does not remove this.
4. **Licensing:** EMS Platform Services and Syllabus Plus Web Services cost the school extra.

**Realistic ramp:** year 1, 10–50 campuses (warm intros, student-government sponsors, TimeEdit public data). Year 2, 100–300 if a vendor partnership lands (CollegeNET or Accruent marketplace listing) and SOC 2 is done.

## 5. Open research items
- ListEdTech paid portal: current per-vendor counts. This is the best single number to buy.
- Gartner "Market Guide for HE Academic Scheduling & Timetabling" (2026-04).
- Germany (HIS, campusonline) and Latin America (TOTVS, local SIS): not researched.
- Re-verify the undated claims: Syllabus Plus 450+, CELCAT 200+, TimeEdit 170+.
