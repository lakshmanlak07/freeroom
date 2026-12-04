# Shipping the apps: one-time setup

Everything here needs **your** accounts and payment, so only you can do it. After this, every
release is one click: **GitHub → Actions → Mobile → Run workflow**.

## Apple (iOS → TestFlight → App Store)

1. **Join the Apple Developer Program** at developer.apple.com/programs ($99/year, as an
   individual). Approval can take 1–2 days.
2. **Register the app id.** developer.apple.com → Certificates, IDs & Profiles → Identifiers → **+**
   → App IDs → App → Description `FreeRoom`, Bundle ID **Explicit** `app.freeroom` → Register.
   (No extra capabilities: reminders are local notifications, not push.)
3. **Create the app record.** appstoreconnect.apple.com → Apps → **+** → New App → iOS,
   Name `FreeRoom` (if taken, try `FreeRoom: Campus Rooms`), primary language English (US),
   Bundle ID `app.freeroom`, SKU `freeroom-ios`, Full Access.
4. **Create an API key for CI.** App Store Connect → Users and Access → Integrations → App Store
   Connect API → Team Keys → **+** → name `GitHub CI`, access **Admin** (cloud signing needs it to
   create the distribution certificate). Download the `.p8` (only possible once). Note the
   **Key ID** and the **Issuer ID** shown above the table.
5. **Find your Team ID**: developer.apple.com → Account → Membership details.
6. **Add GitHub secrets**: repo → Settings → Secrets and variables → Actions → New repository secret:
   `FREEROOM_WEB_URL` (the production site), `APPLE_TEAM_ID`, `ASC_KEY_ID`, `ASC_ISSUER_ID`,
   `ASC_KEY_P8` (paste the whole `.p8` file, including the BEGIN/END lines).
7. **Run** Actions → Mobile → Run workflow → version `1.0.0`, platforms `ios`.
   The build shows up in App Store Connect → TestFlight after Apple processes it (often 10–30 min).
8. **TestFlight**: add yourself and up to 100 people who are App Store Connect users as
   **internal testers** (no review). For friends by email (**external testers**, up to 10,000),
   the first build goes through a short Beta App Review.
   If the export step fails with **"Cloud signing permission error"**, check that the key's role is
   Admin and that Users and Access → your user has *Access to Cloud Managed Distribution
   Certificate*; some teams still need Apple Developer Support to unlock it. The fallback is manual
   signing (a distribution certificate + profile stored as secrets), which this workflow can be
   switched to.
9. **Submit for review** only when the store listing (`docs/store/`) is filled in and at least one
   campus runs on **real** class data. Apple rejects demo/beta apps on the App Store (they belong
   in TestFlight), and reviews usually take a day or two.

## Google (Android → Play)

1. **Play Console** account at play.google.com/console ($25 once). New personal accounts must run
   a closed test with at least 12 testers for 14 days before production.
2. **Create an upload key** (keep it safe; losing it means a support request):
   ```bash
   keytool -genkeypair -v -keystore freeroom-upload.jks -alias freeroom -keyalg RSA -keysize 2048 -validity 10000
   ```
3. **Add GitHub secrets**: `ANDROID_KEYSTORE_B64` (`base64 -w0 freeroom-upload.jks`, or in
   PowerShell `[Convert]::ToBase64String([IO.File]::ReadAllBytes("freeroom-upload.jks"))`),
   `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` (`freeroom`), `ANDROID_KEY_PASSWORD`.
4. **Run** the workflow with platforms `android`, download the `freeroom-android-aab` artifact and
   upload it by hand to Play Console → Testing → Internal testing (Play requires the first upload
   to be manual). Turn on Play App Signing when asked.
