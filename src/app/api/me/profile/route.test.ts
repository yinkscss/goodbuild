// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";

import { createTestDb, type Db } from "@/server/db/client";
import { users } from "@/server/db/schema";

let db: Db;
let session: { user: { id: string; wallet: string } } | null;

vi.mock("server-only", () => ({}));
vi.mock("@/server/db/client", async (original) => ({ ...(await original<typeof import("@/server/db/client")>()), getDb: async () => db }));
vi.mock("@/server/auth/http", async (original) => {
  const real = await original<typeof import("@/server/auth/http")>();
  const { AuthError } = await import("@/server/auth/errors");
  return {
    ...real,
    requireSession: async () => {
      if (!session) throw new AuthError("unauthenticated");
      return session;
    },
  };
});

import { publicUser } from "@/server/auth/service";
import { resetProfileLimits } from "@/server/account/profile";
import { GET, PATCH } from "./route";

const patch = (body: unknown) => PATCH(new Request("http://x/api/me/profile", { method: "PATCH", body: typeof body === "string" ? body : JSON.stringify(body) }));
const row = async (id: string) => (await db.select().from(users).where(eq(users.id, id)))[0];

beforeEach(async () => {
  db = await createTestDb();
  resetProfileLimits();
  const [u] = await db.insert(users).values({ wallet: "0x00000000000000000000000000000000000000aa", email: "ada@example.com" }).returning();
  session = { user: { id: u.id, wallet: u.wallet } };
}, 120_000);

describe("the name and picture columns (migration)", () => {
  it("are nullable text on users, and an existing person starts with neither", async () => {
    const cols = await db.execute(`select column_name, is_nullable, data_type from information_schema.columns where table_name = 'users' and column_name in ('display_name','avatar') order by 1`);
    const rows = (cols as unknown as { rows: Array<{ column_name: string; is_nullable: string; data_type: string }> }).rows;
    expect(rows).toEqual([
      { column_name: "avatar", is_nullable: "YES", data_type: "text" },
      { column_name: "display_name", is_nullable: "YES", data_type: "text" },
    ]);
    const me = await row(session!.user.id);
    expect(me.displayName).toBeNull();
    expect(me.avatar).toBeNull();
  });
});

describe("GET and PATCH /api/me/profile", () => {
  it("needs a session", async () => {
    session = null;
    expect((await GET()).status).toBe(401);
    expect((await patch({ displayName: "Tobi" })).status).toBe(401);
  });

  it("starts empty, saves a trimmed name and a picture, and returns both", async () => {
    expect(await (await GET()).json()).toEqual({ displayName: null, avatar: null });
    const res = await patch({ displayName: "  Tobi   Ade ", avatar: "avatar-5" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ displayName: "Tobi Ade", avatar: "avatar-5" });
    expect(await (await GET()).json()).toEqual({ displayName: "Tobi Ade", avatar: "avatar-5" });
  });

  it("changes only what it is sent, and null clears", async () => {
    await patch({ displayName: "Tobi", avatar: "avatar-2" });
    expect(await (await patch({ displayName: "Ada" })).json()).toEqual({ displayName: "Ada", avatar: "avatar-2" });
    expect(await (await patch({ avatar: null })).json()).toEqual({ displayName: "Ada", avatar: null });
    expect(await (await patch({ displayName: null })).json()).toEqual({ displayName: null, avatar: null });
  });

  it.each([
    ["empty", ""],
    ["only spaces", "    "],
    ["33 characters", "a".repeat(33)],
    ["an email", "ada@example.com"],
    ["an @ handle", "@tobi"],
    ["a link", "https://evil.example"],
    ["a bare domain", "tobi.xyz"],
    ["www", "www.tobi"],
    ["a wallet address", "0x00000000000000000000000000000000000000aa"],
    ["angle brackets", "<b>Tobi</b>"],
    ["a slash", "Tobi/Ade"],
    ["an emoji", "Tobi \u{1F600}"],
    ["leading punctuation", "-Tobi"],
  ])("rejects %s in plain words and saves nothing", async (_label, name) => {
    const res = await patch({ displayName: name });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string; message: string };
    expect(body.error).toBe("invalid");
    expect(body.message).toMatch(/^[A-Z].*\.$/);
    expect(body.message).not.toMatch(/zod|regex|expected|issue/i);
    expect((await row(session!.user.id)).displayName).toBeNull();
  });

  it("accepts ordinary names, other alphabets, and 32 characters", async () => {
    for (const name of ["Tobi", "Ada Obi", "Mary-Jane O'Neil", "Chidi_7", "Zoë", "Ayọ̀", "李雷", "a".repeat(32)]) {
      const res = await patch({ displayName: name });
      expect(res.status, name).toBe(200);
    }
  });

  it("rejects a picture that is not one of the eight, however it is written", async () => {
    for (const avatar of ["avatar-9", "avatar-0", "/avatars/avatar-1.jpg", "https://evil.example/a.jpg", "../x", 3]) {
      const res = await patch({ avatar });
      expect(res.status, String(avatar)).toBe(400);
    }
    expect((await row(session!.user.id)).avatar).toBeNull();
  });

  it("rejects an empty or malformed body and fields it does not know", async () => {
    for (const body of [{}, "not json", "[]", { email: "x@y.com" }, { displayName: "Tobi", wallet: "0x1" }]) expect((await patch(body)).status).toBe(400);
  });

  it("slows down after ten changes in a minute, with a plain message", async () => {
    for (let i = 0; i < 10; i++) expect((await patch({ displayName: `Name ${i}` })).status).toBe(200);
    const res = await patch({ displayName: "One more" });
    expect(res.status).toBe(429);
    expect(((await res.json()) as { message: string }).message).toMatch(/try again/i);
  });

  it("goes out in the session user, and never turns the email or wallet into a name", async () => {
    const [u] = await db.select().from(users).where(eq(users.id, session!.user.id));
    expect(publicUser(u)).toMatchObject({ displayName: null, avatar: null });
    await patch({ displayName: "Tobi", avatar: "avatar-7" });
    const [after] = await db.select().from(users).where(eq(users.id, session!.user.id));
    expect(publicUser(after)).toMatchObject({ displayName: "Tobi", avatar: "avatar-7" });
  });
});
