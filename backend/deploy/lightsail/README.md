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
   curl -fsSL https://raw.githubusercontent.com/Dhara-msafe/dhara-app/deploy/aws/backend/deploy/lightsail/setup.sh | bash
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

## Settings page: AWS Parameter Store (added 13 Dec 2026)

So that settings can be changed without SSH, the server can take its settings
from **AWS Systems Manager > Parameter Store** (region Mumbai). Every setting is
one parameter named `/dhara/prod/<SETTING_NAME>`, for example
`/dhara/prod/S3_BUCKET`. Secrets are type **SecureString** (the console hides
them until you click Show); plain values are type **String**.

How it behaves once switched on:

- Every 2 minutes the server asks Parameter Store for the names and version
  numbers under `/dhara/prod/` (nothing is decrypted for this check).
- If anything was added, edited or deleted, it reads the values, rewrites
  `/opt/dhara/.env`, and restarts the app (about 1 minute).
- If the app does not come up healthy with the new settings, the old settings
  are put back by themselves and the log says so.
- A change that would remove `MONGO_URL` or `DB_NAME` is refused.
- If AWS cannot be reached, the server keeps running on its last settings.
- Values are never written to a log, only setting names.
- A value must be on one line. Type it exactly as it would stand after the `=`
  in a settings file.

Log: `/opt/dhara/settings.log`. Commands (on the server):

    /opt/dhara/app/backend/deploy/lightsail/settings.sh status|verify|sync|on|off

### One-time setup

1. AWS console > IAM: user `dhara-server-settings` (no console access) with
   this inline policy (replace ACCOUNT_ID), then create an access key for it:

       {"Version":"2012-10-17","Statement":[
        {"Effect":"Allow","Action":["ssm:GetParametersByPath","ssm:GetParameter","ssm:GetParameters"],
         "Resource":"arn:aws:ssm:ap-south-1:ACCOUNT_ID:parameter/dhara/*"},
        {"Effect":"Allow","Action":"kms:Decrypt","Resource":"*",
         "Condition":{"StringEquals":{"kms:ViaService":"ssm.ap-south-1.amazonaws.com"}}}]}

   For the one-time copy in step 3 only, also allow `ssm:PutParameter` on the
   same resource (and `kms:Encrypt`, `kms:GenerateDataKey` with the same
   condition); remove those again afterwards so the server key is read-only.
2. On the server, the owner types the key into `/opt/dhara/aws-ssm.env`
   (mode 600), two lines: `AWS_ACCESS_KEY_ID=...` and `AWS_SECRET_ACCESS_KEY=...`.
   Then run `settings-install.sh` once (installs the timer; still idle).
3. `settings.sh upload` copies the current `/opt/dhara/.env` into Parameter
   Store; `settings.sh verify` must show nothing under "different" or
   "only on the server".
4. Make the policy read-only again, then `settings.sh on`.

To go back to the file: `settings.sh off`, then `dhara settings` as before.
