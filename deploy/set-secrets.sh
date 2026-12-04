#!/usr/bin/env bash
# Paste the cash-out and partner keys into the server's .env.production without them showing anywhere (D201).
# Run on YOUR computer, from the repo root:   deploy/set-secrets.sh
# Each key is typed or pasted at a hidden prompt (nothing shows), sent to the server over SSH on stdin only (never in a
# command line, shell history or process list), written to .env.production (backup kept as .env.production.bak), and
# then web and worker restart once. Press Enter on an empty prompt to skip that key and keep what is there.
# Uses your normal SSH login to root@193.181.221.210; set DEPLOY_HOST or DEPLOY_KEY (an identity file) to change it.
set -euo pipefail
HOST="${DEPLOY_HOST:-root@193.181.221.210}"
SSH=(ssh -o BatchMode=yes); [ -n "${DEPLOY_KEY:-}" ] && SSH+=(-i "$DEPLOY_KEY" -o IdentitiesOnly=yes)
NAMES=(PAYCREST_API_KEY PAYCREST_API_SECRET JARA_PARTNER_KEY)
PAYLOAD=""
for NAME in "${NAMES[@]}"; do
  read -r -s -p "Paste $NAME (hidden, Enter to skip): " VALUE; echo
  VALUE="$(printf '%s' "$VALUE" | tr -d '\r\n')"
  [ -z "$VALUE" ] && { echo "  skipped $NAME"; continue; }
  [[ "$VALUE" =~ ^[A-Za-z0-9_.:/+=@-]+$ ]] || { echo "  $NAME has spaces, quotes or other odd characters. Nothing was changed."; exit 1; }
  PAYLOAD+="$NAME=$VALUE"$'\n'
done
[ -n "$PAYLOAD" ] || { echo "Nothing to set."; exit 0; }
# Only names travel in this script's text; the values arrive on the server's stdin.
printf '%s' "$PAYLOAD" | "${SSH[@]}" "$HOST" 'set -euo pipefail; cd /opt/goodbuild/deploy
  cp -p .env.production .env.production.bak; cp -p .env.production .env.production.new
  while IFS= read -r line; do [ -z "$line" ] && continue; n="${line%%=*}"
    grep -v "^$n=" .env.production.new > .env.production.tmp || true; printf "%s\n" "$line" >> .env.production.tmp
    mv .env.production.tmp .env.production.new; echo "set $n"; done
  chmod 600 .env.production.new; mv .env.production.new .env.production
  docker compose --env-file .env.production up -d web worker >/dev/null 2>&1 && echo "restarted web and worker"'
echo "Done."
