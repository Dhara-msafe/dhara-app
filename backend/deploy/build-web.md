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

## Calls, SMS and sharing on the web

Set `EXPO_PUBLIC_OUTBOUND_MODE=live` and `EXPO_PUBLIC_OUTBOUND_PROFILE=push_only`
after loading the `internal_qa` block, which says `simulate` (owner's decision,
29 Dec 2026). The policy is in `frontend/src/outbound.ts`:

- Call buttons, such as 112, open the phone's dialler. The person places the call.
- Share opens the phone's own share menu. It needs only the profile.
- "Message" on a safety alert opens the person's own SMS app. They press Send.
- Head Out offers no SMS or guardian buttons: alerts reach
  the trusted circle only as app push notifications (owner's rule, 7 Dec 2026).

Never use the `production` profile here: it brings the Head Out SMS buttons back. Always
set `EXPO_PUBLIC_VOICE_SAFETY_CALL_112=true`: a voice safety alert then shows a Call 112
button that opens the dialler (on since 29 Dec 2026).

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
