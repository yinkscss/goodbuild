import "server-only";

import { PAGE_TEMPLATES } from "@/config/page-template-data";
import type { TemplateCategory } from "@/config/page-templates";
import { DAILY_BUILDS } from "@/server/agent/daily-builds";
import { GAME_TEMPLATES } from "@/server/agent/game-templates";

export const DIRECTORY_PAGE_SIZE = 18;
export const APP_CATEGORIES = [
  { id: "games", label: "Games" },
  { id: "money", label: "Money & payments" },
  { id: "community", label: "Community & events" },
  { id: "shops", label: "Shops & services" },
  { id: "tools", label: "Learning & tools" },
  { id: "creative", label: "Creative & collectibles" },
  { id: "websites", label: "Websites" },
  { id: "other", label: "Other apps" },
] as const;
export type AppCategory = (typeof APP_CATEGORIES)[number]["id"];
export type DirectoryCategory = AppCategory | "all";
export type DirectorySort = "newest" | "name";
export type DirectoryInput = { q?: string; category?: DirectoryCategory; sort?: DirectorySort; page?: number };
export type DirectoryParams = Required<DirectoryInput>;
export type PublishedAppInput = { name: string; slug: string; templateId: string | null };
export type DirectoryApp = { name: string; slug: string; category: AppCategory };

export const categoryLabel = (category: AppCategory) => APP_CATEGORIES.find(c => c.id === category)?.label ?? "Other apps";

// Explicit catalogue purposes, not guesses from users' names. Studio products all label
// themselves "app" internally, so their actual functions (rather than quest types) matter.
const DAILY_PURPOSES: Record<Exclude<AppCategory, "other" | "websites">, string[]> = {
  games: ["lights-off", "five-to-go", "four-up", "noughts-cup", "three-lanes", "quick-fire", "danfo-dash", "boss-bash", "triple-crown", "treasure-trail"],
  money: ["tip-jar", "savings-circle", "crowdfund", "escrow-deal", "club-treasury", "staking", "ajo-ring", "stage-fund", "pay-split", "pop-card", "double-up", "duo-studio", "split-it"],
  community: ["class-poll", "community-vote", "event-tickets", "raffle", "membership-pass", "fan-club", "crew-pass", "front-row", "show-up", "launch-night", "top-ten", "live-questions", "demo-day", "shout-swap"],
  shops: ["marketplace", "safe-trade", "group-buy", "rent-it", "kiosk-till", "print-shop"],
  tools: ["bounty-board", "next-up", "skip-ahead", "skill-proof", "app-radar", "seven-straight", "pitch-thirty", "thread-mill", "before-after", "mentor-match", "launch-vows"],
  creative: ["member-badges", "pocket-beast", "full-set", "golden-hour", "beat-bank", "fork-tales", "wall-of-dots", "gift-mint", "remix-tree", "clap-wall"],
};
const dailyCategories = new Map<string, AppCategory>();
for (const build of DAILY_BUILDS) if (build.kind === "game") dailyCategories.set(build.id, "games");
for (const [category, ids] of Object.entries(DAILY_PURPOSES)) for (const id of ids) dailyCategories.set(id, category as AppCategory);

const PAGE_PURPOSES: Record<TemplateCategory, AppCategory> = { Classic: "websites", SaaS: "tools", Portfolio: "creative", Web3: "money", Store: "shops", Events: "community", Community: "community" };
const pages = new Map(PAGE_TEMPLATES.map(t => [t.id, PAGE_PURPOSES[t.category]]));
const exact = new Map<string, AppCategory>([
  ["class-vote", "community"], ["event-badges", "creative"], ["mini-game", "games"],
  ["mintdrop", "creative"], ["badges", "creative"], ["commons", "community"], ["votepoll", "community"],
  ["pocketpay", "money"], ["invoicely", "money"], ["bookit", "shops"],
  ...(["savings-circle", "tip-jar", "crowdfund"] as const).map(id => [id, "money"] as const),
  ["event-tickets", "community"],
]);
for (const t of GAME_TEMPLATES) exact.set(t.id, "games");

export function categoryForTemplate(id: string | null | undefined): AppCategory {
  if (!id) return "other";
  return id.startsWith("daily:") ? dailyCategories.get(id.slice(6)) ?? "other" : exact.get(id) ?? pages.get(id) ?? "other";
}

export function directoryApp({ name, slug, templateId }: PublishedAppInput): DirectoryApp {
  // Never serialize template details, private project IDs or builder information into the page.
  return { name, slug, category: categoryForTemplate(templateId) };
}

type RawParams = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => Array.isArray(v) ? v[0] : v;
export function parseDirectoryParams(raw: RawParams): DirectoryParams {
  const category = first(raw.category);
  const page = Number(first(raw.page));
  return {
    q: (first(raw.q) ?? "").trim().slice(0, 100),
    category: APP_CATEGORIES.some(c => c.id === category) ? category as AppCategory : "all",
    sort: first(raw.sort) === "name" ? "name" : "newest",
    page: Number.isSafeInteger(page) && page > 0 ? page : 1,
  };
}

function normalizedQuery(q: string): { tokens: string[]; exactSlug: string | null } {
  const cleaned = q.toLowerCase().replace(/^https?:\/\//, "");
  const link = cleaned.match(/^([a-z0-9-]+)\.goodbuildit\.xyz(?:[/?#].*)?$/);
  return link ? { tokens: [], exactSlug: link[1] } : { tokens: cleaned.trim().split(/\s+/).filter(Boolean), exactSlug: null };
}

export function browseApps(rows: readonly PublishedAppInput[], input: DirectoryInput) {
  const params = parseDirectoryParams({ q: input.q, category: input.category, sort: input.sort, page: input.page?.toString() });
  const { tokens, exactSlug } = normalizedQuery(params.q);
  const all = rows.map(directoryApp);
  const matching = all.filter(a => exactSlug ? a.slug === exactSlug : tokens.every(t => `${a.name} ${a.slug}`.toLowerCase().includes(t)));
  const counts = Object.fromEntries(APP_CATEGORIES.map(c => [c.id, 0])) as Record<AppCategory, number>;
  for (const app of matching) counts[app.category]++;
  const filtered = matching.filter(a => params.category === "all" || a.category === params.category);
  // Database gave us newest order and deterministic id tie-breaker, keep that by default.
  if (params.sort === "name") filtered.sort((a,b) => a.name.localeCompare(b.name, "en", { sensitivity: "base", numeric: true }) || a.slug.localeCompare(b.slug));
  const total = filtered.length;
  const pages = Math.max(1, Math.ceil(total / DIRECTORY_PAGE_SIZE));
  const page = Math.min(params.page, pages);
  const offset = (page - 1) * DIRECTORY_PAGE_SIZE;
  return { apps: filtered.slice(offset, offset + DIRECTORY_PAGE_SIZE), total, pages, page, counts, searchTotal: matching.length, catalogTotal: rows.length, params: { ...params, page } };
}

export type DirectoryRoute = "/apps" | "/stats";
export function directoryHref(input: DirectoryInput = {}, route: DirectoryRoute = "/apps"): string {
  const params = new URLSearchParams();
  if (input.q) params.set("q", input.q);
  if (input.category && input.category !== "all") params.set("category", input.category);
  if (input.sort === "name") params.set("sort", "name");
  if (input.page && input.page > 1) params.set("page", String(input.page));
  return route + (params.size ? `?${params}` : "") + (route === "/stats" ? "#live-apps" : "");
}
