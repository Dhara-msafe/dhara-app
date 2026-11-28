#!/bin/bash
# Creates backend/.env for the TEST COPY with safe defaults and a fresh login secret.
# Never overwrites an existing value. Prints setting names only, never values.
ENV_FILE="$(cd "$(dirname "$0")/.." && pwd)/.env"
umask 077; touch "$ENV_FILE"; chmod 600 "$ENV_FILE"
add() { grep -q "^$1=" "$ENV_FILE" || printf '%s=%s\n' "$1" "$2" >> "$ENV_FILE"; }
add DB_NAME "bns-know-your-rights-gandhikar_db"
add OUTBOUND_MODE "simulate"
add DEPLOYMENT_ENV "preview"
add JWT_SECRET "$(openssl rand -hex 48)"
echo "Settings present:"; cut -d= -f1 "$ENV_FILE" | sed 's/^/  /'
