#!/bin/bash
# Auto-update: if the deploy branch on GitHub moved, pull it and rebuild.
# Run every 2 minutes by the dhara-update.timer that setup.sh installs.
# Usage: update.sh [--force]
set -euo pipefail
APP=/opt/dhara/app
CONF=/opt/dhara/deploy.conf
[ -f "$CONF" ] && . "$CONF"
BRANCH="${DEPLOY_BRANCH:-deploy/aws}"
export DHARA_DOMAIN="${DHARA_DOMAIN:-:80}"

exec 9>/opt/dhara/update.lock
flock -n 9 || exit 0          # another update is still running

cd "$APP"
git fetch --quiet origin "$BRANCH"
NEW=$(git rev-parse FETCH_HEAD)
OLD=$(git rev-parse HEAD)
if [ "$NEW" = "$OLD" ] && [ "${1:-}" != "--force" ]; then exit 0; fi

echo "$(date -Is) updating $OLD -> $NEW ($BRANCH)"
git reset --quiet --hard "$NEW"
cd "$APP/backend/deploy/lightsail"
docker compose up -d --build --remove-orphans
docker image prune -f >/dev/null
echo "$(date -Is) now running $NEW"
