#!/usr/bin/env bash
# AI credits bought with G$ (D281), first-time setup. Runs ON THE SERVER, in /opt/goodbuild/deploy:
#   ./setup-ai-credits.sh            # says what it would do
#   ./setup-ai-credits.sh --write    # does it
# It starts AntSeed's gateway next to the app. The gateway makes its own wallet, which stays in its volume. This script sets
# price and spending limits, makes one API key for GoodBuild, saves the settings in .env.production and restarts web and worker.
# The key is never printed. Afterwards, open /hackathon/admin/ai-credits and pay with G$.
set -euo pipefail
cd "$(dirname "$0")"
ENV_FILE=.env.production
C=(docker compose --env-file "$ENV_FILE" --profile ai-credits)
GW=("${C[@]}" exec -T ai-credits antseed gateway)

[ -f "$ENV_FILE" ] || { echo "Run this on the server, in /opt/goodbuild/deploy."; exit 1; }
if grep -q '^AI_CREDITS_API_KEY=.' "$ENV_FILE"; then echo "Already set up: AI_CREDITS_API_KEY is in $ENV_FILE. Nothing was changed."; exit 0; fi
if [ "${1:-}" != "--write" ]; then
  echo "Would start the ai-credits service, set its limits, make one key, and restart web and worker. Add --write to do it."
  exit 0
fi
# COMPOSE_PROFILES is one line; adding a second would drop whatever the first one switches on.
if grep -q '^COMPOSE_PROFILES=' "$ENV_FILE" && ! grep -q '^COMPOSE_PROFILES=ai-credits$' "$ENV_FILE"; then echo "COMPOSE_PROFILES is already set in $ENV_FILE. Add ai-credits to it by hand, then run this again."; exit 1; fi

"${C[@]}" up -d ai-credits
echo "Waiting for the gateway (up to 3 minutes)..."
for i in $(seq 1 36); do
  [ "$(docker inspect --format '{{.State.Health.Status}}' "$("${C[@]}" ps -q ai-credits)")" = healthy ] && break
  [ "$i" = 36 ] && { echo "The gateway didn't come up. See: docker compose logs ai-credits. Nothing else was changed."; exit 1; }
  sleep 5
done

# One model only, and prices (dollars per million tokens) at which a build call costs less than at DeepSeek (0.30 new text, 0.006
# repeated text, 1.20 answers). Repeated text may cost more than there, because the other two cost at most half. AntSeed's own
# minimum trust score of 60 stays on. On 29 Dec 2026 two free sellers and one or two paid ones fitted.
# These limits go on the builds' own key. The gateway's are wider, because a key can only narrow them and the contract check
# (D284, docs/DEPLOY.md) uses Opus.
"${GW[@]}" routing set --allow-model deepseek-v4-flash --allow-model claude-opus-5-6 --max-input-price 4 --max-cached-input-price 0.4 --max-output-price 20 --confirm-empty
made=$("${GW[@]}" key create --label goodbuild --daily-limit 10 --json)
field() { printf '%s' "$made" | docker run --rm -i --entrypoint node goodbuild:latest -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>process.stdout.write(String(JSON.parse(s)[process.argv[1]]??"")))' "$1"; }
KEY=$(field apiKey); WALLET=$(field identityAddress); KEY_ID=$(field id)
[[ "$KEY" =~ ^[A-Za-z0-9_.-]+$ && "$WALLET" =~ ^0x[0-9a-fA-F]{40}$ ]] || { echo "The gateway's answer had no key or wallet address. Nothing was saved."; exit 1; }
"${GW[@]}" key policy set "$KEY_ID" --allow-model deepseek-v4-flash --max-input-price 0.15 --max-cached-input-price 0.03 --max-output-price 0.60 --confirm-empty

cp -p "$ENV_FILE" "$ENV_FILE.bak"
umask 077
{ grep -vE '^(COMPOSE_PROFILES|AI_CREDITS_(BASE_URL|API_KEY|BUYER_ADDRESS))=' "$ENV_FILE" || true
  printf 'COMPOSE_PROFILES=ai-credits\nAI_CREDITS_BASE_URL=http://ai-credits:8379/v1\nAI_CREDITS_API_KEY=%s\nAI_CREDITS_BUYER_ADDRESS=%s\n' "$KEY" "$WALLET"
} > "$ENV_FILE.new"
mv "$ENV_FILE.new" "$ENV_FILE"
"${C[@]}" up -d web worker
echo "Done. GoodBuild's AI credits wallet is $WALLET"
echo "Sellers that fit the limits right now (if there are none, don't add credits yet: see docs/DEPLOY.md, AI credits):"
# A gateway that has just started finds its sellers over the first minutes.
for i in $(seq 1 18); do
  sellers=$("${GW[@]}" routing preview --model deepseek-v4-flash </dev/null 2>&1 || true)
  case "$sellers" in *"No eligible seller"*) sleep 10 ;; *) break ;; esac
done
printf '%s\n' "$sellers"
echo "Next: open /hackathon/admin/ai-credits and add credits with G\$. Then back up the wallet: docs/DEPLOY.md, AI credits."
