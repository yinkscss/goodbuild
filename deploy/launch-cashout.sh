#!/usr/bin/env bash
# One-shot launch of GoodBuildCashout on Celo mainnet (D199). Run ON THE SERVER, in /opt/goodbuild/deploy, AFTER the
# image with this code has been built (release.sh), so the container has scripts/ and contracts/.
#
#   CASHOUT_ADMIN=0x… ./launch-cashout.sh          # dry run: shows the plan, sends nothing
#   CASHOUT_ADMIN=0x… ./launch-cashout.sh --send   # deploys from the gas wallet (key file, D124), then sets the address
#
# Runs the web image with `docker run` (not `docker compose run`, which hangs on this server pulling goodbuild:latest).
# The gas wallet key is read from /run/secrets/gas_wallet_key inside the container and never printed.
set -euo pipefail
cd "$(dirname "$0")"
ENV_FILE=.env.production
[ -f "$ENV_FILE" ] || { echo "No $ENV_FILE here. Run this in /opt/goodbuild/deploy." >&2; exit 1; }
[ -n "${CASHOUT_ADMIN:-}" ] || { echo "Set CASHOUT_ADMIN to the admin wallet address." >&2; exit 1; }
SEND=""; [ "${1:-}" = "--send" ] && SEND="--send"
get() { grep -E "^$1=" "$ENV_FILE" | tail -1 | cut -d= -f2- | sed -e 's/^["'"'"']//' -e 's/["'"'"']$//' || true; }
set_var() { grep -vE "^$1=" "$ENV_FILE" > "$ENV_FILE.tmp" || true; printf '%s=%s\n' "$1" "$2" >> "$ENV_FILE.tmp"; chmod 600 "$ENV_FILE.tmp"; mv "$ENV_FILE.tmp" "$ENV_FILE"; }
if [ -n "$(get CASHOUT_CONTRACT_42220)" ]; then echo "CASHOUT_CONTRACT_42220 is already set to $(get CASHOUT_CONTRACT_42220). Refusing to deploy a second one." >&2; exit 1; fi

IMG=$(docker inspect -f '{{.Image}}' goodbuild-web-1)
OUT=$(docker run --rm --user 1000:1000 -e HOME=/tmp \
  -e CONFIRM_MAINNET=yes -e CASHOUT_ADMIN="$CASHOUT_ADMIN" -e DEPLOYER_KEY_FILE=/run/secrets/gas_wallet_key \
  -v /opt/goodbuild-secrets:/run/secrets:ro "$IMG" \
  sh -c "node scripts/compile-credits.mjs && node scripts/deploy-cashout.mjs $SEND" | tee /dev/stderr)

[ -n "$SEND" ] || exit 0
ADDR=$(printf '%s\n' "$OUT" | sed -n 's/^Set on the server: CASHOUT_CONTRACT_42220=\(0x[0-9a-fA-F]\{40\}\).*/\1/p')
[ -n "$ADDR" ] || { echo "Could not read the deployed address from the output above. Set CASHOUT_CONTRACT_42220 by hand." >&2; exit 1; }
set_var CASHOUT_CONTRACT_42220 "$ADDR"
docker compose --env-file "$ENV_FILE" up -d web
echo "Done. GoodBuildCashout at $ADDR. Verify it on Sourcify, and ask the S5 organisers to register it for GoodBuildIt."
