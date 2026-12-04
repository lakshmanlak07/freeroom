# FreeRoom Privacy Policy

**DRAFT for owner and legal review. Last updated: 3 December 2026.**

FreeRoom helps students find and hold empty classrooms. It is a student-run service, not an official university booking system. This policy explains what FreeRoom collects, why, and what you can do about it.

## What we collect

- **Sign-in details.** Your email address and password, handled by Amazon Cognito. We never see or store your password.
- **Your profile.** A display alias that other students see (for example "Night Owl"), your role, and your campus.
- **Your University ID, as a one-way code only.** When you register we turn your University ID into a keyed hash (HMAC-SHA256) so the same ID can't register twice. We never store, show or log the ID itself.
- **Your contact details.** The email and/or phone you choose to share. They are encrypted with a dedicated AWS KMS key, and only shown to another student after you approve their request for your room, through the channel you picked.
- **Your reservations, requests and notifications.** What you booked, when, the requests you sent or received, and the in-app notifications about them.
- **Location, only when you ask for directions.** Your position is rounded to about 10 metres, used once to plan a walking route, and never stored or logged.
- **Search text.** Free-text room searches are turned into filters, sometimes by an AI model on Amazon Bedrock. The text is not stored with your account.

We do **not** use advertising, sell data, or run third-party analytics or tracking.

## Where it is kept

On Amazon Web Services in the United States. Our service providers are AWS (hosting, database, sign-in, encryption keys, email, maps, AI search). Campus room and class schedules come read-only from the university's scheduling system.

## How long we keep it

- Notifications: 30 days.
- Contact reveals: until 24 hours after the reservation ends.
- Short-lived request records: 24 hours.
- Reservation history and audit events: up to 1 year (they keep bookings fair and disputes resolvable).
- Your account: until you delete it.

## Deleting your account

You can delete your account at any time in the app (**Profile → Delete account**). FreeRoom then cancels your upcoming reservations, withdraws or declines your open requests, deletes your profile, contact details, University ID record, notifications and sign-in account, and removes your identity from past booking history (those records stay, without your name, so other people's history still makes sense).

## Your rights

Depending on where you live (for example under GDPR or US state laws) you may ask to see, correct, export or delete your data. In-app deletion covers deletion; for anything else, contact us at the address on the Support page.

## Children

FreeRoom is for university students and staff. It is not directed at children under 13, and we don't knowingly collect their data.

## Changes

We'll update this page and its date when the policy changes, and tell you in the app if the change is significant.
