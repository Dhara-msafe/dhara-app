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
