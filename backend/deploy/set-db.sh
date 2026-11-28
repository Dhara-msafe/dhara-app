#!/bin/bash
# Saves the database address into backend/.env without showing it on screen.
# Run it yourself in the server terminal:  bash ~/apps/dhara-app/backend/deploy/set-db.sh
ENV_FILE="$(cd "$(dirname "$0")/.." && pwd)/.env"
umask 077
read -r -s -p "Paste the Atlas connection address, then press Enter: " URL; echo
if [ -z "$URL" ]; then echo "Nothing was pasted. Nothing changed."; exit 1; fi
case "$URL" in
  *customer-apps*) echo "That is Emergent's database address. Use the Atlas one (dhara.ulx98fc...). Nothing changed."; exit 1;;
  mongodb+srv://*|mongodb://*) ;;
  *) echo "That does not look like a MongoDB address (it should start with mongodb+srv://). Nothing changed."; exit 1;;
esac
case "$URL" in *"<"*|*">"*) echo "The address still contains < > placeholders. Replace <db_password> with the real password. Nothing changed."; exit 1;; esac
touch "$ENV_FILE"
grep -v '^MONGO_URL=' "$ENV_FILE" > "$ENV_FILE.tmp"
printf 'MONGO_URL=%s\n' "$URL" >> "$ENV_FILE.tmp"
mv "$ENV_FILE.tmp" "$ENV_FILE"; chmod 600 "$ENV_FILE"
echo "Saved. (The address is not shown.)"
