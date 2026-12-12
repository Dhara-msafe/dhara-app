# DHARA on AWS Lightsail (Mumbai)

One small server runs the DHARA backend (which also serves the web preview)
behind Caddy, which gets the free HTTPS certificate by itself. The database
stays on MongoDB Atlas. Settings are pasted on the server and never stored in
GitHub.

| File | What it does |
| --- | --- |
| `setup.sh` | One-time setup of a fresh Ubuntu 24.04 server |
| `docker-compose.yml` | The two containers: `dhara-backend` and `dhara-caddy` |
| `Caddyfile` | HTTPS and forwarding to the backend |
| `update.sh` | Pulls the deploy branch and rebuilds when it changed |

## Steps

1. **Create the server** in Lightsail: Mumbai, Ubuntu 24.04 LTS (OS only),
   2 GB plan. Attach a static IP. Firewall: ports 22, 80 and 443 only.
   Turn on automatic snapshots.
2. **Run the setup.** In Lightsail click "Connect using SSH" and paste:

   ```
   curl -fsSL https://raw.githubusercontent.com/Dhara-msafe/dhara-app/independent/main/backend/deploy/lightsail/setup.sh | bash
   ```

   Then close the SSH window and open it again (so Docker permissions apply).
3. **Allow the server in Atlas.** Atlas > Network Access > Add IP Address >
   the server's static IP.
4. **Paste the settings.** On Railway: Variables > Raw Editor > copy all.
   On the server: `dhara settings`, paste, save (Ctrl+O, Enter), exit (Ctrl+X).
   Each setting must be on ONE line, as `NAME=value`. Remove any `PORT=` line.
5. **Start.** `dhara start` (first build takes about 5 minutes), then
   `dhara status`. The app now answers on `http://<static IP>/health`.
6. **Web address.** Add a DNS A record (for example `api`) pointing to the
   static IP. Then on the server: `dhara domain api.example.com`, and in
   `dhara settings` set `PUBLIC_BASE_URL=https://api.example.com`, then
   `dhara restart`.
7. **Auto-update.** `sudo systemctl enable --now dhara-update.timer`. From then
   on the server follows the branch named in `/opt/dhara/deploy.conf`
   (`deploy/aws`): merge a PR into it and the server rebuilds within 2 minutes.
   Log: `/opt/dhara/update.log`.

## Everyday commands

`dhara status` · `dhara logs` · `dhara restart` · `dhara update` ·
`dhara settings` · `dhara stop`

## Rules

- Run exactly one backend container (background jobs live inside it).
- Every web preview rebuild uses `EXPO_PUBLIC_OUTBOUND_PROFILE=push_only`
  (see `../build-web.md`).
- `/opt/dhara/.env` holds the keys: readable only by the server user, never
  committed, never pasted into chats.
