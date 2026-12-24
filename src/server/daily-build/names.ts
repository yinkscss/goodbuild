import { looksLikeDiagnostic } from "@/lib/preview-errors";
import { SUGGESTED_SLUG_MAX_LENGTH, slugFromName } from "@/lib/published-host";

/**
 * Fresh names for the 28-day build (D202). Everyone builds from the same products, so left alone everyone ships "Class Poll"
 * with a contract called `ClassPoll`. Here each person, each day, gets their own name that keeps the product's kind
 * ("Lantern Poll", "Harmattan Ballot", "Chalk Rush"), a Solidity contract name built from it with a short suffix
 * (`LanternPoll7f3a`) and a URL slug.
 *
 * Pure and deterministic: the same seed and day always give the same name, so a reload shows what it showed before.
 * Every word comes from the curated lists below (campus and everyday Nigerian life, nothing that could read as rude), so
 * nothing a person didn't choose themselves is ever generated. Whether a name is already taken is the caller's to check;
 * `pickName` rerolls past the ones that are.
 */

/** Words about campus, food, cloth, weather and time of day: the flavour that goes in front of a product's kind. */
export const FLAVOURS = [
  "Harmattan", "Owambe", "Lantern", "Jollof", "Danfo", "Suya", "Ankara", "Zobo", "Chapman", "Akara", "Moimoi", "Kolanut",
  "Ofada", "Plantain", "Mango", "Cashew", "Baobab", "Iroko", "Hibiscus", "Cowrie", "Kente", "Adire", "Gele", "Agbada",
  "Calabash", "Savanna", "Sahel", "Lagoon", "Delta", "Creek", "Quad", "Hostel", "Lecture", "Matric", "Fresher", "Orientation",
  "Convocation", "Lodge", "Cafeteria", "Corridor", "Courtyard", "Veranda", "Gateway", "Bell", "Timetable", "Syllabus", "Prefect",
  "Podium", "Chalk", "Notebook", "Pencil", "Biro", "Satchel", "Uniform", "Tuckshop", "Rainy", "Midnight", "Sunrise", "Sunset",
  "Dawn", "Dusk", "Noon", "Weekend", "Friday", "Saturday", "Marigold", "Palm", "Coral", "Amber", "Indigo", "Saffron", "Ginger",
  "Pepper", "Tamarind", "Guava", "Papaya", "Coconut", "Honey", "Drum", "Gong", "Kite", "Compass", "Anchor", "Beacon", "Ember",
  "Breeze", "Thunder", "Rainfall", "Meadow", "Terrace", "Balcony", "Rooftop", "Campus", "Faculty", "Dorm", "Common", "Garden",
  "Market", "Junction", "Roundabout", "Footbridge", "Archway", "Lamplight", "Firefly", "Cricket", "Hornbill", "Egret", "Gazelle",
] as const;

/** Describing words that go in front of a product's kind, or in front of the flavour on a longer name. */
export const ADJECTIVES = [
  "Bright", "Golden", "Swift", "Lucky", "Bold", "Merry", "Sunny", "Breezy", "Cosy", "Lively", "Gentle", "Clever", "Brave",
  "Smooth", "Zesty", "Mellow", "Dapper", "Jolly", "Vibrant", "Peppy", "Spry", "Steady", "Nimble", "Radiant", "Humble", "Proud",
  "Royal", "Grand", "Fresh", "Cool", "Crisp", "Spicy", "Sweet", "Quiet", "Happy", "Mighty", "Trusty", "Wise", "Quick", "Calm",
  "Sparkling", "Shining", "Midnight", "Morning", "Evening", "Dusty", "Rosy", "Silver", "Copper", "Velvet",
] as const;

/** What each product is, in words a name can end with. A product not listed here uses the last word of its own name. */
export const KINDS: Record<string, readonly string[]> = {
  "tip-jar": ["Jar", "Tips", "Kitty", "Thanks", "Gift"],
  "catch-and-dodge": ["Catch", "Dash", "Dodge", "Scoop", "Swoop"],
  "class-poll": ["Poll", "Ballot", "Vote", "Verdict", "Pick"],
  "brick-breaker": ["Smash", "Rush", "Breaker", "Bounce", "Bricks", "Crash"],
  "event-tickets": ["Tickets", "Pass", "Night", "Gig", "Entry"],
  "cave-flyer": ["Glide", "Flyer", "Flight", "Swoop", "Soar"],
  "savings-circle": ["Ajo", "Esusu", "Circle", "Pot", "Stash", "Purse"],
  "four-in-a-row": ["Four", "Connect", "Row", "Line", "Drop"],
  crowdfund: ["Fund", "Drive", "Boost", "Launch", "Pot"],
  "memory-pairs": ["Pairs", "Match", "Memory", "Flip", "Recall"],
  "member-badges": ["Badges", "Crest", "Pin", "Club", "Medal", "Seal"],
  "lane-racer": ["Racer", "Weave", "Dash", "Lanes", "Rush", "Sprint"],
  "bounty-board": ["Board", "Bounty", "Tasks", "Gigs", "Jobs", "Errands"],
  snake: ["Snake", "Slither", "Coil", "Crawl"],
  raffle: ["Draw", "Raffle", "Tombola", "Ticket"],
  "platform-hop": ["Hop", "Leap", "Bound", "Jump", "Climb"],
  marketplace: ["Market", "Shelf", "Stall", "Swap", "Bazaar", "Trade"],
  "stack-tower": ["Stack", "Tower", "Pile", "Climb", "Heap"],
  "escrow-deal": ["Deal", "Handover", "Escrow", "Pact", "Trust"],
  "higher-or-lower": ["Cards", "Guess", "Call", "Deck", "Hunch"],
  "club-treasury": ["Treasury", "Vault", "Dues", "Chest", "Fund"],
  "maze-escape": ["Maze", "Escape", "Dash", "Path", "Gate", "Labyrinth"],
  "membership-pass": ["Pass", "Card", "Key", "Access", "Ticket"],
  "word-scramble": ["Scramble", "Words", "Jumble", "Letters", "Anagram"],
  staking: ["Stake", "Lock", "Vault", "Hold", "Growth"],
  "quick-quiz": ["Quiz", "Trivia", "Challenge", "Showdown"],
  "community-vote": ["Vote", "Assembly", "Council", "Forum", "Ballot"],
  chess: ["Chess", "Gambit", "Checkmate", "Knights", "Rook"],
  // The quest apps (D265).
  "ajo-ring": ["Ring", "Rounds", "Esusu"],
  "safe-trade": ["Trade", "Safe", "Deal"],
  "fan-club": ["Club", "Fans", "Backers"],
  "stage-fund": ["Stages", "Fund", "Milestones"],
  "pay-split": ["Split", "Shares", "Crew"],
  "group-buy": ["Bulk", "Together", "Haul"],
  "rent-it": ["Rentals", "Lend", "Borrow"],
  "crew-pass": ["Crew", "Pass", "Levels"],
  "pocket-beast": ["Beast", "Pet", "Buddy"],
  "front-row": ["Seats", "Row", "Show"],
  "full-set": ["Set", "Album", "Collection"],
  "skill-proof": ["Proof", "Skills", "Award"],
  "print-shop": ["Prints", "Studio", "Gallery"],
  "golden-hour": ["Hour", "Drop", "Sale"],
  "lights-off": ["Lights", "Puzzle", "Switch"],
  "five-to-go": ["Five", "Guesses", "Riddle"],
  "four-up": ["Four", "Duel", "Rivals"],
  "noughts-cup": ["Cup", "Noughts", "Knockout"],
  "three-lanes": ["Arena", "Fighters", "Battle"],
  "quick-fire": ["Trivia", "Fire", "Buzzer"],
  "danfo-dash": ["Dash", "Run", "Ride"],
  "launch-night": ["Countdown", "Liftoff", "Premiere"],
  "beat-bank": ["Beats", "Loops", "Rhythm"],
  "boss-bash": ["Bash", "Boss", "Clash"],
  "fork-tales": ["Tales", "Story", "Chapters"],
  "pop-card": ["Card", "Greeting", "Surprise"],
  "next-up": ["Queue", "Next", "Turn"],
  "wall-of-dots": ["Mural", "Dots", "Canvas"],
  "double-up": ["Double", "Causes", "Match"],
  "gift-mint": ["Gifts", "Present", "Shop"],
  "app-radar": ["Radar", "Watch", "Tracker"],
  "triple-crown": ["Crown", "League", "Champions"],
  "duo-studio": ["Duo", "Partners", "Pair"],
  "top-ten": ["Chart", "Ranking", "Top"],
  "remix-tree": ["Remix", "Tree", "Branches"],
  "show-up": ["Meetup", "Hangout", "Gathering"],
  "split-it": ["Bill", "Receipt", "Split"],
  "skip-ahead": ["Waitlist", "Doorway", "List"],
  "seven-straight": ["Streak", "Habit", "Seven"],
  "kiosk-till": ["Kiosk", "Till", "Store"],
  "treasure-trail": ["Trail", "Hunt", "Treasure"],
  "shout-swap": ["Shout", "Swap", "Promo"],
  "clap-wall": ["Wall", "Claps", "Showcase"],
  "pitch-thirty": ["Pitch", "Stage", "Spotlight"],
  "thread-mill": ["Threads", "Mill", "Drafts"],
  "live-questions": ["Questions", "Answers", "Live"],
  "before-after": ["Progress", "Journey", "Change"],
  "mentor-match": ["Mentors", "Lessons", "Tutors"],
  "demo-day": ["Demos", "Expo", "Finals"],
  "launch-vows": ["Vows", "Promise", "Rocket"],
};

/** The slot every product has for its name. Its default on the day page is the person's own generated name. */
export const NAME_SLOT = "name";
export const NAME_MAX = 40;
const GENERATED_MAX = 34;
const BASE_MAX = 28;

export interface NameInput {
  /** The person (their account id). */
  seed: string;
  /** The product's catalog number. */
  day: number;
  productId: string;
  /** The product's own name, used for the kind of an unknown product. */
  productName?: string;
}

export interface GeneratedName {
  /** What people see: the app name, the project name, the showcase and registry entry. */
  name: string;
  /** A valid Solidity identifier: the name in PascalCase plus a short suffix, e.g. `LanternPoll7f3a`. */
  contractName: string;
  /** A valid published-app subdomain, e.g. `lantern-poll-7f3a`. */
  slug: string;
  /** The four hex characters on the contract name and the slug. Fixed per person and day. */
  suffix: string;
}

// A small seeded generator (xmur3 into mulberry32): no clock, no `Math.random`, same numbers for the same seed anywhere.
function rngFor(seed: string): () => number {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  const next = () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return (h ^= h >>> 16) >>> 0;
  };
  let a = next();
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = <T,>(r: () => number, list: readonly T[]): T => list[Math.floor(r() * list.length)];

/** The kind words for a product: the curated list, or the last word of the product's own name. */
export function kindsFor(productId: string, productName?: string): readonly string[] {
  const known = KINDS[productId];
  if (known) return known;
  const last = (productName ?? "").split(/[^A-Za-z]+/).filter(Boolean).pop();
  return [last ? last[0].toUpperCase() + last.slice(1).toLowerCase() : "Build"];
}

/** Four hex characters that stay the same for a person and day, whatever the name is. */
export function suffixFor(seed: string, day: number): string {
  return Math.floor(rngFor(`${seed}:${day}:suffix`)() * 0x10000).toString(16).padStart(4, "0");
}

/** The words of a name as a PascalCase identifier body: ASCII letters and digits only, never starting with a digit. */
export function pascalCase(name: string): string {
  const words = name.normalize("NFKD").replace(/[̀-ͯ]/g, "").split(/[^A-Za-z0-9]+/).filter(Boolean);
  let body = words.map((w) => w[0].toUpperCase() + w.slice(1)).join("").slice(0, BASE_MAX);
  if (!body) body = "Daily";
  if (/^[0-9]/.test(body)) body = `App${body}`;
  return body;
}

/** `LanternPoll` + `7f3a` = `LanternPoll7f3a`: a valid Solidity identifier. */
export function contractNameFor(name: string, suffix: string): string {
  return `${pascalCase(name)}${suffix}`;
}

/** The URL slug for a name: lowercase words, then the suffix, so two people with the same name still get two addresses. */
export function slugFor(name: string, suffix: string): string {
  const base = slugFromName(name).slice(0, SUGGESTED_SLUG_MAX_LENGTH - suffix.length - 1).replace(/-+$/, "") || "daily";
  return `${base}-${suffix}`;
}

/**
 * Tidies a name a person typed: letters, numbers, spaces and a little punctuation, one space between words, at most 40
 * characters. Null when nothing usable is left (then the generated name stands).
 */
export function cleanName(raw: string): string | null {
  const name = raw
    .normalize("NFC")
    .replace(/[^\p{L}\p{N} '’&.,!?:+-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, NAME_MAX)
    .trim();
  // A pasted build error ("Missing BellJara683Abi export") is not a name: the generated one stands (D211).
  return /[\p{L}\p{N}]/u.test(name) && name.length >= 2 && !looksLikeDiagnostic(name) ? name : null;
}

/** True when every word of a name is one of the curated words, or one of this product's kind words. For tests and as a guard on generated names. */
export function usesOnlyGeneratedWords(name: string, productId: string, productName?: string): boolean {
  const allowed = new Set<string>([...FLAVOURS, ...ADJECTIVES, ...kindsFor(productId, productName)]);
  return name.split(" ").every((w) => allowed.has(w));
}

/** Wraps a chosen name (generated or typed) with its contract name and slug. */
export function nameParts(name: string, seed: string, day: number): GeneratedName {
  const suffix = suffixFor(seed, day);
  return { name, contractName: contractNameFor(name, suffix), slug: slugFor(name, suffix), suffix };
}

/**
 * One candidate name. Attempt 0 is the person's first name; each further attempt is a reroll. The first few are two
 * words ("Chalk Rush", "Midnight Smash"); later ones are three ("Bright Harmattan Ballot"), so there is always room.
 */
export function nameCandidate(input: NameInput, attempt = 0): GeneratedName {
  const r = rngFor(`${input.seed}:${input.day}:${input.productId}:${attempt}`);
  const kinds = kindsFor(input.productId, input.productName);
  let name = "";
  for (let tries = 0; tries < 8; tries++) {
    const kind = pick(r, kinds);
    const flavour = pick(r, FLAVOURS);
    const adjective = pick(r, ADJECTIVES);
    const shape = attempt >= 4 ? 2 : r() < 0.6 ? 0 : 1;
    name = shape === 0 ? `${flavour} ${kind}` : shape === 1 ? `${adjective} ${kind}` : `${adjective} ${flavour} ${kind}`;
    const words = name.split(" ");
    if (name.length <= GENERATED_MAX && new Set(words).size === words.length) break;
  }
  return nameParts(name, input.seed, input.day);
}

/** Every candidate a caller might need to check for clashes in one go. */
export function nameCandidates(input: NameInput, rerolls = 12): GeneratedName[] {
  return Array.from({ length: rerolls }, (_, attempt) => nameCandidate(input, attempt));
}

/**
 * The first candidate that is not taken. `taken` is a set of lowercase names and slugs already in use, or a test. When
 * every reroll clashes, the last candidate gets its suffix on the name too, which cannot clash with anyone else's.
 */
export function pickName(input: NameInput, taken: ReadonlySet<string> | ((candidate: GeneratedName) => boolean) = new Set(), rerolls = 12): GeneratedName {
  const clash = typeof taken === "function" ? taken : (c: GeneratedName) => taken.has(c.name.toLowerCase()) || taken.has(c.slug);
  const all = nameCandidates(input, rerolls);
  const free = all.find((c) => !clash(c));
  if (free) return free;
  const last = all[all.length - 1];
  return nameParts(`${last.name} ${last.suffix}`, input.seed, input.day);
}
