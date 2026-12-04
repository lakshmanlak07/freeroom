# Store listing (App Store + Google Play)

Every claim here is backed by the code. FreeRoom is **student-run**: never call it an official
university booking system.

## App Store

| Field | Limit | Text | Length |
|---|---:|---|---:|
| Name | 30 | FreeRoom | 8 |
| Subtitle | 30 | Find an empty classroom now | 27 |
| Promotional text | 170 | See which classrooms are free right now, hold one in two taps, and get a reminder before your study session. Classes always come first. | 135 |
| Keywords | 100 | `study room,classroom,campus,college,university,library,study space,free room,booking,group study` | 96 |
| Category | | Education (secondary: Productivity) | |
| Age rating | | 4+ (no user-generated content beyond short room-request notes between students; no web browsing) | |
| Support URL | | `https://<production site>/support` | |
| Privacy Policy URL | | `https://<production site>/privacy` | |

### Description

> FreeRoom shows every free classroom on your campus right now, straight from your university's class schedule, so you stop wandering the halls looking for somewhere to study.
>
> FIND
> • Search by building, size and equipment, or just type "room for 6 with a projector near the library".
> • See each room's day on a timeline: classes, holds and free time.
>
> HOLD
> • Hold a free room in two taps. Classes always win: FreeRoom never lets you book over a scheduled class.
> • Get a reminder to confirm your hold, and another 10 minutes before you start.
>
> SHARE
> • Need a room someone else is holding? Ask them politely. Your contact details are only shared if you both agree.
> • Invite your study group with one link and a ticket with a QR code.
>
> GET THERE
> • Walking directions to the room's entrance, with an "it'll still be free when you arrive" check.
>
> PRIVATE BY DESIGN
> • Your University ID is stored only as a one-way code. Contact details are encrypted. Location is used only when you ask for directions and is never stored. Delete your account any time in the app.
>
> FreeRoom is run by students and is not an official university booking. Not at your campus yet? Tell us in the app; we go where students ask.

## Google Play

| Field | Limit | Text |
|---|---:|---|
| App name | 30 | FreeRoom: Find a Study Room |
| Short description | 80 | See free classrooms on campus right now and hold one in two taps. (65) |
| Full description | 4000 | Same as the App Store description above |
| Category | | Education |
| Contact email | | the Support page address |

## Screenshots (in `screenshots/`)

Captured with Playwright from the app at the exact store sizes, sample data, demo labels off.

| Store slot | Size (px) | Files |
|---|---|---|
| iPhone 6.9" (required) | 1320 × 2868 | `iphone-6.9/*.png` |
| iPhone 6.5" | 1284 × 2778 | `iphone-6.5/*.png` |
| iPad 13" (the app supports iPad) | 2064 × 2752 | `ipad-13/*.png` |
| Google Play phone | 1080 × 1920 | `play-phone/*.png` |

Order: 1 campus picker · 2 free rooms now · 3 room timeline · 4 hold a room · 5 my reservations.
They show sample UMass data. Before submitting, retake them on the live campus if the data
differs.
