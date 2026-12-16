# Rebuilding the web version for the self-hosted copy

Run from `frontend/` after `yarn install --frozen-lockfile --ignore-scripts`:

1. Take the `env` block of the `internal_qa` profile in `eas.json` (these are the
   UI and feature switches the internal test builds use). Without them the web
   build shows the old screens.
2. Add:
   - `EXPO_WEB_OUTPUT=single` (one index.html; the format `server.py` serves)
   - `EXPO_PUBLIC_BACKEND_URL=<the backend's public address>`
   - `EXPO_PUBLIC_FIREBASE_API_KEY=<Firebase web API key>` (turns on Firebase sign-in)
3. `npx expo export --platform web --output-dir ../backend/webdist`
4. Commit with `git add -f backend/webdist`. The `-f` matters: the bundle keeps
   icon fonts under `assets/node_modules/`, which `.gitignore` would otherwise
   drop, leaving every icon as an empty square.

## Preview build ("Coming soon" screens)

For the web preview that shows only what runs without Emergent, also set
`EXPO_PUBLIC_PREVIEW_COMING_SOON=true`. Screens listed in
`frontend/src/preview/comingSoon.ts` (AI chat, drafting, scan, file storage,
advocate tools, court lookup, payments, password reset email) then show an
animated "Coming soon" screen. Remove an entry from that list once the feature
works on our own servers. Phone builds leave the switch unset.

## No QA strip on the web preview

Set `EXPO_PUBLIC_OUTBOUND_PROFILE=production` and keep
`EXPO_PUBLIC_OUTBOUND_MODE=simulate`. The "QA MODE" strip is then hidden, but
calls, SMS and sharing stay simulated, because a real dispatch needs
`OUTBOUND_MODE=live` as well (`frontend/src/outbound.ts` `shouldDispatch`).

Since 7 Dec 2026 the owner's rule is that alerts reach the trusted circle only
as app push notifications. Build the preview with
`EXPO_PUBLIC_OUTBOUND_PROFILE=push_only` instead: the strip stays hidden and
Head Out no longer offers its SMS buttons ("Notify your guardian", "Text my
emergency contacts", Women's Shield "Guardian Journey"). The Android
`production` and `production_apk` profiles in `frontend/eas.json` are
push-only too (SOS still dials 112 in those live builds).

## Keys served at runtime (nothing baked in)

The backend adds `<script src="/api/web-config.js">` to every page it serves.
That script gives the web app two browser keys from the backend's own
environment (Railway settings), so the web build itself needs no key:

- `GOOGLE_MAPS_WEB_API_KEY`: Maps JavaScript API key for the web maps. Restrict
  it in Google Cloud to the preview's web address (HTTP referrer) and to the
  Maps JavaScript API.
- `FIREBASE_WEB_API_KEY`: already set for Continue with Google; also used for
  email sign-in on the web preview.

A build-time `EXPO_PUBLIC_*` value still wins if one is set.

## No bug (issue reporter) button on the web preview

Set `EXPO_PUBLIC_ENABLE_ISSUE_REPORTER=false` when building the web preview. The
`internal_qa` env block turns it on for testers; phone `production` builds
already have it off.

## Home-screen app (add to home screen)

The backend adds the home-screen tags to every page it serves (manifest, Apple
touch icon, full-screen mode, `viewport-fit=cover`), and serves the manifest
and icons from `backend/webapp/`. Nothing in the web build is needed for this,
and a rebuild of `webdist` does not touch it. There is no service worker, so
the page is always loaded fresh. To change the icon, replace the three PNGs in
`backend/webapp/` (180, 192 and 512 pixels, no transparency).

## Server address (13 Dec 2026)

When the backend serves the web app, `/api/web-config.js` sets
`sameOrigin: true` and the app calls the server it was opened from
(`frontend/src/apiBase.ts` `servedOrigin`). `EXPO_PUBLIC_BACKEND_URL` is then
only a fallback, but still set it to the real public address. After every
build check the bundle: `grep -c localhost backend/webdist/_expo/static/js/web/index-*.js`
must print 0 for the big file. A build with `http://localhost:8099` baked in
broke web sign-in ("Could not reach DHARA").
