import "server-only";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import type { Address } from "viem";
import type { Db } from "@/server/db/client";
import {
  flowstateVoters,
  hackathonApprovals,
  hackathonEntries,
  hackathonParticipants,
  hackathonRegistrations,
} from "@/server/db/hackathon-schema";
import { users } from "@/server/db/schema";
import { allocateHackathonRewards } from "@/lib/hackathon-rewards";
import { isAdminWallet } from "@/server/settings/mainnet-access";
import { JUDGE_APPROVALS, MAX_APPROVALS_PER_PERSON, type VoteStatus } from "@/lib/hackathon-vote";
import { HACKATHON_CLOSE } from "@/lib/hackathon-events";
import { classifyHost, publishedAppsDomain } from "@/lib/published-host";
import { remixOriginsBySlug } from "@/server/share";
import { HACKATHON_ID } from "./ids";

const link = z.union([
  z.literal(""),
  z
    .url()
    .max(2000)
    .refine((v) => {
      const u = new URL(v);
      return u.protocol === "https:" && !u.username && !u.password;
    }, "Use an https:// link without login details."),
]);
export const entryInput = z.object({
  alias: z.string().trim().min(1).max(80),
  title: z.string().trim().min(1).max(100),
  pitch: z.string().trim().min(1).max(160),
  liveUrl: link,
  sourceUrl: link,
});
export const participantInput = z.object({
  email: z
    .email()
    .max(254)
    .transform((v) => v.trim().toLowerCase()),
  flowstate: z.enum(["pending", "visited", "skipped"]).optional(),
});
type Actor = { id: string; wallet: string };

function isJudge(user: Actor | null) {
  return HACKATHON_ID === "million-2027" &&
    user !== null &&
    user.wallet.toLowerCase() === process.env.HACKATHON_JUDGE_WALLET?.trim().toLowerCase() &&
    isAdminWallet(user.wallet);
}

// A judge seat has one ledger across verification changes. Include prior community
// approvals from the same identity without representing a judge as GoodID verified.
const judgeSeat = `judge:${HACKATHON_ID}`;
async function approvalKeys(db: Db, user: Actor, root: Address | null, judge: boolean) {
  if (!judge) return root ? [root.toLowerCase()] : [];
  const [record] = await db.select({ root: users.goodidRoot }).from(users).where(eq(users.id, user.id));
  const keys = new Set([judgeSeat]);
  if (root) keys.add(root.toLowerCase());
  if (record?.root) keys.add(record.root.toLowerCase());
  return [...keys];
}
export class CommunityError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}
export async function saveParticipant(
  db: Db,
  user: Actor,
  input: z.input<typeof participantInput>,
) {
  const data = participantInput.parse(input);
  // Anyone signed in can vote before signing up (D126). A vote already confirmed on-chain carries over,
  // so the signup, the submit gate (D131) and the CSV all see it.
  const [vote] = await db
    .select({ txHash: flowstateVoters.txHash, votedAt: flowstateVoters.votedAt })
    .from(flowstateVoters)
    .where(eq(flowstateVoters.userId, user.id));
  const voted = vote?.votedAt
    ? { flowstate: "voted" as const, flowstateTxHash: vote.txHash, flowstateVotedAt: vote.votedAt }
    : null;
  const [row] = await db
    .insert(hackathonParticipants)
    .values({ hackathon: HACKATHON_ID, userId: user.id, ...data, ...voted })
    .onConflictDoUpdate({
      target: [hackathonParticipants.hackathon, hackathonParticipants.userId],
      // The first email saved is kept: the signup form shows it locked, and a later request can't swap it.
      set: {
        email: sql`${hackathonParticipants.email}`,
        ...(voted
          ? voted
          : data.flowstate
            ? {
                flowstate: sql`case when ${hackathonParticipants.flowstate} = 'voted' then 'voted' else ${data.flowstate} end`,
              }
            : {}),
      },
    })
    .returning();
  return row;
}
export async function getParticipant(db: Db, userId: string) {
  const [row] = await db
    .select()
    .from(hackathonParticipants)
    .where(
      and(
        eq(hackathonParticipants.hackathon, HACKATHON_ID),
        eq(hackathonParticipants.userId, userId),
      ),
    );
  return row ?? null;
}

export async function saveEntry(
  db: Db,
  user: Actor & { email?: string | null },
  input: z.input<typeof entryInput>,
) {
  if (new Date() >= HACKATHON_CLOSE)
    throw new CommunityError("Submissions are closed.", 410);
  const data = entryInput.parse(input);
  const participant = await getParticipant(db, user.id);
  if (!participant)
    throw new CommunityError(
      "Save your signup email before submitting a project.",
    );
  // Registration needs verify and vote (D131). "voted" is only ever set by the on-chain vote check,
  // which also requires a verified wallet, so it covers both.
  if (participant.flowstate !== "voted" && !(await hasVoted(db, user.id)))
    throw new CommunityError(
      "Verify with GoodDollar and vote first, then submit your project.",
      403,
    );
  const [entry] = await db
    .insert(hackathonEntries)
    .values({ hackathon: HACKATHON_ID, userId: user.id, ...data })
    .onConflictDoUpdate({
      target: [hackathonEntries.hackathon, hackathonEntries.userId],
      set: data,
    })
    .returning();
  return entry;
}
export async function ownEntry(db: Db, userId: string) {
  const [entry] = await db
    .select()
    .from(hackathonEntries)
    .where(
      and(
        eq(hackathonEntries.hackathon, HACKATHON_ID),
        eq(hackathonEntries.userId, userId),
      ),
    );
  return entry ?? null;
}
/** The published app's subdomain in an entry's live link, when it is a GoodBuild app. */
export function entrySlug(liveUrl: string, domain = publishedAppsDomain()): string | null {
  try {
    const host = classifyHost(new URL(liveUrl).host, domain);
    return host.kind === "app" ? host.slug : null;
  } catch {
    return null;
  }
}

/** Entries with their approvals. A remix (D238) carries the original's name, so voters see it's a copy. */
export async function listEntries(db: Db) {
  const rows = await listEntryRows(db);
  const origins = await remixOriginsBySlug(db, [...new Set(rows.map((r) => entrySlug(r.liveUrl)).filter((s): s is string => Boolean(s)))]);
  return rows.map((r) => {
    const slug = entrySlug(r.liveUrl);
    return { ...r, remixOf: (slug && origins.get(slug)) || null };
  });
}

async function listEntryRows(db: Db) {
  return db
    .select({
      id: hackathonEntries.id,
      alias: hackathonEntries.alias,
      title: hackathonEntries.title,
      pitch: hackathonEntries.pitch,
      liveUrl: hackathonEntries.liveUrl,
      sourceUrl: hackathonEntries.sourceUrl,
      approvals: sql<number>`count(${hackathonApprovals.id})::int`,
    })
    .from(hackathonEntries)
    .leftJoin(
      hackathonApprovals,
      eq(hackathonApprovals.entryId, hackathonEntries.id),
    )
    .where(eq(hackathonEntries.hackathon, HACKATHON_ID))
    .groupBy(hackathonEntries.id)
    .orderBy(
      desc(sql`count(${hackathonApprovals.id})`),
      asc(hackathonEntries.createdAt),
      asc(hackathonEntries.id),
    );
}
/**
 * Add one approval unit to a published project. Each verified person (one GoodDollar identity) has
 * a shared allowance across wallets, can assign several to one project, needs a confirmed FlowState vote
 * first, and can't approve their own project. The count and insert run under a per-identity lock.
 */
export async function approveEntry(
  db: Db,
  user: Actor,
  entryId: string,
  readRoot: (wallet: Address) => Promise<Address | null>,
  now = new Date(),
  /** D250: the approver's `claim("approve")`, already checked on Celo by the caller (approval-tap.ts). */
  txHash: string | null = null,
) {
  if (now >= HACKATHON_CLOSE)
    throw new CommunityError("Approvals are closed.", 410);
  const judge = isJudge(user);
  const root = await readRoot(user.wallet as Address);
  if (!judge && !root)
    throw new CommunityError(
      "Please verify your wallet with GoodDollar before approving.",
      403,
    );
  if (!judge && !(await hasVoted(db, user.id)))
    throw new CommunityError(
      "Support GoodBuild on FlowState first, then you can approve projects.",
      403,
    );
  const [entry] = await db
    .select({ entry: hackathonEntries, ownerWallet: users.wallet })
    .from(hackathonEntries)
    .innerJoin(users, eq(users.id, hackathonEntries.userId))
    .where(
      and(
        eq(hackathonEntries.id, entryId),
        eq(hackathonEntries.hackathon, HACKATHON_ID),
      ),
    );
  if (!entry) throw new CommunityError("Project not found.", 404);
  const keys = await approvalKeys(db, user, root, judge);
  if (
    entry.entry.userId === user.id ||
    (keys.some((key) => key !== judgeSeat) &&
      keys.includes((await readRoot(entry.ownerWallet as Address))?.toLowerCase() ?? ""))
  )
    throw new CommunityError("You cannot approve your own project.", 403);
  if (!entry.entry.liveUrl)
    throw new CommunityError(
      "This builder needs to publish a live app before receiving approvals.",
    );
  const person = keys[0];
  return db.transaction(async (raw) => {
    const tx = raw as unknown as Db;
    for (const key of [...keys].sort()) {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`hackathon:approve:${key}`}))`);
    }
    const mine = await approvedEntryIds(tx, keys);
    const max = judge ? JUDGE_APPROVALS : MAX_APPROVALS_PER_PERSON;
    if (mine.length >= max)
      throw new CommunityError(
        `You've used all ${max} of your approvals.`,
        403,
      );
    if (txHash) {
      const [used] = await tx.select({ id: hackathonApprovals.id }).from(hackathonApprovals).where(eq(hackathonApprovals.txHash, txHash.toLowerCase())).limit(1);
      if (used) throw new CommunityError("That wallet tap was already used for an approval. Tap Approve again.", 409);
    }
    await tx
      .insert(hackathonApprovals)
      .values({ entryId, goodidRoot: person, txHash: txHash?.toLowerCase() ?? null });
    mine.push(entryId);
    return {
      approved: true,
      used: mine.length,
      max,
      entryApprovals: mine.filter((id) => id === entryId).length,
    };
  });
}

/**
 * A confirmed FlowState vote, from either record: `flowstate_voters` (D126) or a hackathon signup that
 * was marked "voted" before that table existed and was never copied over.
 */
export async function hasVoted(db: Db, userId: string) {
  const [row] = await db
    .select({ votedAt: flowstateVoters.votedAt })
    .from(flowstateVoters)
    .where(eq(flowstateVoters.userId, userId));
  if (row?.votedAt) return true;
  const [signup] = await db
    .select({ flowstate: hackathonParticipants.flowstate })
    .from(hackathonParticipants)
    .where(
      and(
        eq(hackathonParticipants.userId, userId),
        eq(hackathonParticipants.flowstate, "voted"),
      ),
    )
    .limit(1);
  return signup?.flowstate === "voted";
}

/** Each approval unit assigned by one verified person in one hackathon, whichever wallet they used. */
async function approvedEntryIds(db: Db, keys: string[]) {
  const rows = await db
    .select({ entryId: hackathonApprovals.entryId })
    .from(hackathonApprovals)
    .innerJoin(hackathonEntries, eq(hackathonEntries.id, hackathonApprovals.entryId))
    .where(
      and(
        inArray(hackathonApprovals.goodidRoot, keys),
        eq(hackathonEntries.hackathon, HACKATHON_ID),
      ),
    );
  return rows.map((r) => r.entryId);
}

/** What the vote buttons need: which steps this person has done, and which approvals they've used. */
export async function voteStatus(
  db: Db,
  user: Actor | null,
  readRoot: (wallet: Address) => Promise<Address | null>
): Promise<VoteStatus> {
  const judge = isJudge(user);
  const empty = {
    ...(judge && { judge: true }),
    max: judge ? JUDGE_APPROVALS : MAX_APPROVALS_PER_PERSON,
    used: 0,
    entryIds: [] as string[],
    signedIn: Boolean(user),
    verified: false,
    voted: false,
  };
  if (!user) return empty;
  // One retry: a single dropped Celo read mustn't show a verified person as unverified.
  let root: Address | null = null;
  let checkFailed = false;
  try {
    root = await readRoot(user.wallet as Address);
  } catch {
    try {
      root = await readRoot(user.wallet as Address);
    } catch (error) {
      console.error("vote status: goodid read failed", error);
      checkFailed = true;
    }
  }
  const voted = await hasVoted(db, user.id);
  if (!root && !judge) return { ...empty, voted, ...(checkFailed ? { checkFailed } : {}) };
  const entryIds = await approvedEntryIds(db, await approvalKeys(db, user, root, judge));
  const [own] = await db
    .select({ id: hackathonEntries.id })
    .from(hackathonEntries)
    .where(and(eq(hackathonEntries.userId, user.id), eq(hackathonEntries.hackathon, HACKATHON_ID)))
    .limit(1);
  // Someone who approved in more than one of the merged hackathons (D170) can hold more than the cap;
  // they keep those approvals, add no new ones, and never see more than the cap used.
  return { ...empty, verified: Boolean(root), voted, entryIds, used: Math.min(entryIds.length, empty.max), ownEntryId: own?.id ?? null };
}

function csvCell(value: unknown) {
  const s = String(value ?? "");
  return `"${(/^[\s]*[=+@\-\t\r]/.test(s) ? "'" + s : s).replaceAll('"', '""')}"`;
}
export async function participantCsv(db: Db) {
  const id = HACKATHON_ID;
  const rewards = new Map(
    allocateHackathonRewards(await listEntries(db)).map((entry) => [
      entry.id,
      entry,
    ]),
  );
  const rows = await db
    .select({
      participant: hackathonParticipants,
      wallet: users.wallet,
      verifiedAt: users.verifiedAt,
      walletKind: users.walletKind,
      loginEmail: users.email,
      approvals: sql<number>`(select count(*)::int from ${hackathonApprovals} where ${hackathonApprovals.entryId} = ${hackathonEntries.id})`,
      entry: hackathonEntries,
      registration: hackathonRegistrations,
    })
    .from(hackathonParticipants)
    .innerJoin(users, eq(users.id, hackathonParticipants.userId))
    .leftJoin(
      hackathonEntries,
      and(
        eq(hackathonEntries.userId, users.id),
        eq(hackathonEntries.hackathon, id),
      ),
    )
    .leftJoin(
      hackathonRegistrations,
      and(
        eq(hackathonRegistrations.userId, users.id),
        // Credits are claimed once, under the main hackathon (D160).
        eq(hackathonRegistrations.hackathon, HACKATHON_ID),
      ),
    )
    .where(eq(hackathonParticipants.hackathon, id))
    .orderBy(asc(hackathonParticipants.createdAt));
  return [
    [
      "email",
      "wallet",
      "wallet_kind",
      "email_source",
      "signed_up_at",
      "verified_at",
      "flowstate_action",
      "flowstate_vote_tx",
      "flowstate_confirmed_at",
      "alias",
      "project",
      "pitch",
      "live_url",
      "source_url",
      "approvals",
      "estimated_base_gd",
      "estimated_topup_gd",
      "estimated_total_gd",
      "start_microcredits",
      "deploy_microcredits",
    ],
    ...rows.map((r) => [
      r.participant.email,
      r.wallet,
      r.walletKind,
      r.loginEmail === r.participant.email ? "email_login" : "contact_only",
      r.participant.createdAt.toISOString(),
      r.verifiedAt?.toISOString(),
      r.participant.flowstate,
      r.participant.flowstateTxHash,
      r.participant.flowstateVotedAt?.toISOString(),
      r.entry?.alias,
      r.entry?.title,
      r.entry?.pitch,
      r.entry?.liveUrl,
      r.entry?.sourceUrl,
      r.approvals,
      r.entry ? (rewards.get(r.entry.id)?.baseGd ?? 0) : 0,
      r.entry ? (rewards.get(r.entry.id)?.topupGd ?? 0) : 0,
      r.entry ? (rewards.get(r.entry.id)?.totalGd ?? 0) : 0,
      r.registration?.startMicro ?? 0,
      r.registration?.deployMicro ?? 0,
    ]),
  ]
    .map((row) => row.map(csvCell).join(","))
    .join("\r\n");
}
