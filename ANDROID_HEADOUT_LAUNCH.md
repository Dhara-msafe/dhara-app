# Head Out on Android without Emergent: launch setup

Head Out ("watch over me while I travel") now sends alerts through our own
services. This file lists what the code does and the accounts and keys a
person has to create before the Android release works end to end.

## What changed in code

| Piece | Before | Now |
|---|---|---|
| Push alerts (guardian alerts, check-in reminders, invites) | Emergent relay (`EMERGENT_PUSH_KEY`) | Firebase Cloud Messaging HTTP v1, direct (`backend/push.py`). Tokens stored in Mongo `push_devices`. |
| Email (guardian invite/start/missed check-in, password reset, deletion OTP) | Emergent proxy (`EMERGENT_EMAIL_KEY`) | Resend REST API, direct (`backend/mailer.py`). |
| Production Android build switches | Head Out, GPS, live route off | On in `eas.json` `production`, plus locked-phone tracking (`EXPO_PUBLIC_HEADOUT_BG_TRACKING`). |
| Guardian app links | Hard-coded `*.emergent.host` | `EXPO_PUBLIC_APP_LINK_HOST` at build time; backend serves `/.well-known/assetlinks.json` from `ANDROID_CERT_SHA256`. |
| Destination search and route | Already server-side | Unchanged; needs keys below. Falls back to OpenStreetMap when unset. |

SMS to the Trusted Circle is sent from the user's own phone (SMS app), so it
needs no provider.

iOS is untouched: iPhone tokens are stored but not sent to until the iOS
follow-up adds APNs to Firebase.

## Accounts and keys to set up

### 1. Firebase (push and sign-in)
The app uses Firebase project **DHARA APK Testing** (`dhara-apk-testing`) for
both push and sign-in (`frontend/google-services.json`). Do not use the
Askdhara project (`askdhara-9e0d1`): it belongs to the separate live app.
Cloud Messaging API (V1) is already enabled there.
1. DHARA APK Testing > Project settings > Service accounts > Generate new
   private key.
2. Paste the whole JSON into the backend variable
   `FIREBASE_SERVICE_ACCOUNT_JSON`.
3. Check: `GET /api/health/push` shows `6_fcm_service_account_present: true`.
4. Sign-in: Authentication > Sign-in method > Email/Password is enabled (done
   2026-12-02). Backend `FIREBASE_PROJECT_ID=dhara-apk-testing`.
5. Continue with Google (server-side through Firebase; no SHA-1 needed):
   enable Google under Authentication > Sign-in method, then from the "Web
   client" OAuth client it creates (Google Cloud > APIs & Services >
   Credentials) set backend `GOOGLE_OAUTH_CLIENT_ID` and
   `GOOGLE_OAUTH_CLIENT_SECRET`, add the redirect URI
   `<PUBLIC_BASE_URL>/api/auth/google/callback` to that client, and set
   backend `FIREBASE_WEB_API_KEY` (the web API key) and `PUBLIC_BASE_URL`.

The Android package name is `com.msafesolutions.dhara` (registered in DHARA
APK Testing). `in.askdhara.app` belongs to the separate live app: never use it.

### 2. Resend (email)
1. Create an account at resend.com.
2. Add and verify a sending domain we control (DNS records).
3. Create an API key.
4. Backend variables: `RESEND_API_KEY`, `EMAIL_FROM_ADDRESS`
   (e.g. `alerts@<our domain>`), `EMAIL_FROM_NAME=DHARA`, optional
   `EMAIL_REPLY_TO`.

### 3. Google Cloud (maps, search, route)
In one Google Cloud project:
1. Enable Places API (New), Routes API and Maps SDK for Android.
2. Server key restricted to Places API (New) + Routes API:
   backend `GOOGLE_PLACES_SERVER_KEY`, `GOOGLE_DIRECTIONS_SERVER_KEY`,
   `FEATURE_GOOGLE_PLACES_V1=true`, `FEATURE_GOOGLE_DIRECTIONS_V1=true`.
3. Android key restricted to package `com.msafesolutions.dhara` + the Play signing
   SHA-1: build variable `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY`.
4. Set a billing budget alert.

### 4. Backend (Railway) variables for a live release
`PUBLIC_BASE_URL` (the backend's https address), `GUARDIAN_LINK_SECRET`
(long random string), `DEPLOYMENT_ENV=production`, `OUTBOUND_MODE=live`,
`OUTBOUND_PROFILE=production` (needs `RESEND_API_KEY` or the server refuses
to start), plus the keys above and `ANDROID_CERT_SHA256` once Play gives it.

### 5. Expo / EAS (building the app)
EAS environment variables for the `production` profile:
`EXPO_PUBLIC_BACKEND_URL`, `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY`,
`EXPO_PUBLIC_APP_LINK_HOST` (same host as `PUBLIC_BASE_URL`, no https://),
`EXPO_PUBLIC_FIREBASE_API_KEY` (the web API key of the "DHARA web (test copy)"
app in DHARA APK Testing > Project settings; turns on Firebase sign-in).
Keys stay out of `eas.json` on purpose (a test enforces it).
Build: `cd frontend && eas build -p android --profile production`.

### 6. Google Play Console
1. Developer account and the app `com.msafesolutions.dhara`.
2. Upload the AAB to the Internal testing track.
3. App content > Sensitive permissions > Location permissions: declare
   background location for Head Out, with a short video showing the
   in-app disclosure (`BgTrackingDisclosure`) and the tracking notification.
4. Foreground service declaration: type `location`.
5. Data safety form: location (shared with chosen contacts, deleted after
   the journey), email, device push token.
6. App integrity > App signing: copy the SHA-256 into `ANDROID_CERT_SHA256`
   and the SHA-1 into the Android Maps key restriction.

## Real-phone test (two Android phones)
1. Phone A (traveller) and phone B (guardian) both signed in; B turns on
   push in Settings and accepts A's Trusted Circle invite.
2. A starts Head Out with a real destination (search shows Google results).
3. B receives the "journey started" push and email.
4. A locks the phone and walks; B's link shows the area updating.
5. Let a check-in lapse: B gets the missed check-in push and email.
6. A taps "I'm safe": tracking notification disappears on A.
