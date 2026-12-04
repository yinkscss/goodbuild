#!/usr/bin/env bash
# One-shot launch of GoodBuildDaily on Celo mainnet (D197). Run ON THE SERVER, in /opt/goodbuild/deploy, AFTER the image
# with this code has been built (deploy.sh / release.sh), so the container has scripts/ and contracts/.
#
#   DAILY_ADMIN=0x… ./launch-daily.sh          # dry run: shows the plan, sends nothing
#   DAILY_ADMIN=0x… ./launch-daily.sh --send   # deploys from the gas wallet (key file, D124), then sets DAILY_CONTRACT_42220
#
# The gas wallet pays the fee; its key is read from /run/secrets/gas_wallet_key inside the container and never printed.
# DAILY_ADMIN is the owner's main wallet: it can pause new completions and nothing else.
set -euo pipefail
cd "$(dirname "$0")"
ENV_FILE=.env.production
[ -f "$ENV_FILE" ] || { echo "No $ENV_FILE here. Run this in /opt/goodbuild/deploy." >&2; exit 1; }
[ -n "${DAILY_ADMIN:-}" ] || { echo "Set DAILY_ADMIN to the admin wallet address." >&2; exit 1; }
SEND=""; [ "${1:-}" = "--send" ] && SEND="--send"
get() { grep -E "^$1=" "$ENV_FILE" | tail -1 | cut -d= -f2- | sed -e 's/^["'"'"']//' -e 's/["'"'"']$//' || true; }
set_var() { grep -vE "^$1=" "$ENV_FILE" > "$ENV_FILE.tmp" || true; printf '%s=%s\n' "$1" "$2" >> "$ENV_FILE.tmp"; chmod 600 "$ENV_FILE.tmp"; mv "$ENV_FILE.tmp" "$ENV_FILE"; }
if [ -n "$(get DAILY_CONTRACT_42220)" ]; then echo "DAILY_CONTRACT_42220 is already set to $(get DAILY_CONTRACT_42220). Refusing to deploy a second one." >&2; exit 1; fi

OUT=$(docker compose run --rm --no-deps -T -e HOME=/tmp \
  -e DAILY_NETWORK=celo -e CONFIRM_MAINNET=yes -e DAILY_ADMIN="$DAILY_ADMIN" -e DEPLOYER_KEY_FILE=/run/secrets/gas_wallet_key web \
  sh -c "node scripts/compile-credits.mjs && node scripts/deploy-daily.mjs $SEND" | tee /dev/stderr)

[ -n "$SEND" ] || exit 0
ADDR=$(printf '%s\n' "$OUT" | sed -n 's/^Set on the server: DAILY_CONTRACT_42220=\(0x[0-9a-fA-F]\{40\}\).*/\1/p')
[ -n "$ADDR" ] || { echo "Could not read the deployed address from the output above. Set DAILY_CONTRACT_42220 by hand." >&2; exit 1; }
set_var DAILY_CONTRACT_42220 "$ADDR"
docker compose up -d web worker
echo "Done. GoodBuildDaily at $ADDR. Verify it on Sourcify, and ask the S5 organisers to register it for GoodBuildIt."
