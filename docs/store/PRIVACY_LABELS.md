# App Privacy (App Store) and Data safety (Google Play) answers

Derived from what the code actually sends and stores (services/api, apps/web), not from intent.
Re-check after any change that touches data.

## Apple: App Privacy

**Does this app collect data?** Yes. **Used for tracking?** No (no ads, no data brokers, no
third-party analytics or SDKs that track).

| Data type | Collected | Linked to the user | Purpose | Why / where |
|---|---|---|---|---|
| Contact Info → Email Address | Yes | Yes | App Functionality | Sign-in (Cognito); optional shared contact, KMS-encrypted |
| Contact Info → Phone Number | Yes (optional) | Yes | App Functionality | Only if the user chooses phone as their shared contact; KMS-encrypted |
| Contact Info → Name | No | | | Users pick a display alias, not their name |
| Identifiers → User ID | Yes | Yes | App Functionality | Cognito user id; University ID stored only as an HMAC hash |
| User Content → Other User Content | Yes | Yes | App Functionality | Optional reservation purpose (≤140 chars) and room-request message (≤280 chars) |
| Location → Precise Location | **No** | | | Sent only to compute a walking route when the user asks, rounded to ~10 m, never stored or logged: Apple's "processed in real time, not retained" exception |
| Search History | **No** | | | Free-text search is turned into filters per request; not stored with the account and not logged |
| Usage Data, Diagnostics | No | | | No analytics or crash SDKs; server logs carry no user content and redact identifiers |

## Google Play: Data safety

- **Data collected**: Personal info → Email address (required), Phone number (optional), User IDs;
  Messages → Other in-app messages (room-request notes).
- **Shared with third parties**: No (AWS processes data as our service provider; that is not
  "sharing" under Play's definitions).
- **Encrypted in transit**: Yes (HTTPS only).
- **Users can request deletion**: Yes, in the app (Profile → Delete account) and via the Support page.
- **Location**: not collected (processed ephemerally for directions only).
