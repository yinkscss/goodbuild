# Deploying GoodBuild

How production runs today, for anyone (person or agent) working on it. Decision: D27. Never put secrets in this file or in git.

## What runs where
- **Server:** VPS at `193.181.221.210` (iHostio; the owner has written permission for blockchain and testnet work, required by its terms). Ubuntu, with Docker and Coolify.
- **Code and config:** `/opt/goodbuild`. Secrets: `/opt/goodbuild/deploy/.env.production` (mode 600, server only). Template: `deploy/env.production.example`.
- **Containers** (`deploy/docker-compose.yml`, project `goodbuild`): `goodbuild-postgres` (no public port), `migrate` (runs once per deploy), `web` (`next start`), `worker` (`pnpm worker`, `TURN_CONCURRENCY` builds at once) and `checker` (the run check's headless browser, D67: no secrets, no database, no internet; the worker reaches it at `ws://checker:3001/`). If `checker` is down, builds skip the run check and still finish. To turn the check off, remove `RUN_CHECK_WS_ENDPOINT` from the worker in the compose file and run `up -d worker`. The review (D87, DeepSeek looks at screenshots of a finished build and fixes what it sees) and the type check (D68, type errors get one fix and never block) run on every build the checker opens; since D162 neither has a setting, and `VISUAL_REVIEW` and `TYPE_CHECK` do nothing. Harness v2 (D152, [HARNESS_V2_PLAN.md](HARNESS_V2_PLAN.md)) is every build's harness, hard-coded on since 20 Nov 2026; `HARNESS_V2` no longer does anything. A build running during a restart resumes on the harness it started with. Going back to v1 takes a code change (`usesHarnessV2` in `src/server/agent/harness.ts`).
- **Traffic:** visitor → Cloudflare → Coolify's Traefik (`coolify-proxy`, ports 80 and 443) → `web`, routed by the labels in the compose file. Published apps use the same route at `<slug>.goodbuildit.xyz`, and `src/proxy.ts` separates them by Host.
- **Diagram:** [docs/diagrams/goodbuild-production-topology.png](diagrams/goodbuild-production-topology.png) shows the request path, the host firewall, the internal-only checker network and the blocked paths (read-only checks on the server, 13-14 Nov 2026).
- **Coolify** is kept on the server for now by the owner's choice, but the app isn't managed through it. Only its proxy is used. Don't change settings in its dashboard expecting them to affect GoodBuild.

## Preview hosts (D69)
A project's own-build preview is served at `pv-<32 hex>.goodbuildit.xyz`, through the same wildcard DNS and Traefik rule as published apps. The builds are held in the `web` container's memory, so a deploy or restart empties them and the workspace asks for them again. If a second `web` instance is ever added, previews need shared storage first.

## Access
SSH as root with the deploy key, which is not in git:
```bash
ssh -i .data/goodbuild-deploy -o IdentitiesOnly=yes -o UserKnownHostsFile=.data/known_hosts root@193.181.221.210
```
The `landing-publish` worktree that held `.data/` is gone (checked 29 Nov 2026). The owner's default key (`~/.ssh/id_ed25519`) is authorised on the server, so `ssh root@193.181.221.210` works from the owner's machine. The production database: `docker exec goodbuild-goodbuild-postgres-1 psql -U goodbuild -d goodbuild`.

## Reaching Coolify
Its ports aren't public. From a machine with the deploy key, open a tunnel, then browse to http://localhost:8000:
```bash
ssh -i .data/goodbuild-deploy -o IdentitiesOnly=yes -o UserKnownHostsFile=.data/known_hosts -L 8000:localhost:8000 -L 6001:localhost:6001 -L 6002:localhost:6002 root@193.181.221.210
```

## Deploy
**Automatic:** a push to `main`, which normally means a merged pull request, runs the Deploy workflow (`.github/workflows/deploy.yml`). It runs the checks on that exact commit, and deploys only if they pass. Check the result in the repo's Actions tab. Merging is still a production release, so the migration must be safe before you merge. To redeploy without a merge, run the Deploy workflow by hand on `main` from that tab. The checks run first then too, and on any other branch it runs the checks and doesn't deploy.

**The checks** (`.github/workflows/ci.yml`) are lint, typecheck, the full tests, the build and `deploy/test-release.sh`. They run on every pull request and again on `main` before a deploy. A pull request's failed check only blocks its merge if the branch rule below is on. Whether or not it is, a commit that fails on `main` doesn't deploy.

**What doesn't deploy:** a push that changes only `docs/`, since `.dockerignore` keeps that folder out of the image. Root files such as `README.md` do go into the image, so they still deploy. If a deploy failed and a docs-only merge followed, nothing retries it, so run Deploy by hand.

**If several merges land close together:** runs go one at a time, and a newer waiting run replaces an older waiting one, which shows as cancelled. That's normal, since the newer commit contains the older one.

**By hand:** from the repo root, with your changes committed:
```bash
deploy/deploy.sh
```
It copies HEAD, rebuilds the image on the server, runs migrations and restarts. The build takes several minutes. **This skips the checks,** so keep it for when GitHub Actions is down. Deploying a branch by hand leaves the server ahead of `main`, and the next deploy replaces it.

The workflow's GitHub secrets are `DEPLOY_SSH_KEY`, `DEPLOY_KNOWN_HOSTS` (the server's pinned host key) and `DEPLOY_HOST`. If you change the key on the server, update them too.

### Branch rule (owner only, in GitHub)
This stops a pull request with failing checks from being merged. Settings → Branches → Add classic branch protection rule:
1. Branch name pattern: `main`.
2. Tick "Require a pull request before merging". Set required approvals to 0 unless someone else reviews.
3. Tick "Require status checks to pass before merging", then search for and choose `Lint, types, tests, build`. It's only listed once a pull request has run it.
4. Leave "Require branches to be up to date before merging" off. `main` is tested again before each deploy, so a stale pull request can't ship untested, and this avoids rerunning the checks after every merge.
5. Tick "Do not allow bypassing the above settings" so the rule also binds admins.

An open pull request from before CI existed shows the check as "Expected" until its next push, or until it's closed and reopened.

## Rollback
Each deploy tags its image `goodbuild:sha-<first 12 of the commit>`, and the newest 5 stay. `goodbuild:previous` is the image that ran before the last deploy. `goodbuild:latest` is what's running.

On the server, or from a machine with the deploy key (the same `ssh` command as under Access, followed by the path):
```bash
/opt/goodbuild/deploy/rollback.sh previous      # go back one deploy
/opt/goodbuild/deploy/rollback.sh               # list the images, changing nothing
/opt/goodbuild/deploy/rollback.sh sha-abc123def456   # go back to a chosen commit
```
It restarts `web` and `worker` from an image already on the server, in seconds, with no rebuild and no checks. It leaves the database and `migrate` alone. A build in progress is interrupted, as in any deploy.

**Then revert the bad commit on `main`.** The rollback only lasts until the next deploy, which ships `main` again, bad commit included. The revert's own deploy keeps the rolled-back image as `previous`.

**A rollback can't undo a migration.** The database stays as the newer code left it, and old code runs against it.

| What the bad deploy's migration did | Is rollback safe? |
|---|---|
| Nothing | Yes |
| Added a table, or a column that's nullable or has a default | Yes. Old code ignores them. Check that the new code didn't write values the old code can't read, such as a new status. |
| Added a unique index, check or foreign key to an existing table | **Maybe not.** It still looks like an addition, but old code's writes fail if they break the new rule. Check that they can't. |
| Added a `NOT NULL` column with no default | **No.** Old code's inserts fail. |
| Dropped or renamed a table or column, or changed a type | **No.** Old code's queries fail. |

So migrations only add, and in ways old code can still write to. To remove or rename something, stop using it in one deploy and drop it in a later one, once rolling back past that point is no longer needed. Searching `0000` to `0009` found no drop, rename or type change, and no added `NOT NULL` column without a default. In `0005` to `0009`, the one constraint added to an existing table is the unique index `publications_client_idx` in `0006`. These were text searches of the SQL, not a test of old code against the new schema. Before rolling back, check what's new with `git diff --stat <good commit> <bad commit> -- drizzle`.

If the migration itself is the problem, a rollback won't fix it. The options are a new forward migration, which is the normal answer, or restoring a backup (below), which **loses everything written since that backup**. Once real money is in the database, don't restore without reconciling against Paystack and the chain.

A rollback also doesn't change `.env.production` or the files in `/opt/goodbuild`, including the compose file. `NEXT_PUBLIC_*` values go back with the image, since they're fixed at build time. The mainnet switch is in the database, so a rollback keeps its setting, and an image from before D50 reads the old build flag instead (unset, so mainnet is off).

**How far this is tested:** `deploy/test-release.sh` runs both scripts against real Docker in CI, on a throwaway project. UNVERIFIED on the production server until the owner runs the test below. Disk use per image is also UNVERIFIED. The first production run (6 Nov) failed with "No such image" when it tagged the old image by its ID after the build, though CI had passed. Nothing restarted. `release.sh` now holds the old image by name (`outgoing`) before building. Why the server lost the ID is UNVERIFIED (a different Docker image store is likely).

### Test it once on production (owner, before step B of the launch plan)
Do this at a quiet time, since each restart interrupts a running build and the site answers 503 for a few seconds. Run these in `/opt/goodbuild/deploy`:

**Part 1: the same image, so the database isn't at risk.**
1. `df -h /` and `docker system df`. Note the free disk.
2. `./rollback.sh`, to see the list. `previous` should be there. Note the `sha-` tag that has the same image ID as `latest`.
3. `./rollback.sh sha-<the tag from step 2>`. This restarts `web` and `worker` on the image they already run, and proves the script works on this server.
4. `docker compose --env-file .env.production ps`, and open https://goodbuildit.xyz/. Both containers should be up and the site should load.

**Part 2: really going back, only if the migrations allow it.** `previous` is older code running against the newer database.
5. Note the commit in the tag from step 2. Find what `previous` was built from, using the `sha-` tag with its image ID. If it has no such tag, stop here and try again after the next deploy. Otherwise run `git diff --stat <previous commit> <latest commit> -- drizzle` in a checkout of the repo, and check any new migration against the table above. **If one isn't safe, stop here** and try again after a deploy that adds no migration.
6. `./rollback.sh previous`, then repeat step 4.
7. `./rollback.sh sha-<the tag from step 2>`, to return. Repeat step 4.
8. Record the date and how long the site was down in this file.

**If `previous` is older than `0010` (the ledger, D46):** by reading the SQL, old code should work. Its inserts get the new `funding` columns' default, which the new checks accept, and it ignores the new tables. `0010` also changed the `usage_events` user foreign key from cascade to restrict, and a text search found no code before it that deletes users. This hasn't been run, so it's UNVERIFIED until step 6 passes.

**Rolling back past `0012` (holds, D49):** old code keeps working, tested with the old code's SQL. Migrations don't roll back, so the new columns and the running-total ledger check stay, and old code writes nothing that trips them. Old code refuses to start a paid job, which ends it and returns its hold.

## Everyday commands (on the server, in /opt/goodbuild/deploy)
```bash
docker compose --env-file .env.production ps
docker compose --env-file .env.production logs -f web worker
docker compose --env-file .env.production restart web worker
```
- **Free credits (D123).** Settings, all optional: `FREE_POLICY` (`verified` by default; `legacy` brings back D28/D30), `WELCOME_CREDITS` (40; keep it at or above `PAID_MIN_START_MICRO`, now 100000 = 10 credits), `REFILL_CREDITS` (10), `REFILLS_PER_WEEK` (5), `REFILLS_PER_MONTH` (5), `FREE_PLAN_TURNS_PER_DAY` (5), `FREE_BUDGET_CREDITS_PER_MONTH` (5000), `REFILL_REQUIRES_UBI` (on; `off` lets refills skip the G$ UBI claim), `FREE_BUDGET_CREDITS_PER_WEEK` (1250), `REFILL_BELOW_CREDITS` (10; 0 = off), `REFILL_ACTIVE_DAYS` (30; 0 = off), `FREE_PLAN_TURNS_PER_DAY_UNVERIFIED` (2) and `FREE_CREDITS_EXPIRE_DAYS` (30; 0 = off; swept hourly by `pnpm worker` only, not the web process's inline worker) and `FREE_POLICY_START` (set it to the deploy time). Granted this month: `docker compose --env-file .env.production exec -T goodbuild-postgres psql -U goodbuild -d goodbuild -c "select ref_type, count(*), sum(amount_micro)/10000 as credits from ledger_entries where ref_type in ('welcome','refill') and created_at >= date_trunc('month', now()) group by 1"`.
- Real AI spend so far, against the free budget (D29; Under D123 this applies only with `FREE_POLICY=legacy`. `FREE_AI_BUDGET_MICRO`, default 4000000 = $4): `docker compose --env-file .env.production exec -T goodbuild-postgres psql -U goodbuild -d goodbuild -c "select sum(provider_cost_micro)/1000000.0 as usd from usage_events where funding in ('free', 'exempt')"`. Paid and platform spend don't count (D48). A changed setting needs `up -d web worker`, because a restart doesn't reread the env file.
- Take a published app down: `docker compose --env-file .env.production exec web sh -c 'node scripts/takedown.mjs <slug>'`. Add `--restore` to bring it back.
- A takedown also stops the app's data API and keeps its data. Add `--purge-data` to delete what visitors saved in it (D31).
- App data on the whole server: `docker compose --env-file .env.production exec -T goodbuild-postgres psql -U goodbuild -d goodbuild -c "select count(*) as apps, sum(rows) as records, pg_size_pretty(sum(bytes)) as size from app_data_usage where wallet = '*'"`. The limit is `APP_DATA_MAX_TOTAL_BYTES` (default 1 GB). Set it to suit the free disk.
- `NEXT_PUBLIC_*` values are fixed at build time, so changing one needs a deploy. Other values need a restart with `up -d`.
- **AI account empty: pause and hold (D177).** The first build that fails because the DeepSeek or Anthropic account is out of money pauses builds for every worker and sends one Telegram message. An empty DeepSeek account holds every new build (each starts on DeepSeek). An empty Anthropic account holds only the builds that failed on it; the rest keep running. People's requests are saved and wait in the queue; they see "Your request is saved and will start on its own". Every 3 minutes the worker checks the account (DeepSeek's balance, or a 1-token Anthropic call), and when it works builds start again in order, with a "builds are back on" message. To restart at once after a top-up: `docker compose --env-file .env.production exec worker pnpm provider:resume` (or `provider:resume deepseek`). What's paused now: `docker compose --env-file .env.production exec -T goodbuild-postgres psql -U goodbuild -d goodbuild -c "select provider, paused_at, reason, last_balance, balance_currency, low_alert_sent_at from provider_status"`.
- **Low DeepSeek balance (D177).** The worker reads DeepSeek's balance every 5 minutes and sends one Telegram message when it drops below 5 USD (35 CNY for a yuan account), again only after a top-up. `DEEPSEEK_LOW_BALANCE` changes the line (in the account's currency). DeepSeek reporting the balance can't pay (`is_available: false`) pauses builds before any of them fails. To size the line, DeepSeek spend per day: `docker compose --env-file .env.production exec -T goodbuild-postgres psql -U goodbuild -d goodbuild -c "select date_trunc('day', created_at) as day, sum(provider_cost_micro)/1000000.0 as usd from usage_events where model like 'deepseek%' and created_at > now() - interval '14 days' group by 1 order by 1"`.
- **Weekly funnel (D177), read-only:** `docker compose --env-file .env.production exec worker pnpm funnel` (add `-- --weeks 12` or `-- --json`). Per week a project was started (Mondays, UTC): projects started, got a version, published, deployed a contract; and build errors per week by cause (`ai_account_empty`, `ai_unavailable`, `credits`, `free_allowance_used`, `connection`, `timeout`, `stalled`, `interrupted`, `other`). It prints counts only, never prompts or error text, inside a READ ONLY transaction.
- **Weekly AI margin (D185), read-only:** `docker compose --env-file .env.production exec worker pnpm margin` (add `-- --weeks 12` or `-- --json`). Credit charged for paid AI less refunds, against AI cost by who paid, per week. AI cost only.
- **S5 dashboard gap (D244), read-only:** `docker compose --env-file .env.production exec worker pnpm s5:uncounted` (add `-- --json`). GoodDollar-verified people the GoodData S5 dashboard can't count (no transaction with a project 189 address since 1 Nov), by wallet kind and recent visits, plus last week's check-in reports (`checkin_events`). Reads FlowState and Blockscout; writes nothing.

## The mainnet switch (D50)
Who may start a new Celo mainnet deploy is a row in the database (`app_settings`, key `mainnet_access`), read on every prepare. It takes effect on the next request, with no rebuild and no restart. Settings: `off` (also what a misspelled or unreadable value means), `admins` (wallets in `ADMIN_WALLETS`), `everyone`. **With no row, `MAINNET_DEFAULT_MODE` in `.env.production` applies, and with that unset the default is `everyone`** (D51, `src/server/settings/mainnet-access.ts`). Production had no row and no variable on 14 Nov 2026, so mainnet was open to every signed-in wallet. The old `NEXT_PUBLIC_ENABLE_MAINNET` is gone and does nothing.
- **Turning it off stops new mainnet prepares only.** A transaction already signed and sent is still recorded, and withdrawals and the old-funds card keep working. Sepolia is never affected.
- **Look:** `docker compose --env-file .env.production exec -T goodbuild-postgres psql -U goodbuild -d goodbuild -c "select * from app_settings"`. No row means `MAINNET_DEFAULT_MODE`, or `everyone` when that is unset.
- **Change it by SQL (works with no admin wallet set up):** `... psql -U goodbuild -d goodbuild -c "insert into app_settings (key, value) values ('mainnet_access', 'off') on conflict (key) do update set value = excluded.value, updated_at = now(), updated_by = null"`. Use `off`, `admins` or `everyone`.
- **Or as an admin:** `PUT /api/mainnet` with `{"mode":"off"}` while signed in with a wallet in `ADMIN_WALLETS`. `GET /api/mainnet` gives each viewer a yes or no.
- `ADMIN_WALLETS` is in `.env.production`, so adding the first admin needs `up -d web worker`. With it empty, `admins` lets nobody in.
- **Don't set `everyone` before step G1.** Until the GoodDollar check is enforced at prepare, nothing on the server asks for verification.
- The migration for the table is additive (`0013`), so a rollback to older code keeps working: older code ignores the table and never opens mainnet.

## Backups
Two kinds run side by side. Keep both.

**Nightly, on the server:** `deploy/backup.sh` runs from root's crontab and keeps 7 days in `/var/backups/goodbuild`. A lost server loses them too. Since D31 they also hold what published apps' visitors saved, including records deleted in the last 7 days. They're the quickest way back from a bad migration, with no key or download. On 6 Nov a read-only check found one cron entry and one systemd timer for backups. Whether both run `backup.sh` is UNVERIFIED (`crontab -l`, `systemctl list-timers`). If they do, remove one.

Restore a nightly copy into an empty database:
```bash
docker compose --env-file .env.production exec -T goodbuild-postgres pg_restore -U goodbuild -d goodbuild --clean --if-exists < /var/backups/goodbuild/<file>.dump
```

### Off-site backups (D47)
**Not running until the owner does the setup below.**

`deploy/offsite-backup.sh` runs every hour from `goodbuild-offsite-backup.timer`:
1. It takes a `pg_dump` (custom format) of `goodbuild-postgres`. In the same database snapshot it records the figures in `deploy/backup-checks.sql`: rows per table and the ledger totals (D46).
2. It encrypts the dump and figures with [age](https://age-encryption.org) to the owner's **public** key. The private key never goes on the server, so someone who takes over the server can't read old backups.
3. It uploads the file twice: as `hourly/goodbuild-<UTC time>.tar.age`, and over `daily/goodbuild-<date>.tar.age`, so each day keeps its last good copy. `curl` signs the upload, and the bucket key reaches it on stdin, never on the command line or in logs.
4. It pings a health check at start, on success and on failure.

| What | Kept for | Why |
|---|---|---|
| `hourly/` | 48 hours | Recent mistakes lose at most an hour. Two days covers a weekend's late discovery. |
| `daily/` | 30 days | Covers problems noticed late, such as a slow data bug. Longer keeps deleted user data longer than needed (D31). |
| Nightly on the server | 7 days | Fast local restore. Unchanged. |

The bucket's own lifecycle rules delete old copies, not the script. So the server's key only needs to write. A server that's taken over can't delete the off-site copies.

**Size and cost:** each copy is about the size of the nightly dump (about 760 KB on 6 Nov), so 78 copies come to well under 1 GB.

**Recommended destination: Backblaze B2** (the owner still has to choose, D47). B2 application keys can be made **write-only**, which suits the design above. Cloudflare R2 works with the same scripts, and the domain is already on Cloudflare. All prices below are UNVERIFIED, so check before signing up:
- **B2:** the first 10 GB is free, then about $6 to $7 per TB a month. It's UNVERIFIED whether signing up needs a card.
- **R2:** the first 10 GB a month is free, then about $0.015 per GB, with no download fees. Cloudflare asks for a payment method before turning R2 on (UNVERIFIED). D27 records a declined card at another vendor. Whether R2 tokens can be write-only is also UNVERIFIED.

At this size either should cost $0 a month.

#### Setup (owner)
These files reach `/opt/goodbuild/deploy` with the first deploy after this is merged.

**1. Make the encryption key on your own computer, not the server.**
```bash
brew install age            # or: apt install age
age-keygen -o ~/goodbuild-backup.agekey
```
It prints `Public key: age1...`. That public key goes on the server. The file holds the private key:
- Store it in your password manager.
- Keep a second copy offline, such as printed or on a USB stick kept elsewhere.
- **If the private key is lost, every backup is unreadable.** If it leaks, make a new key, put the new public key on the server, and treat old backups as readable by whoever has it.
- Optionally, add a second person's public key on another line of the recipients file. Either key can then restore.

**2. Make the bucket (B2):**
- Create a private bucket, such as `goodbuild-db-backups`, with default encryption on.
- Lifecycle rules (Lifecycle Settings, custom), all UNVERIFIED against B2's current screens:
  - `hourly/`: hide after 2 days, delete 1 day after hiding.
  - `daily/`: hide after 30 days, delete 1 day after hiding.
  - The day's copy is overwritten every hour. Hiding then deletion also removes those older versions.
- Create two application keys, both limited to this bucket:
  - **Write Only,** for the server.
  - **Read Only,** for restore drills, kept on your computer.
- Note the S3 endpoint shown on the bucket page, such as `s3.us-west-004.backblazeb2.com`. The region is the part after `s3.`.

**3. Make the alert:** a free [healthchecks.io](https://healthchecks.io) account (free plan UNVERIFIED). Add a check with period **1 hour** and grace **1 hour**, and email yourself. You'll then hear within about 2 hours of the last good backup. This also works when the server itself is down, which a check run on the server can't do. Copy its ping URL.
- A failed run pings `/fail`, which marks the check down straight away. So one bad hour emails you, not only 2 hours of silence.
- A blank `HEALTHCHECK_URL` turns the alert off without any warning.

**4. Install on the server, as root:**
```bash
apt-get install -y age
curl --version | head -1    # needs 7.75 or newer, for --aws-sigv4
install -d -m 755 /usr/local/lib/goodbuild-backup
install -m 755 /opt/goodbuild/deploy/offsite-backup.sh /usr/local/lib/goodbuild-backup/
install -m 644 /opt/goodbuild/deploy/backup-checks.sql /usr/local/lib/goodbuild-backup/
install -d -m 700 /etc/goodbuild
install -m 600 /opt/goodbuild/deploy/offsite-backup.env.example /etc/goodbuild/offsite-backup.env
nano /etc/goodbuild/offsite-backup.env   # endpoint, region, bucket, the WRITE-ONLY key, ping URL
echo 'age1...your public key...' > /etc/goodbuild/backup-recipients.txt
/usr/local/lib/goodbuild-backup/offsite-backup.sh   # by hand first: expect "ok: hourly/..."
install -m 644 /opt/goodbuild/deploy/goodbuild-offsite-backup.service /opt/goodbuild/deploy/goodbuild-offsite-backup.timer /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now goodbuild-offsite-backup.timer
systemctl list-timers goodbuild-offsite-backup.timer
```
- **Why not `.env.production`:** the keys live in `/etc/goodbuild`, because `.env.production` is passed to the web and worker containers.
- **Why `/usr/local/lib`:** the script runs from there, so a deploy can't replace it mid-run. After a change to `offsite-backup.sh` or `backup-checks.sql`, run the two `install -m` lines again.
- **Logs:** `journalctl -u goodbuild-offsite-backup -n 50`.
- **Exit codes:** 75 means the previous run still held the lock, and that run did nothing.

**5. Run the first restore drill** (below) within a day, and record it.

#### Restore drill (owner, monthly, and before step B of the launch plan)
`deploy/restore-drill.sh` downloads a backup and decrypts it with your private key. It restores the backup into a new, throwaway Postgres container, with no network and a random name, deleted afterwards. Then it checks that every figure taken at backup time comes out the same. It never connects to production or any other database.

Run it on your own computer, which needs Docker, `age` and `curl`. The private key then never touches the server. It has only been run on Ubuntu (in CI). Running it on a Mac is UNVERIFIED. macOS's built-in bash is 3.2, so if it fails there, run it with `/opt/homebrew/bin/bash` or `/usr/local/bin/bash` (`brew install bash`).
1. Copy `deploy/offsite-backup.env.example` to `~/.config/goodbuild/restore.env` and `chmod 600` it.
2. Fill in the endpoint, region, bucket and the **read-only** key. Leave the server-only lines.
3. Run:
```bash
deploy/restore-drill.sh --identity ~/goodbuild-backup.agekey --latest
```
- It ends with `PASS` or `FAIL` and prints a record line. Add the line to the table below.
- For a chosen copy, use `--key daily/goodbuild-2026-11-06.tar.age`.
- For a downloaded file, use `--file <path>`.

| Date | Backup restored | Contents | Restore time | Result | By |
|---|---|---|---|---|---|
| YYYY-MM-DD | (first drill not yet run) | | | | |

**Ledger totals:** the ledger (D46, migration 0010) is on `main`, so once it has been deployed the figures also include the ledger total, the balance total, the last entry number, and how many balances differ from their entries (must be 0). Before 0010 runs, those lines are simply absent.

#### Recovering production from an off-site copy (not yet drilled)
1. Decrypt on your computer:
```bash
age -d -i ~/goodbuild-backup.agekey -o payload.tar <file>.tar.age && tar -xf payload.tar goodbuild.dump
```
   - `--latest` only looks in `hourly/`, so after about 48 hours with no backups it finds nothing. Name a daily copy instead: `--key daily/goodbuild-<date>.tar.age`, or download it.
2. Copy `goodbuild.dump` to the server.
3. Stop `web` and `worker`, restore it with the nightly command above, and start them again.
4. This **loses everything written since that backup.** With real money in the database, reconcile against Paystack and the chain before reopening.

#### How far this is tested
`deploy/test-offsite-backup.sh` runs in CI on every pull request. It uses real Postgres 16, real `age`, MinIO standing in for the bucket, and keys made up for the run. It covers:
- The backup and restore cycle, with exact matching of the figures.
- Picking the newest copy.
- The wrong key, a corrupted file and a truncated file.
- A refused upload, a held lock and the database being down. Each of these fails cleanly, pings `/fail` where it should, and leaves no plain dump behind.
- A readable config, and a private key put where the public one belongs. Both are refused.

**The deploy gate depends on an archived image.** MinIO's own images have left Docker Hub, and quay.io refused the pull. So the test uses `bitnamilegacy/minio`, which gets no updates and may be removed. This test is part of the required check, so if that pull starts failing, deploys are blocked. The fix is to swap in a maintained stand-in, such as versitygw or rustfs.

UNVERIFIED until the owner's first run:
- B2's (or R2's) acceptance of these signed uploads.
- That B2's write-only key allows the upload.
- The lifecycle rules.
- The server's curl version.
- The timer on the server.
- The drill on a Mac.

## GoodBuild Credits v2 on Celo mainnet (D56, replaces D51 to D55's CELO purchase)
**Deployed on 9 Nov 2026** from the gas wallet: `GoodBuildCredits` at `0x800a4cb107f788fece1e7fa73aeeec1bce7e8c2f` on Celo mainnet (block 82304791). Read back from the chain: owner `0xf0449277E30CC9063147bfB9Ecdf036BF9d41531`, total supply 10,000,000 credits, G$ `0x62B8…9c7A`, quote signer `0x1D351a8e387e0BA35F37B737768939c0E39da34b`, max 1,000 credits per quote. The signer key is in the server's `.env.production` as `CREDITS_QUOTE_SIGNER_KEY`. **Still to do after merging and redeploying this PR:** add `CREDITS_CONTRACT_42220=0x800a4cb107f788fece1e7fa73aeeec1bce7e8c2f` and `CREDITS_START_BLOCK_42220=82304791` to `.env.production` and restart web and worker (not set earlier because the running code still expects the old CELO contract), then verify the source on Sourcify/Celoscan. **Source verified on Sourcify on 14 Nov 2026** (exact match, creation and runtime; deploy tx `0xcfc8aae806d445a236f326f047695c0b01a1a7210c8cc4b8eda9427a11bfb120`), rebuilt from `contracts/GoodBuildCredits.sol` with solc 0.8.28, optimizer 200, paris and OpenZeppelin 5.1.0. Celoscan's own verification is not done. Steps 1 and 2 below were done by hand with the same script; `launch-credits.sh` is the repeatable version.
Owner-run checklist:
1. **Merge the PR and redeploy** (`deploy.sh`) so the image has the new code, the `0015` migration and `scripts/`.
2. **On the server**, in `/opt/goodbuild/deploy`: `./launch-credits.sh` (dry run), then `./launch-credits.sh --send`. It makes the quote-signing key (`CREDITS_QUOTE_SIGNER_KEY`, stays in `.env.production`), deploys `GoodBuildCredits` from the gas wallet (`GAS_WALLET_PRIVATE_KEY`, about 33 CELO on 8 Nov 2026), with **admin `0xf0449277E30CC9063147bfB9Ecdf036BF9d41531`** and the real G$ `0x62B8B11039FcfE5aB0C56E502b1C372A3d2a9c7A`, then writes `CREDITS_CONTRACT_42220` and `CREDITS_START_BLOCK_42220` and restarts. The script reads `owner()`, `totalSupply()` (10,000,000 credits), `goodDollar()` and `quoteSigner()` back from the chain and prints them: check them.
3. **Verify the source** on Sourcify or Celoscan (solc 0.8.28, optimizer 200 runs, EVM paris, OpenZeppelin 5.1.0).
4. **Optional env:** `CREDITS_PRICE_BUFFER_BPS` (default 500 = 5% on top of the G$ market price), `GD_USD_FALLBACK` (the expected G$ price, default 0.00011; quotes are refused if the live price is 5 times off it), `CELO_RPC_URL`, `MAINNET_DEFAULT_MODE`.
5. **The admin** (a wallet you control) can: `withdraw(token, to, amount)` (G$, any token, or CELO with `address(0)`), `grant(account, credits, ref)`, `setQuoteSigner`, `setMaxPerQuote`, `pause`/`unpause`, and two-step ownership transfer.
6. **First purchase:** buy the 10-credit pack with a small G$ balance and watch the pill. Quotes last 10 minutes; a quote that was never paid costs nothing.
7. **Not covered:** an audit, a lawyer's review of selling credits for G$, reconciliation of the G$ held against credits sold, and the G$ exit cost (the 5% buffer is a guess until measured).

## DNS (Cloudflare)
`goodbuildit.xyz` and `*` are `A` records to the server, `www` is a `CNAME` to the root, all Proxied. SSL/TLS is Full. The `MX` and SPF `TXT` records are Namecheap email forwarding and were left alone.

## Requirements that are easy to break
- **Cloudflare must proxy `goodbuildit.xyz` and `*.goodbuildit.xyz`**, with SSL mode **Full**. The US and sanctions block reads `cf-ipcountry`. With no proxy there is no header, and the block lets everyone through.
- **Firewall (`deploy/firewall.sh`, run at boot by `goodbuild-firewall.service`):** Docker's published ports skip `ufw`, so the rules are in the `DOCKER-USER` chain. Only Cloudflare reaches 80 and 443, and Coolify's ports (8000, 8080, 6001, 6002) are closed to the internet. Without this, a visitor could reach the server directly, fake a country header and skip the block. If Cloudflare publishes new IP ranges, restart the service.
- Don't set `BACKEND_ORIGIN` or `EDGE_SECRET` here. They're for the Vercel setup (D26), and `EDGE_SECRET` alone makes the server refuse everything.
- **Keep the database's service name unique.** `web` joins Coolify's network, where `postgres` is Coolify's own database. With that name, web connected to the wrong server and got a password error.
- **Magic's content security policy** (Magic dashboard, Settings) must list `https://forno.celo-sepolia.celo-testnet.org` and `https://forno.celo.org`. Without them, email wallets can sign in but deploys fail with `[-32603] Failed to fetch`. Changing the RPC URL or the Magic app means updating this too.
- Solidity compiling reads `node_modules` at runtime, so the image can't be pruned or made standalone.

## Known issues
- **Preview:** the live preview loads its bundler from CodeSandbox. It sometimes answers 503 and the preview shows "Couldn't connect to server" with `TIME_OUT`, and pressing Try again worked when this happened on 5 Nov 2026. The site isn't at fault. Self-hosting the bundler would remove this (Q36).
- **`backup.sh` reads stdin** through `docker compose exec`, so don't chain it before another command that needs the same input.

## Testing the live site
The throwaway wallet in `.data/throwaway-wallet.key` (Celo Sepolia only) can sign in and deploy from a script. A real build costs real AI money, about $0.35 for a one-contract app. Delete its test data afterwards. Its address is in `HANDOFF.md`.

## Status of this setup
See "Hosting" in `HANDOFF.md`. It has one server and no failover, which suits the one-month testnet beta. Before M6 takes real money, set up the off-site backups (D47) and record a restore drill. Moving the database off the box is challenged in MAINNET_PLAN.md section 10.

## Gas grant key (D124)

The hackathon vote's network fee is paid from the gas wallet. The web app reads its key from a file, not from the environment.

1. Deploy this release so the image has the new code and migration 0024 runs.
2. On the server, in `/opt/goodbuild/deploy`: `./install-gas-key.sh` (dry run, prints the gas wallet address, which should be `0x26b0c612e2073c368557929861d1eb665c5924cb`), then `./install-gas-key.sh --write`, then `docker compose up -d web`.
3. Check the hackathon admin page: the "Network-fee fund" tile shows the balance and no "Off" note.
4. Remove `GAS_WALLET_PRIVATE_KEY` from `.env.production` and restart web and worker, so the key stops being an environment variable.
5. To pause grants at once: `insert into app_settings (key, value) values ('gas_grants', 'off') on conflict (key) do update set value = 'off';` Set `'on'` to resume.

6. **Mainnet deploy fees (D157)** use the same key and wallet. Deploy this release so migration 0032 runs; no new setup. Pause only deploy top-ups: `insert into app_settings (key, value) values ('gas_deploy_grants', 'off') on conflict (key) do update set value = 'off';`. Watch the "Deploy fees today" tile. Limits are constants at the top of `src/server/gas-grant/deploy-grant.ts`.

### Ambassador program
Run migration `0034_ambassador_payouts`. Configure `AMBASSADOR_START` (ISO UTC launch timestamp). `ADMIN_WALLETS` controls `/home/referrals/admin` and is also the set of wallets payments are confirmed from, so pay from an admin wallet (`AMBASSADOR_PAYOUT_WALLETS` is an optional override, no longer needed). Rewards are fixed at 5,000 G$ and request minimum is 25,000 G$. Manually transfer the exact requested G$ to the frozen request wallet only after marking Processing. Record the transaction hash and wait 30 blocks before confirmation. Review overdue requests daily; target is 24 hours after submission. Never return a Processing request to review until both mined and pending transfers have been reconciled. Historical referrals earn no G$. Program balances are database liabilities, while completed payments are verified G$ transfers on Celo.


## Rewards wallet (D196, 4 Dec 2026)
Address `0x01AC17dE44222dF5ea96a7843a5f1dc800C7aE47` on Celo. Key created on the server at `/opt/goodbuild-secrets/rewards_wallet_key` (uid 1000, mode 0400), the same pattern as the gas wallet. Nothing reads it yet. The offsite backup does not include `/opt/goodbuild-secrets`: keep an offline copy of this key.

## GoodBuildDaily (D197, deployed 4 Dec 2026)
`GoodBuildDaily` at `0xA04392D4a10e8DD58F5D98210dfce56a6b2D0361` on Celo mainnet, deployed from the gas wallet (nonce 15, around block 84443391). Admin read back from the chain: `0xf0449277E30CC9063147bfB9Ecdf036BF9d41531` (the owner's main wallet). `DAILY_CONTRACT_42220` is set in the server's `.env.production`. Still to do: verify the source on Sourcify, and ask the S5 organisers to register it and the rewards wallet `0x01AC17dE44222dF5ea96a7843a5f1dc800C7aE47` for GoodBuildIt. `deploy/launch-daily.sh` refuses to deploy a second one while the variable is set.

## GoodBuildCashout (D201, deployed 4 Dec 2026)
`GoodBuildCashout` at `0xa2c331f7506114a5b88662D5428f5C49E6e24e33` on Celo mainnet, deployed from the gas wallet (nonce 17). Read back from the chain: admin `0xf0449277E30CC9063147bfB9Ecdf036BF9d41531` (the owner's main wallet; it can only pause and hand the role on), not paused, USDC `0xcebA…118C`. `CASHOUT_CONTRACT_42220` is set in the server's `.env.production`. Cash out stays "opens soon" until `PAYCREST_API_KEY` and `PAYCREST_API_SECRET` are set too. On this server `docker compose run` hangs pulling `goodbuild:latest`; deploys use `docker run` on the web container's image with `/opt/goodbuild-secrets` mounted.

## AI credits bought with G$ (D281)
What it does: the owner pays G$ on a GoodBuild page, GoodDollar turns it into credits on AntSeed, and builds spend those credits before DeepSeek's balance. DeepSeek stays as the second way, so nothing stops when the credits run out.

**Set up once, on the server** (needs the release with D281; about 5 minutes):

```bash
cd /opt/goodbuild/deploy && ./setup-ai-credits.sh --write
```

It starts the `ai-credits` service, limits it to `deepseek-v4-flash` at prices that make a build call cheaper than at DeepSeek, and to 10 dollars a day, makes one key and restarts web and worker. The key is never printed. The gateway makes its own wallet and only its address leaves it.

**Before adding credits, read the list of sellers it prints at the end.** Right after a start the gateway may not have found the sellers yet (30 Dec 2026: none at first, four two minutes later), so the script waits a little for them. A list that stays empty means nobody fits the limits right now, and the credits would sit unused. On 29 Dec 2026, within the hour, two free sellers and one or two paid ones fitted (0.09 and 0.13 dollars per million tokens of new text); it changes by the minute. AntSeed ranks the free ones first, so credits can last much longer than expected. The limits for builds are on their key: `antseed gateway key policy set <key id>` (the full line is in the script). The gateway's own limits are wider, because a key can only narrow them.

**Add credits:** sign in with a wallet in `ADMIN_WALLETS`, open `/hackathon/admin/ai-credits`, type the G$ and sign once. About 5 dollars is a good first amount: one seller can hold 1 dollar aside. The page refuses more than AntSeed's limit for the wallet, because over it the G$ is spent and no credits arrive. Never send G$ to the vault with a plain transfer: it names no buyer, so it earns nothing.

**Back up the wallet** right after setup and after every upgrade. Its keys exist only in the `goodbuild_ai-credits-data` volume; losing it loses the credits. The nightly database backup does not include it. AntSeed's own export asks for a password (the owner types it): `docker compose --env-file .env.production exec ai-credits antseed gateway export --out /var/lib/antseed/backup.bundle`. Then copy that file off the server, because a copy on the same server is not a backup. Not run yet on production.

- **Is it used?** `docker compose --env-file .env.production logs worker | grep ai-credits` lists every call that fell back to DeepSeek, with the reason. What it spent: `docker compose --env-file .env.production exec ai-credits antseed gateway usage`.
- **Who can answer right now, and why others can't:** `docker compose --env-file .env.production exec ai-credits antseed gateway routing preview --model deepseek-v4-flash --all`.
- **Turn it off:** empty `AI_CREDITS_API_KEY` in `.env.production`, then `docker compose --env-file .env.production up -d web worker`. Builds use DeepSeek only.
- **Keep a little on DeepSeek.** It still reads pictures (the look at a finished page, uploads, follow screenshots). With DeepSeek empty and the credits working, builds carry on: the look is skipped, and someone who uploaded a picture is told it couldn't be seen.
- **Claude via G$ credits (Sonnet and Opus)**: see the opt-in procedure below. The existing DeepSeek key and its budget stay unchanged.
- **Low credits:** one Telegram message under 2 dollars, at most every 6 hours.
- **A payment that never arrives as credits:** the page keeps it and "Check again" is safe to press. After an hour, send GoodDollar the transaction.
- **Who sees the text:** each call, with the person's request and the app's code, goes to an independent seller on AntSeed instead of DeepSeek.


### G$-funded Sonnet and Opus: verify before enabling (2 Jan 2027)

The owner's platform may use G$ to fund either Claude tier. The route is supported in code but does not become active merely because a seller announces a Claude model. Normal builds retain their existing tiers and credit rates. Sonnet goes through AntSeed for the runner's existing strong text/tool calls, then direct Anthropic, then the existing cheap fallback if no output was emitted. Images keep their direct route. Opus remains the optional second-reader contract check; no promise of an audit. Separate circuit breakers and separate gateway keys avoid sharing failure state or spending permissions with routine DeepSeek calls.

**Live read-only observations, 2 Jan 2027:** Sonnet 5.5 is refused by the current effective gateway policy (403). Searching the dot-version alias `claude-sonnet-5.5` yields more candidates than the hyphen query. [Super Seeder](https://super-seeder.com/) advertises verified identity, healthy tool-capable Sonnet, matching model-check result on that alias, trust 86/100, $1.885356 input / $0.094267 cached / $9.42678 output per million tokens. It describes forwarding requests through participants' Venice keys. [Malibu](https://malibu.tech/) advertises healthy Sonnet with a matching model check, trust 60.2, $1.59/$0.08/$7.97, but tool support and upstream relay authorization are unverified. [Venice's API terms](https://venice.ai/legal/tos) §7.3 allow powering end-user products subject to protective flow-down terms, while §10.3 requires compliance with upstream model provider policies; that is not proof that any particular relay's account is authorized. For Opus, [Banter](https://github.com/duggy-ai/banter) advertises trust 75.7, healthy, $2/$0.10/$10 and an identity-bound seller-node TEE, but its own documentation makes clear the upstream model does not run in that TEE. The gateway lists api.surplusintelligence.ai and relay.antseedmarkets.com as its upstreams, no Opus 5.6 model-check result, and a mismatch for Opus 5.5. Apex Ant, the previously tested Opus seller, now advertises $2.60 input/$13 output, beyond the previous $2.50/$12 ceilings. These are candidate sellers for verification, not a recommendation to send customer data yet. Prices and discovery change; recheck at activation. No key was created or enabled and no model call or payment was sent in this inspection.

**Opt-in procedure (not a deployment command, and never lower trust or price ceilings simply to make a seller eligible):**

1. Read the public catalog: `antseed gateway peers --model claude-sonnet-5-5 --json` or the equivalent for Opus. Check identity verification links and signed peer binding. Confirm with the operator, through independently verifiable documentation, its right to supply Claude as part of its service and its prompt/code retention, access, processing and upstream terms. A trust score, model-check result or enclave alone is not proof of permission. AntSeed itself [warns against unauthorized raw API resale](https://antseed.com/docs/provide/) and describes [identity proofs](https://antseed.com/docs/provide/verified-identity/). Do not use subscription credentials or a seller that misrepresents its model.
2. Pin exactly the validated peer ID (40 hex characters, no 0x) and supported model alias. Confirm the seller satisfies the minimum 60 trust, price ceilings and health/verification checks. Test **synthetic** multi-turn tool use, cancellation, streaming, cache token accounting and the 12-contract test cases before activation. For Opus, at least 7 of 8 planted defects found and at most one false alarm, as D284 requires. No customer prompt or code in verification.
3. Inspect the current gateway-wide policy before any update. Add the verified exact model if it is not permitted, preserving existing allowed models, trust and price settings. Do not run the initial setup script again. Create **one new key per route**, separately capped; never expose key JSON or put it in source control. Existing routine-build cap remains $10/day. Proposed initial capped trial: Sonnet $5/day and Opus $5/day (the previously specified contract-review cap). Total theoretical gateway-key maximum would be $20/day if all three caps were reached, before direct-provider costs. The wallet still must be funded. A key's budget and policy are enforced by the gateway, not by app environment variables. Confirm the additional budget and specific seller before provisioning.
4. Example key-policy commands, after identity, budget and actual key creation have been approved. Replace placeholders with the actual verified peer and key IDs. Exact aliases must match the app configuration:
   ```bash
   antseed gateway key policy set <sonnet-key-id> --allow-model claude-sonnet-5-5 --allow-peer <verified-sonnet-peer> --min-trust 60 --max-input-price 2 --max-cached-input-price 0.1 --max-output-price 10
   antseed gateway key policy set <review-key-id> --allow-model claude-opus-5-6 --allow-peer <verified-opus-peer> --min-trust 60 --max-input-price 2.5 --max-cached-input-price 0.2 --max-output-price 12
   ```
   Enable the gateway's response verifier where it supports the specific model and peer and confirm it rejects failed checks. Preview both key policies and test refusal for another seller/model. Do not use `--confirm-empty` to bypass lack of eligible providers; no traffic should reach arbitrary sellers.
5. Only after the verified route proves usable, set the corresponding `AI_CREDITS_SONNET_ENABLED=1`, `AI_CREDITS_SONNET_API_KEY`, `AI_CREDITS_SONNET_VERIFIED_PEER`, optional `AI_CREDITS_SONNET_MODEL`, and `AI_CREDITS_REVIEW_ENABLED=1`, `AI_CREDITS_REVIEW_API_KEY`, `AI_CREDITS_REVIEW_VERIFIED_PEER`, optional `AI_CREDITS_REVIEW_MODEL` in the server-only .env.production file. Each key must differ from the cheap key, direct Anthropic/DeepSeek keys and the other Claude key. The app accepts only the same supported Sonnet 5.5 / Opus 5.6 version's known aliases, and calls `<peer>@<model>` (a [hard AntSeed pin](https://antseed.com/docs/api/routing/)). Anthropic Messages uses the gateway key as Bearer auth, [not x-api-key](https://antseed.com/integrations/claude-code/).
6. Recreate web and worker so the changed environment is actually loaded: `docker compose --env-file .env.production up -d --force-recreate web worker` (a plain restart does not reload env files). Run this only after these checks and verify health and budget usage. Review logs for `[ai-credits-sonnet]` and `[contract-review]`. Disable each route independently by emptying its ENABLED setting, then recreating both with the same command; existing direct fallback and DeepSeek remain available. Existing review-key-only configuration cannot silently activate Opus: explicitly enable and pin a verified seller. Existing production has no Claude key set, so this migration needs no production setting changes.

### Hackathon rank 11–20 prize requests (D287)
Migration 0067 creates the award table. Deployment does not open any claims. The owner opens requests explicitly at `/hackathon/admin/prize-claims` after reviewing the frozen final results (214,955 G$ including earned approval bonuses). Funding is separate. Before any manually approved payment, reconcile the wallet's transfer history; CSV is an award/request record, not a proof the wallet is funded or that an unrecorded payment never happened. Configure `HACKATHON_PRIZE_PAYOUT_SENDER` only with the owner's approved public Celo sender address. It is not a private key. Without it, receipt recording stays off. After the separate payment, verify its hash on the admin page; only an exact, confirmed G$ transfer to the known award wallet is accepted. This feature never signs or sends a transaction, and it does not draw from or modify the daily reward bank.


### Builder response quality selector
The workspace exposes only product labels, not provider names. Auto is the default and retains normal routing. Fast selects the existing cheap text tier for the next manually submitted turn; visual and image-reading requests retain automatic routing. Advanced appears unavailable until a verified, separately budgeted Sonnet route is explicitly configured, and requires an established build and credit-funded coding request (not planning or platform sponsorship). Its eligible text calls are pinned to that route, cannot silently fall back to the cheaper/direct route or replay a partially emitted request, and pause when the remaining held credits cannot fit the call. Visual/image-reading requests stay automatic. The separate Sonnet circuit breaker intentionally refuses even explicit Advanced requests for two minutes after a gateway failure, instead of repeatedly sending traffic to a known-unhealthy seller or silently falling back. Retry once the route recovers, or explicitly send a new Auto/Fast request. Expert is disabled because the separately gated Opus reviewer is a contract review service, not a user-selectable builder. A rejected Advanced request stays in a visit-local recovery card with its own attachments. Once the person explicitly resends with Auto or Fast, its stable owner/project-scoped admission key maps to the existing unique user-message index, so an uncertain HTTP response cannot cause a second job or credit hold. A queued turn and ordinary Retry keep the selected mode via existing message metadata; there is no schema migration, no model identity in the picker, and no new provider activation in this release.
