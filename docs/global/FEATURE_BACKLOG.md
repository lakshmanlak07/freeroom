# FreeRoom: 50 feature ideas, from research

**Date:** 2026-12-08 · **Companion to:** [PRD-GLOBAL.md](PRD-GLOBAL.md)

These are proposals, not commitments. None is built. Each idea is tagged with the evidence behind it:

- **[C]** a competitor or similar product ships it
- **[U]** users ask for it or complain about the gap
- **[D]** published numbers support it
- **[I]** our own inference, with no outside evidence found

Effort is for one engineer on the current codebase: **S** = up to 3 days, **M** = 1–2 weeks, **L** = 3 weeks or more.

Limits of the research: Reddit threads and app-store review text could not be retrieved, so the student voice comes from library studies and campus news. Several sources were read only as search summaries and are marked *unverified* in §3.

---

## 1. Build these first

| # | Feature | Why first |
|---|---|---|
| 1 | QR check-in | Booked-but-empty rooms are the best-documented problem in this market, and every later fix needs a check-in signal |
| 2 | Auto-release after 15 minutes | Turns check-in into freed rooms. 15 minutes is the rule most libraries already use |
| 8 | "Is this room really free?" reports | A wrong "free" is the fastest way to lose trust, and class data alone cannot see a locked door |
| 14 | "Tell me when a room opens" alerts | Low effort, and already on the v1.1 list as "follows" |
| 15 | "Free for how long" filter | Students cannot tell whether a room will stay free. The data is already in the timeline |
| 13 | Favourite rooms | Small, and it makes alerts and the home screen more useful |
| 28 | Extend my booking | Students want blocks longer than the cap when nobody else is waiting |
| 50 | Utilization analytics for the campus | It is what a university would pay for (PRD-GLOBAL §13, option 1) |
| 41 | Sensory-friendly room filter | Several universities run such rooms, and no map filter for them was found |
| 48 | LibCal connector | 3,600+ libraries use LibCal, and it puts study rooms next to classrooms |

---

## 2. The 50 ideas

### A. Check-in and ghost bookings

| # | Feature | What it does | Evidence | Effort |
|---|---|---|---|---|
| 1 | QR check-in | Each room has a QR code on the door. Scanning it within the check-in window confirms you arrived | [C] LibCal Seats, EMS room signs, Teams Rooms · [D] up to 40% of booked rooms go unused (Google, 2018) | M |
| 2 | Auto-release on no-show | No check-in 15 minutes after the start releases the room and tells the people waiting | [C] Robin, Envoy, Teams Rooms, MazeMap · [D] 15-minute forfeit is the common library rule (Wisconsin, VCU) | S (after 1) |
| 3 | End early | One tap releases the rest of your booking | [C] EMS room sign | S |
| 4 | No-show strikes | Three no-shows in 30 days pause new bookings for a week | [C] Robin's strike policy (for recurring series) | S (after 2) |
| 5 | "Running late" hold | One 10-minute extension of the check-in window, once per booking | [I] softens auto-release | S |
| 6 | Automatic check-in on arrival | The native app checks you in when you reach the building. Location stays on the device | [I] the native app already has location for reminders | M |
| 7 | Door QR poster generator | Campus admins print a poster per room with its QR code and a short link | [C] LibCal prints QR codes with a short-URL fallback | S |

### B. Reality checks

| # | Feature | What it does | Evidence | Effort |
|---|---|---|---|---|
| 8 | "Is this room really free?" | Anyone on site can report empty, occupied or locked. Reports expire after 30 minutes | [C] UTD Rooms lets students mark rooms open · [D] almost 30% of real occupancy was in unbooked rooms (Malmö, 2025) | M |
| 9 | "Someone is in my room" | A guided flow: show your booking, a polite script, and a report button if it fails | [U] libraries publish FAQs for exactly this (Kansas, Wolverhampton) | S |
| 10 | Building opening hours | A room in a locked building is never shown as free | [U] students cannot tell whether a classroom is usable (NC State) | M |
| 11 | Room problem reports | "Projector broken", "no chairs": sent to the Campus Admin, shown as a badge | [I] | S |
| 12 | Report reliability | Weight reports by how often a reporter was right, to resist pranks | [I] needed once 8 exists | M |

### C. Finding a room

| # | Feature | What it does | Evidence | Effort |
|---|---|---|---|---|
| 13 | Favourite rooms and buildings | Pin rooms; they appear first | [C] planned by Spots (Waterloo) | S |
| 14 | "Tell me when a room opens" | Alert for a room, building or filter when something frees up | [C] planned by Spots · on the v1.1 list as "follows" | M |
| 15 | "Free for how long" filter | Filter and sort by how long the room stays free | [C] proposed for Freerooms (UNSW) · [U] students fear being evicted mid-session (NC State) | S |
| 16 | Week view and look-ahead | Plan several days ahead | [C] Waterloo's portal shows today plus three days · [U] students want to book further ahead (Guelph) | M |
| 17 | "Free until my next class" | Import your timetable (.ics) and see rooms near your next class | [C] planned by Spots | M |
| 18 | "Just find me a room" | One tap: the best free room near you for your usual group size | [I] | S |
| 19 | "Usually free at this time" | A hint from past bookings and reports | [C] UTD Rooms estimates busy times from class data | M |
| 20 | Room photos | A photo of each room, uploaded by the Campus Admin | [C] AccessAble guides carry photos | S |
| 21 | Richer room details | Outlets, noise level, daylight, movable furniture, food allowed | [C] Spacefinder (Cambridge, Leeds) · [U] 11.5% of comments at one library asked for outlets (John Jay, unverified) | M |
| 22 | Filter by room type | Seminar room, lecture hall, computer lab | [C] proposed for Freerooms | S |
| 23 | Nearby amenities | Printers, water, food, toilets near the room | [I] | M |
| 24 | Home-screen widget | "Free near me now" without opening the app | [I] | M |
| 25 | Live room card | A shareable card with the room's current status and directions | [I] builds on invites | S |

### D. Booking

| # | Feature | What it does | Evidence | Effort |
|---|---|---|---|---|
| 26 | Recurring bookings | The same room weekly, each occurrence confirmed separately | [U] tutors and study groups; out of scope in v1 | L |
| 27 | Waitlist for a slot | Join a queue for a booked slot; first in line is offered it when it frees | [I] complements claims | M |
| 28 | Extend my booking | One tap adds 30 minutes if the next slot is free | [U] students want blocks longer than 2 hours (Guelph) | S |
| 29 | Shrink my booking | Release the first or last part and keep the rest | [I] | S |
| 30 | Walk-up booking | Scan the door QR and book the room for the next hour | [C] EMS kiosk booking | S (after 1) |
| 31 | Weekly fairness caps | A weekly hour limit and a peak-time limit per person | [C] VCU: 2 h per booking, 6 h per week · [U] ghost all-day bookings (CU Anschutz) | S |
| 32 | Last-minute bookings are free | A booking made under 30 minutes before start does not count against your quota | [U] groups at their limit cannot use an empty room (Saskatchewan Polytechnic) | S |
| 33 | Shared group quota | Members pool their hours for one longer session | [I] | M |
| 34 | Exam-season mode | Shorter caps, more rooms opened, set per campus by date | [U] demand peaks: every room full in 221 half-hours in one semester (VCU, 2010) | M |
| 35 | Club and society accounts | Verified organisations book with their own limits | [C] planned by Freerooms | L |

### E. Live occupancy

| # | Feature | What it does | Evidence | Effort |
|---|---|---|---|---|
| 36 | Busyness from sensors | Show how full a building is, from the campus's Wi-Fi or sensor system | [C] Occuspace/Waitz, Density · [U] live capacity wanted (Leeds, unverified) · accuracy claims are vendor-sourced | L |
| 37 | "People here now" | Optional headcount from check-ins | [I] cheap stand-in for 36 | S (after 1) |
| 38 | Door display mode | A page per room for a tablet or e-ink sign: status, next class, QR | [C] Joan, EMS room signs | M |

### F. Accessibility and inclusion

| # | Feature | What it does | Evidence | Effort |
|---|---|---|---|---|
| 39 | Step-free indoor routes | Routes that avoid stairs, with lift locations | [C] MazeMap | L |
| 40 | Hearing loop status | Which rooms have a hearing loop, with a "last checked" date | [C] AccessAble · [U] a listed loop was found not working (Queen's Belfast) | S |
| 41 | Sensory-friendly rooms | A filter for low-stimulation rooms | [C] York, Colorado State, VCU run such rooms; no map filter found | S |
| 42 | Spoken directions | Turn-by-turn audio and a screen-reader route summary | [C] MazeMap | M |
| 43 | Access guide per room | Door width, adjustable desks, nearest accessible toilet | [C] AccessAble covers 400 teaching spaces at York | M |
| 44 | More languages | Beyond the four launch languages, plus right-to-left layout | [I] needed for global reach | M |

### G. Integrations

| # | Feature | What it does | Evidence | Effort |
|---|---|---|---|---|
| 45 | Calendar subscription | A private feed of my bookings for Google, Outlook or Apple Calendar | [C] MazeMap syncs with Outlook and Google | S |
| 46 | LMS link | Open FreeRoom from Canvas or Moodle for a group project | [I] | L |
| 47 | Chat bot | "/freeroom near CS for 4" in Slack, Teams or Discord | [I] | M |
| 48 | LibCal connector | Library study rooms shown next to classrooms | [D] 3,600+ libraries use LibCal · [U] study rooms are the scarce resource | M |
| 49 | Public API and embed | A read-only availability API and a widget for university sites and signage | [C] Waterloo adopted a student tool into its official portal | M |

### H. For the campus

| # | Feature | What it does | Evidence | Effort |
|---|---|---|---|---|
| 50 | Utilization analytics | No-show rate, peak demand, searches that found nothing, rooms too big for their groups | [C] Google room insights, Density, Skedda · [D] classrooms are used about 49% of a standard week (Ad Astra, 2016, unverified) | L |

---

## 3. Sources

**Numbers**
- Up to 40% of booked rooms go unused: [Google Workspace Updates, 2018](https://workspaceupdates.googleblog.com/2018/08/manage-meeting-rooms-efficiently.html). Internal study, method not given.
- About one third of booked time unoccupied; almost 30% of occupancy in unbooked rooms (Malmö University, 7 rooms, 2025): [secondary article](https://propmodo.com/machine-learning-is-finding-more-signal-in-the-sensors-buildings-already-have/), [paper](https://www.sciencedirect.com/science/article/pii/S2542660525002914). The paper itself was not opened.
- VCU study rooms, first semester (2010): 16,126 reservations, all 29 rooms full in 221 half-hour periods, forfeit after 15 minutes: [C&RL News](https://crln.acrl.org/index.php/crlnews/article/view/8722/9232).
- 15-minute no-show rule: [Wisconsin library policy](https://www.library.wisc.edu/locations/library-study-rooms/policies/).
- Classroom utilization about 49% of a standard week: [Ad Astra HESI summary, 2016](https://www.insidehighered.com/sites/default/server_files/files/HESI%20Executive%20Summary%20092616%20(1).pdf). *Unverified (search summary).*

**Products**
- [Spots (Waterloo)](https://github.com/notAkki/spots) · [Waterloo portal "Open Classrooms"](https://cs.uwaterloo.ca/news/student-portal-collaborates-student-developers) · [Freerooms (UNSW)](https://github.com/devsoc-unsw/freerooms) · [UTD Rooms](https://utdmercury.com/?p=20783)
- [LibCal Seats](https://blog.springshare.com/2020/07/13/libcal-seats-is-just-around-the-corner) · [EMS room sign check-in](https://help.accruent.com/ems/Content/EMSRoomSignApp/ConfigurationGuide/ConfigCheckInFunct.html) · [Teams Rooms check-in](https://learn.microsoft.com/en-us/microsoftteams/devices/check-in-and-auto-release) · [Envoy Rooms](https://help.envoy.com/en/articles/3614009-managing-your-rooms) · [Robin](https://support.robinpowered.com/hc/en-us/articles/360032675532) (*search summary only*)
- [Occuspace/Waitz at McGill](https://reporter.mcgill.ca/know-before-you-go-with-waitz/) · [Density](https://density.io/resources/6-ways-occupancy-sensors-change-the-game) · [Joan](https://getjoan.com/joan-vs-skedda/)
- [MazeMap accessibility](https://mazemap.com/accessibility) (vendor claims) · [Spacefinder Leeds](https://spacefinder.leeds.ac.uk/) · [AccessAble at York](https://www.york.ac.uk/campus-investment/completed-projects/accessableaccessibilityguides/) · [York sensory rooms](https://www.york.ac.uk/library/visit/sensoryrooms/)

**User pain points**
- Ghost all-day bookings: [CU Anschutz library](https://library-cuanschutz.libanswers.com/tellus/faq/400777)
- Empty room locked by quota: [Saskatchewan Polytechnic](https://library.saskpolytech.ca/news/posts/2019/online_booking_issue.aspx)
- Midnight booking rush, 2-hour blocks too short, hard cancellation: [Guelph UX study, 2017](https://www.lib.uoguelph.ca/about/about-library/assessment-user-experience/ux-library/group-study-room-bookings-ux-study/)
- "Someone is in my room": [Kansas](https://ref.lib.ku.edu/faq/439664), [Wolverhampton](https://wlv.libanswers.com/faq/285234)
- Classroom may be reclaimed at any time: [NC State](https://news.dasa.ncsu.edu/?p=46804)
- Unused reserved seats and a complex flow (ULiège, 2022–23): [arXiv](https://www.arxiv.org/abs/2601.18230)
- Hearing loop listed but not working: [AccessAble, Queen's Belfast](https://www.accessable.co.uk/queen-s-university-belfast/access-guides/mcclay-library)

**Not found:** usable evidence for Roomzilla, YAROOMS, Condeco/Eptura, Appspace, Cisco Spaces, MapsIndoors, Concept3D, 25Live Pro, and student tools at Berkeley, UIUC, Purdue, Georgia Tech and UBC.

---

## 4. Rules these features must not break

- **BR-1 and BR-8 stay as they are.** Check-in, crowd reports and sensors can release a *reservation* early. They can never open a slot that a class holds.
- **BR-6:** auto-release (2) is a new release reason next to the 4-hour confirmation rule. It needs a PRD change before it is built.
- **BR-5:** crowd reports, headcounts and analytics carry no identity. Analytics (50) is aggregate only.
- **Location (6, 24):** stays on the device, as the native app does today.
