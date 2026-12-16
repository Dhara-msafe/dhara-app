#!/bin/bash
# One-time setup of a fresh Ubuntu 24.04 Lightsail server for DHARA.
# Safe to run again. Run as the default "ubuntu" user:
#
#   curl -fsSL https://raw.githubusercontent.com/Dhara-msafe/dhara-app/deploy/aws/backend/deploy/lightsail/setup.sh | bash
#
# It installs Docker, adds swap, turns on security updates, downloads the app
# and installs the auto-update timer. It does NOT start the app: first put the
# settings in /opt/dhara/.env (see README.md), then run:  dhara start
set -euo pipefail
REPO="${DHARA_REPO:-https://github.com/Dhara-msafe/dhara-app.git}"
BRANCH="${DEPLOY_BRANCH:-deploy/aws}"
FALLBACK_BRANCH="deploy/aws"

echo "== 1/6 System packages and security updates"
sudo apt-get update -y
sudo DEBIAN_FRONTEND=noninteractive apt-get install -y ca-certificates curl git unattended-upgrades
sudo dpkg-reconfigure -f noninteractive unattended-upgrades

echo "== 2/6 Swap (2 GB safety margin for rebuilds)"
if ! sudo swapon --show | grep -q /swapfile; then
  sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile
  sudo mkswap /swapfile && sudo swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
fi

echo "== 3/6 Docker"
if ! command -v docker >/dev/null; then
  curl -fsSL https://get.docker.com | sudo sh
fi
sudo usermod -aG docker "$USER"

echo "== 4/6 App folder /opt/dhara"
sudo mkdir -p /opt/dhara && sudo chown "$USER":"$USER" /opt/dhara
if [ ! -d /opt/dhara/app/.git ]; then
  git clone --quiet "$REPO" /opt/dhara/app
fi
cd /opt/dhara/app
if ! git ls-remote --exit-code --heads origin "$BRANCH" >/dev/null; then
  echo "   branch $BRANCH not on GitHub yet: using $FALLBACK_BRANCH for now"
  BRANCH="$FALLBACK_BRANCH"
fi
git fetch --quiet origin "$BRANCH" && git checkout --quiet -B live FETCH_HEAD
[ -f /opt/dhara/deploy.conf ] || printf 'DEPLOY_BRANCH=%s\nDHARA_DOMAIN=:80\n' "$BRANCH" > /opt/dhara/deploy.conf

echo "== 5/6 Settings file /opt/dhara/.env (empty until you paste the Railway settings)"
if [ ! -f /opt/dhara/.env ]; then
  ( umask 077; : > /opt/dhara/.env )
fi
chmod 600 /opt/dhara/.env

echo "== 6/6 'dhara' command and auto-update timer"
sudo tee /usr/local/bin/dhara >/dev/null <<'CMD'
#!/bin/bash
# dhara start|stop|restart|status|logs|update|settings|domain <name>
. /opt/dhara/deploy.conf
export DHARA_DOMAIN
cd /opt/dhara/app/backend/deploy/lightsail
case "${1:-}" in
  start)    [ -s /opt/dhara/.env ] || { echo "Settings file is empty. Run: dhara settings"; exit 1; }
            sudo -E docker compose up -d --build ;;
  stop)     sudo docker compose down ;;
  restart)  sudo -E docker compose up -d --force-recreate ;;
  status)   sudo docker compose ps; echo; curl -s -m 10 http://127.0.0.1/api/health || echo "health check did not answer" ;;
  logs)     sudo docker compose logs --tail "${2:-100}" -f backend ;;
  update)   /opt/dhara/app/backend/deploy/lightsail/update.sh --force ;;
  settings) nano /opt/dhara/.env && echo "Saved. Apply with: dhara restart" ;;
  domain)   [ -n "${2:-}" ] || { echo "usage: dhara domain api.example.com"; exit 1; }
            sed -i "s|^DHARA_DOMAIN=.*|DHARA_DOMAIN=$2|" /opt/dhara/deploy.conf
            DHARA_DOMAIN="$2" sudo -E docker compose up -d --force-recreate caddy
            echo "Web address set to $2. HTTPS certificate arrives within a minute or two." ;;
  *) echo "usage: dhara start|stop|restart|status|logs|update|settings|domain <name>"; exit 1 ;;
esac
CMD
sudo chmod +x /usr/local/bin/dhara

sudo tee /etc/systemd/system/dhara-update.service >/dev/null <<UNIT
[Unit]
Description=DHARA: pull the deploy branch and rebuild if it changed
After=docker.service network-online.target
[Service]
Type=oneshot
# Run as the user that owns /opt/dhara/app (as root, git refuses: "dubious ownership").
User=$USER
ExecStart=/opt/dhara/app/backend/deploy/lightsail/update.sh
StandardOutput=append:/opt/dhara/update.log
StandardError=append:/opt/dhara/update.log
UNIT
sudo tee /etc/systemd/system/dhara-update.timer >/dev/null <<UNIT
[Unit]
Description=DHARA auto-update every 2 minutes
[Timer]
OnBootSec=3min
OnUnitActiveSec=2min
[Install]
WantedBy=timers.target
UNIT
sudo systemctl daemon-reload
# Settings page (AWS Parameter Store): timer installed, idle until switched on.
/opt/dhara/app/backend/deploy/lightsail/settings-install.sh
# The timer is switched on later (README step 7), after the first manual start works.

echo
echo "Setup finished. Next:"
echo "  1. dhara settings     (paste the Railway settings, save with Ctrl+O Enter, exit Ctrl+X)"
echo "  2. dhara start        (first build takes about 5 minutes)"
echo "  3. dhara status"
