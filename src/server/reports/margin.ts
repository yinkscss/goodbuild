import "server-only";

import { sql } from "drizzle-orm";

import type { Db } from "@/server/db/client";
import { weeksStart } from "./funnel";

/**
 * The weekly margin (D185): what people paid for AI against what the AI cost GoodBuild, so prices and the 25% markup
 * can be set from real numbers. Totals only, in micro-USD; nothing about a person or a project.
 * - charged: credit taken for paid AI use, less credit given back: scope refunds, failed parts and our own failures (D188, D189).
 * - cost: what the AI providers charged, split by who paid: the person (paid), GoodBuild's sponsored first builds and
 *   repairs (platform), free AI and free credits (free), and owner or test accounts (exempt).
 * - margin: charged less every cost. Weeks are Monday (UTC) weeks of the usage.
 * Not in it: servers, the browser checker, chain fees and the G$ bought with credits; they need their own numbers.
 */
export type MarginWeek = {
  week: string;
  chargedMicro: number;
  refundedMicro: number;
  costPaidMicro: number;
  costPlatformMicro: number;
  costFreeMicro: number;
  costExemptMicro: number;
  marginMicro: number;
  builds: number;
};
export type MarginReport = { from: string; weeks: MarginWeek[] };

function rowsOf<T>(result: unknown): T[] {
  return (Array.isArray(result) ? result : ((result as { rows?: T[] }).rows ?? [])) as T[];
}

/** Read-only: runs inside a READ ONLY transaction. */
export async function marginReport(db: Db, opts: { weeks?: number; now?: Date } = {}): Promise<MarginReport> {
  const from = weeksStart(opts.now ?? new Date(), Math.max(1, opts.weeks ?? 8));
  const fromIso = from.toISOString();
  return db.transaction(async (tx) => {
    await tx.execute(sql`SET TRANSACTION READ ONLY`);
    const usage = rowsOf<{ week: string; charged: string; paid: string; platform: string; free: string; exempt: string; builds: string }>(
      await tx.execute(sql`
        SELECT to_char(date_trunc('week', created_at at time zone 'UTC'), 'YYYY-MM-DD') AS week,
          coalesce(sum(charged_micro) FILTER (WHERE funding = 'paid'), 0) AS charged,
          coalesce(sum(provider_cost_micro) FILTER (WHERE funding = 'paid'), 0) AS paid,
          coalesce(sum(provider_cost_micro) FILTER (WHERE funding = 'platform'), 0) AS platform,
          coalesce(sum(provider_cost_micro) FILTER (WHERE funding = 'free'), 0) AS free,
          coalesce(sum(provider_cost_micro) FILTER (WHERE funding = 'exempt'), 0) AS exempt,
          count(DISTINCT message_id) AS builds
        FROM usage_events
        WHERE created_at >= ${fromIso}::timestamptz
        GROUP BY 1 ORDER BY 1`),
    );
    const refunds = rowsOf<{ week: string; refunded: string }>(
      await tx.execute(sql`
        SELECT to_char(date_trunc('week', created_at at time zone 'UTC'), 'YYYY-MM-DD') AS week,
          coalesce(sum(amount_micro), 0) AS refunded
        FROM ledger_entries
        WHERE created_at >= ${fromIso}::timestamptz AND kind = 'adjust' AND ref_type IN ('scope_refund', 'failed_part_refund', 'service_refund')
        GROUP BY 1`),
    );
    const refundBy = new Map(refunds.map((r) => [r.week, Number(r.refunded)]));
    const weeks = usage.map((r) => {
      const refundedMicro = refundBy.get(r.week) ?? 0;
      const chargedMicro = Number(r.charged) - refundedMicro;
      const cost = { costPaidMicro: Number(r.paid), costPlatformMicro: Number(r.platform), costFreeMicro: Number(r.free), costExemptMicro: Number(r.exempt) };
      const total = cost.costPaidMicro + cost.costPlatformMicro + cost.costFreeMicro + cost.costExemptMicro;
      return { week: r.week, chargedMicro, refundedMicro, ...cost, marginMicro: chargedMicro - total, builds: Number(r.builds) };
    });
    return { from: fromIso.slice(0, 10), weeks };
  });
}

const usd = (micro: number) => `${micro < 0 ? "-" : ""}$${(Math.abs(micro) / 1e6).toFixed(2)}`;

export function formatMargin(report: MarginReport): string {
  const head = "week        charged  refunded  cost:paid  sponsored     free   exempt    margin  turns";
  const lines = report.weeks.map((w) =>
    [w.week, usd(w.chargedMicro).padStart(8), usd(w.refundedMicro).padStart(9), usd(w.costPaidMicro).padStart(10), usd(w.costPlatformMicro).padStart(10), usd(w.costFreeMicro).padStart(8), usd(w.costExemptMicro).padStart(8), usd(w.marginMicro).padStart(9), String(w.builds).padStart(6)].join(" "),
  );
  const sum = (k: keyof MarginWeek) => report.weeks.reduce((n, w) => n + Number(w[k]), 0);
  const total = ["total     ", usd(sum("chargedMicro")).padStart(8), usd(sum("refundedMicro")).padStart(9), usd(sum("costPaidMicro")).padStart(10), usd(sum("costPlatformMicro")).padStart(10), usd(sum("costFreeMicro")).padStart(8), usd(sum("costExemptMicro")).padStart(8), usd(sum("marginMicro")).padStart(9), String(sum("builds")).padStart(6)].join(" ");
  return [`AI margin since ${report.from} (AI cost only; servers, checker and chain fees not included)`, head, ...lines, total].join("\n");
}
