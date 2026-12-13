#!/bin/bash
# Settings from AWS Parameter Store (the "settings page"). See settings_sync.py.
# Usage: settings.sh sync|upload|verify|status|on|off
# Run every 2 minutes (sync) by dhara-settings.timer.
set -euo pipefail
APP=/opt/dhara/app
HERE="$APP/backend/deploy/lightsail"
CONF=/opt/dhara/deploy.conf

# Same rule as update.sh: never work as root, hand over to the owner.
OWNER=$(stat -c %U "$APP")
if [ "$(id -un)" != "$OWNER" ]; then
  if [ "$(id -u)" = "0" ]; then exec sudo -u "$OWNER" -H "$0" "$@"; fi
  echo "run this as $OWNER (or with sudo)"; exit 1
fi

case "${1:-}" in
  on|off)
    grep -q '^SSM_SETTINGS=' "$CONF" && sed -i "s|^SSM_SETTINGS=.*|SSM_SETTINGS=$1|" "$CONF" \
      || echo "SSM_SETTINGS=$1" >> "$CONF"
    echo "Settings from Parameter Store: $1"; exit 0 ;;
  sync|upload|verify|status) ;;
  *) echo "usage: settings.sh sync|upload|verify|status|on|off"; exit 1 ;;
esac

# One job at a time, shared with the code updater (wait for it, up to 15 min).
exec 9>/opt/dhara/update.lock
flock -w 900 9 || { echo "another update is still running"; exit 0; }
exec python3 "$HERE/settings_sync.py" "$@"
