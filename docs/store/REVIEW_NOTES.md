# App Review notes (paste into App Store Connect → App Review Information)

> FreeRoom helps university students find empty classrooms and hold them informally. It is
> student-run and not an official university booking system; university classes always take
> priority, and the app never allows a hold that overlaps a scheduled class.
>
> **Sign in**: on the first screen choose "University of Massachusetts Amherst", then sign in with
> the review account below.
> Username: `<REVIEW ACCOUNT EMAIL>` · Password: `<REVIEW ACCOUNT PASSWORD>`
>
> **To try the main flow**: Search shows rooms that are free now → open any room → tap Reserve →
> pick a free time on the timeline → Reserve. My Reservations shows the hold with a Confirm
> button; the app schedules a local reminder before the confirm deadline.
>
> **Location** is requested only when you tap "Get me there" on a room, to plan a walking route.
> **Notifications** are local reminders about your own reservations (no push server).
> **Account deletion**: Profile (My Reservations tab on iPhone) → Delete account → type DELETE.

## Before submitting (owner checklist)

- [ ] Create the review account in the **production** Cognito pool, registered at UMass, and put
      its login in App Store Connect (never in this repo).
- [ ] The campus the reviewer uses must run on **real** class data, not the seeded sample:
      Apple rejects demo apps (Guideline 2.2) and incomplete ones (2.1).
- [ ] `/support`, `/privacy` and `/terms` are live on the production site, and the support
      mailbox (`SUPPORT_EMAIL` in apps/web/src/pages/LegalPages.tsx) is one you read.
- [ ] Privacy and Terms text reviewed (they are marked DRAFT).
