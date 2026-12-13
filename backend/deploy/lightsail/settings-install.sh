#!/bin/bash
# One time on a server that was set up before the settings page existed:
# installs the timer that pulls settings from Parameter Store every 2 minutes.
# It changes nothing until the access key file exists AND `settings.sh on` is run.
set -euo pipefail
OWNER=$(stat -c %U /opt/dhara/app)
sudo tee /etc/systemd/system/dhara-settings.service >/dev/null <<UNIT
[Unit]
Description=DHARA: apply setting changes from AWS Parameter Store
After=docker.service network-online.target
[Service]
Type=oneshot
User=$OWNER
ExecStart=/opt/dhara/app/backend/deploy/lightsail/settings.sh sync
StandardOutput=append:/opt/dhara/settings.log
StandardError=append:/opt/dhara/settings.log
UNIT
sudo tee /etc/systemd/system/dhara-settings.timer >/dev/null <<UNIT
[Unit]
Description=DHARA settings check every 2 minutes
[Timer]
OnBootSec=1min
OnUnitActiveSec=2min
[Install]
WantedBy=timers.target
UNIT
sudo touch /opt/dhara/settings.log && sudo chown "$OWNER":"$OWNER" /opt/dhara/settings.log
sudo systemctl daemon-reload
sudo systemctl enable --now dhara-settings.timer
echo "Settings timer installed. It stays idle until /opt/dhara/aws-ssm.env exists and you run: settings.sh on"
