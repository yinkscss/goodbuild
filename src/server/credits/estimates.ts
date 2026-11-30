import "server-only";

import { sql } from "drizzle-orm";

import type { Db } from "@/server/db/client";

/**
 * D185: what builds really cost, read from the last 30 days of charges instead of D13's formula (4 strong-model calls,
 * nothing cached), which priced a typical build several times too high once DeepSeek wrote builds and caching came in.
 * For each kind of turn: the typical charge (median) and a big one (90th percentile), over finished turns only.
 * Kinds: a plan, a first build, the payments part, and any other build. Counts only; nothing about a project leaves.
 */
export type EstimateKind = "plan" | "first" | "payments" | "edit";
export type KindEstimate = { typicalMicro: number; highMicro: number; samples: number };
export type RealEstimates = Partial<Record<EstimateKind, KindEstimate>>;

/** Fewer finished turns than this, and the kind falls back to the formula. */
export const MIN_SAMPLES = 15;
const WINDOW_DAYS = 30;
const CACHE_MS = 10 * 60_000;

function rowsOf<T>(result: unknown): T[] {
  return (Array.isArray(result) ? result : ((result as { rows?: T[] }).rows ?? [])) as T[];
}

/** One read for every kind; read-only. */
export async function readEstimates(db: Db, now = new Date()): Promise<RealEstimates> {
  const since = new Date(now.getTime() - WINDOW_DAYS * 24 * 60 * 60_000).toISOString();
  const result = await db.execute(sql`
    with j as (
      select
        case
          when j.mode = 'plan' then 'plan'
          when j.base_version = 0 then 'first'
          when d.plan->'milestones'->(j.delivery_index)->>'id' = 'payments' then 'payments'
          else 'edit'
        end as kind,
        sum(u.charged_micro) as charged
      from turn_jobs j
      join usage_events u on u.message_id = j.assistant_message_id
      left join build_deliveries d on d.project_id = j.project_id
      where j.status = 'done' and j.created_at >= ${since}::timestamptz
      group by j.id, 1
    )
    select kind,
      count(*)::int as samples,
      percentile_cont(0.5) within group (order by charged)::float8 as typical,
      percentile_cont(0.9) within group (order by charged)::float8 as high
    from j group by kind`);
  const out: RealEstimates = {};
  for (const r of rowsOf<{ kind: EstimateKind; samples: number; typical: number; high: number }>(result)) {
    if (Number(r.samples) < MIN_SAMPLES) continue;
    out[r.kind] = { typicalMicro: Math.ceil(Number(r.typical)), highMicro: Math.ceil(Number(r.high)), samples: Number(r.samples) };
  }
  return out;
}

let cached: { at: number; value: RealEstimates } | null = null;

/** readEstimates, kept for ten minutes per process. An error reads as "no data": the caller falls back to the formula. */
export async function realEstimates(db: Db, now = Date.now()): Promise<RealEstimates> {
  if (cached && now - cached.at < CACHE_MS) return cached.value;
  try {
    const value = await readEstimates(db, new Date(now));
    cached = { at: now, value };
    return value;
  } catch (e) {
    console.warn(`[estimates] couldn't read real build costs: ${(e as Error).message}`);
    return {};
  }
}

/** For tests. */
export function clearEstimateCache() {
  cached = null;
}

export type WorkspaceEstimate = {
  /** The typical charge of the next build sent from the composer. */
  buildMicro: number;
  planMicro: number;
  /** A big build of the same kind (90th percentile): what a top-up should cover. */
  buildHighMicro: number;
  /** The typical charge of the plan's next part, for its "Next:" line. */
  nextPartMicro: number;
};

/**
 * The workspace's estimates from real costs, falling back to D13's formula (`formula`) for a kind with too little
 * data. A first build is priced as a first build; later messages as other builds; the next part as payments when
 * it is the payments part.
 */
export function pickEstimates(real: RealEstimates, at: { firstBuild: boolean; nextIsPayments: boolean }, formula: { buildMicro: number; planMicro: number }): WorkspaceEstimate {
  const build = at.firstBuild ? real.first : real.edit;
  const next = at.nextIsPayments ? real.payments : real.edit;
  return {
    buildMicro: build?.typicalMicro ?? formula.buildMicro,
    planMicro: real.plan?.typicalMicro ?? formula.planMicro,
    buildHighMicro: build?.highMicro ?? formula.buildMicro,
    nextPartMicro: next?.typicalMicro ?? formula.buildMicro,
  };
}
