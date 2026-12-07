# Duit Mana Companion

The Android companion app for **[Duit Mana?](https://duit-mana.vercel.app/)** — a student expense tracker. It reads your phone's **TNG eWallet payment notifications** in the background and turns them into transaction drafts on the web app, so TNG spending gets recorded without manual entry.

> Android only (notification listening is an Android-only capability).
> Works with the app closed/swiped away and survives phone reboots.

## What it does

1. Sign in once with your Duit Mana web account (session is remembered — no repeated logins).
2. Grant notification access — Android requires this manually, one time.
3. From then on, every TNG payment notification (transfer, DuitNow payment, received money) is captured in the background, parsed into a transaction draft, and pushed to your account on Supabase.
4. On the **web app → Auto-Captured** page, review each draft: pick a category, confirm (creates the real transaction), or reject.

Wallet reloads and GO+ cash-ins are automatically filtered out (they are not income). Non-TNG notifications are never read.

## How auto-capture works

The pipeline runs in a **background service isolate** — separate from the UI — so captures happen with the app closed, swiped away, or after a reboot:

```
Android notification posted
  → NotificationListenerService (foreground service; survives app-kill)
  → package filter       only com.tngdigital.ewallet events pass
  → empty-text filter    Android "update" envelopes (no text) are dropped
  → dedup                same app+text within 1s = one capture
                         (re-posts and reboots never double-count)
  → parser               title router → amount/counterparty/note
                         (reload / GO+ / points → ignored: wallet-internal)
  → SQLite draft queue   survives app-kill; synced flag per draft
  → Supabase RPC push    insert_notification_capture
  → read-back VERIFY     the row must exist in Supabase before the
                         draft leaves the queue
  → 30s retry loop       while drafts remain unsynced (app closed OK)
```

Key reliability detail: the stock notification-listener plugin **silently
drops events when the app's Flutter engine is dead** — the vendored copy
in `local_plugins/` fixes this with delivery reply-tracking, automatic
rebuild of the service's own Flutter engine, and a redelivery queue
(see "Patched plugin" below). That is why captures work even when the
app was killed before the notification arrived.

## Security model

- **OTP codes can never leak through this app.** TNG sends TAC/OTP codes
  via SMS/WhatsApp, not app notifications — and the app only ever reads
  TNG eWallet notifications anyway. As defence in depth, the parser
  additionally refuses any notification matching OTP/TAC/code patterns
  (unless it carries a transaction amount), so sensitive codes are
  dropped on-device before anything is stored or sent.
- **Nothing sensitive leaves the phone.** Only parsed draft fields are
  transmitted: direction, amount, counterparty, note, timestamp, dedup
  key. Raw notification text is never stored or transmitted.
- **Identity is never sent by the client.** Pushes go through a
  SECURITY DEFINER database function (`insert_notification_capture`)
  that stamps `user_id` from the server-side auth session — the APK
  cannot record captures for anyone else, even with a modified client.
- **Database access is locked down.** Row Level Security is owner-only;
  there is no direct INSERT policy on the captures table (rows enter
  exclusively through the RPC), and duplicate pushes are neutralised
  server-side by a unique `(user_id, dedup_key)` index.
- **User consent + transparency.** Notification access is granted
  manually by the user in system settings (one tap, revocable any time),
  and the running service shows a persistent "Capture active"
  notification — Android's required disclosure for always-on services.
- **Review-before-record.** Captures are drafts: nothing becomes a real
  transaction until the user confirms it on the web. A wrong parse can
  never silently corrupt the transaction history.

## Scope: TNG eWallet only

Auto-capture supports **TNG eWallet only** — other payment apps
(Maybank, Grab, ShopeePay, banks) are filtered out at step one of the
pipeline. This is a deliberate time-constraint decision for the project
timeline, not a technical limit: the pipeline is app-agnostic, so
supporting another app later means adding one parser template
(notification title + text pattern) and one package entry.

## Project structure

```
lib/
  main.dart           App entry, Supabase init, login/home/gate screens,
                      background capture callback (parse → queue → sync)
  theme.dart          Theme matching the web app (indigo/sky, Poppins)
  tng_parser.dart     TNG notification parser (title router + amount/
                      counterparty extraction) — pure functions, unit-tested
  capture_store.dart  On-device SQLite store: capture log, draft queue,
                      dedup, sync counters
  capture_sync.dart   Supabase push (RPC insert_notification_capture),
                      read-back verification, 30s retry loop
  debug_screen.dart   Developer log/drafts/push-sim views (not linked
                      from the UI)
test/
  tng_parser_test.dart  Parser unit tests against real notification texts
android/
  app/src/main/AndroidManifest.xml  Permissions (INTERNET, listener
                      service, notifications) + browser visibility
local_plugins/
  flutter_notification_listener/  PATCHED copy of the pub.dev package
                      (see "Patched plugin" below)
```

## Requirements

- Flutter SDK (3.x), Android Studio with the Android SDK
- An Android device (physical phone recommended — notification access
  and background services don't behave properly on emulators)
- Supabase project URL + anon key (from the web app's `.env.local`:
  `VITE_SUPABASE_URL` / `VITE_SUPABASE_PUBLISHABLE_KEY`)

## Setup

```bash
cd listener_app
flutter pub get
```

Create `dart_defines.env` in the project root (gitignored — it carries
your Supabase keys):

```
SUPABASE_URL=<your project url>
SUPABASE_ANON_KEY=<your anon key>
```

> **Important:** always launch/build with
> `--dart-define-from-file=dart_defines.env`. Without it the keys
> compile as empty strings and the app shows a "Build config missing"
> screen instead of letting you sign in.

## Run (debug)

```bash
flutter run --dart-define-from-file=dart_defines.env
```

- Connect your phone first (USB debugging enabled: Settings → About
  phone → tap Build number 7× → Developer options → USB debugging).
- First build takes a few minutes (Gradle).
- On the phone: grant **notification access** when prompted
  (Settings → Notifications → Notification access → toggle this app on),
  then tap **Start auto-capture**.

## Build (release APK to share)

```bash
flutter build apk --release --dart-define-from-file=dart_defines.env
```

Output: `build/app/outputs/flutter-apk/app-release.apk`

> The release APK needs `android.permission.INTERNET` in the **main**
> manifest (`android/app/src/main/AndroidManifest.xml` — already added
> here). Flutter's template only declares it in the debug manifest, so
> a release build without it silently has no network access
> (sign-in fails immediately).

## Installing the shared APK on a phone (sideloading)

The app is not on the Play Store, so Android treats it as an
"unknown app" and **Google Play Protect will block the first install**
— expected, because the app requests notification access (a sensitive
permission). Nothing is wrong with the APK.

1. Copy the APK to the phone (WhatsApp/email/USB) and tap it.
2. Play Protect shows **"App blocked to protect your device"** → tap
   **OK**.
3. Tap the APK again → tap **More details** → **Install anyway**.
4. If there is no "Install anyway" option, turn Play Protect scanning
   off temporarily, install, then turn it back on:
   - **Play Store → profile icon → Play Protect → Settings (gear) →
     turn off "Scan apps with Play Protect"**
   - Install the APK
   - Re-enable "Scan apps with Play Protect" (recommended — keep it on
     for normal use)
5. Android also asks to **allow installing unknown apps** from the app
   you're installing through (WhatsApp/file manager) — one-time allow.

After installing:

1. Open **Duit Mana Companion** → sign in with your Duit Mana web
   account.
2. Grant **notification access** (the app opens the system settings
   page; toggle the app on) and allow the notification permission.
3. Tap **Start auto-capture** — a persistent "Capture active"
   notification appears. That is normal; it's what keeps the service
   alive in the background.
4. Recommended one-time setup: **Settings → Battery → Duit Mana
   Companion → Unrestricted** (some phone battery managers kill
   background services otherwise), and allow autostart if your phone
   asks.

## Troubleshooting

| Symptom | Fix |
|---|---|
| "Build config missing" screen | You launched without `--dart-define-from-file=dart_defines.env` |
| "Sign in failed" with correct credentials (release) | Rebuild — the `INTERNET` permission must be in the main manifest |
| Captures stop when app is closed | Battery optimisation — set Unrestricted (see setup step 4) |
| Drafts stuck "to sync" | Back online? The 30s retry loop drains automatically; or open the app and pull-to-refresh |
| Notification permission toggle greyed out | Fully uninstall first, then reinstall and re-grant |

## Patched plugin (why local_plugins exists)

The pub.dev `flutter_notification_listener` v1.4.0 **silently drops
notification events when the app's main engine is dead** (detached
FlutterJNI) and its dispatcher never replies to the event channel. The
vendored copy in `local_plugins/flutter_notification_listener/` adds:

- reply-tracking on event delivery with a no-reply watchdog,
- automatic rebuild of the service's background Flutter engine on
  delivery failure (the same path the package uses after reboot),
- a redelivery queue drained when a Dart dispatcher signals readiness,
- explicit replies to `sink_event`.

`pubspec.yaml` points at the local copy via `path:`, so no pub.dev
download is needed. If the upstream package fixes these issues, the
local copy can be retired.
