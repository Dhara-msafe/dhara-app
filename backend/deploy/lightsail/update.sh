#!/bin/bash
# Auto-update: if the deploy branch on GitHub moved, pull it and rebuild.
# Run every 2 minutes by the dhara-update.timer that setup.sh installs.
# Usage: update.sh [--force]
set -euo pipefail
APP=/opt/dhara/app

# Never update as root: files root writes into the checkout can't be changed by
# the timer (which runs as the owner), and every later auto-update then fails
# with "insufficient permission for adding an object". Hand over to the owner.
OWNER=$(stat -c %U "$APP")
if [ "$(id -un)" != "$OWNER" ]; then
  if [ "$(id -u)" = "0" ]; then exec sudo -u "$OWNER" -H "$0" "$@"; fi
  echo "run this as $OWNER (or with sudo)"; exit 1
fi
CONF=/opt/dhara/deploy.conf
[ -f "$CONF" ] && . "$CONF"
BRANCH="${DEPLOY_BRANCH:-deploy/aws}"
export DHARA_DOMAIN="${DHARA_DOMAIN:-:80}"

exec 9>/opt/dhara/update.lock
flock -n 9 || exit 0          # another update is still running

# 29 Dec 2026: the key that locks each account's saved copy. Made once, here on
# the server, never shown and never in GitHub. Keep it: without it the copies
# cannot be opened (it is part of the server's daily snapshot).
ENVF=/opt/dhara/.env
# Only when this user may read and write the file: a refused write here would
# stop every later update (set -e).
if [ -s "$ENVF" ] && [ -r "$ENVF" ] && [ -w "$ENVF" ] && ! grep -q '^ACCOUNT_COPY_KEY=.' "$ENVF"; then
  [ -z "$(tail -c1 "$ENVF")" ] || echo >> "$ENVF"
  printf 'ACCOUNT_COPY_KEY=%s\n' "$(openssl rand -base64 32)" >> "$ENVF"
  echo "$(date -Is) made ACCOUNT_COPY_KEY"
  set -- --force          # restart so the app reads it
fi

cd "$APP"
git fetch --quiet origin "$BRANCH"
NEW=$(git rev-parse FETCH_HEAD)
OLD=$(git rev-parse HEAD)
if [ "$NEW" = "$OLD" ] && [ "${1:-}" != "--force" ]; then exit 0; fi

echo "$(date -Is) updating $OLD -> $NEW ($BRANCH)"
CADDY_OLD=$(git rev-parse "HEAD:backend/deploy/lightsail/Caddyfile" 2>/dev/null || true)
git reset --quiet --hard "$NEW"
CADDY_NEW=$(git rev-parse "HEAD:backend/deploy/lightsail/Caddyfile" 2>/dev/null || true)
cd "$APP/backend/deploy/lightsail"
docker compose up -d --build --remove-orphans
# The Caddyfile is mounted as a single file: after the reset it is a new file,
# and a running Caddy would keep reading the old one. Recreate Caddy when it changed.
if [ "$CADDY_OLD" != "$CADDY_NEW" ]; then
  echo "$(date -Is) Caddyfile changed: recreating Caddy"
  docker compose up -d --force-recreate --no-deps caddy
fi
docker image prune -f >/dev/null
echo "$(date -Is) now running $NEW"
