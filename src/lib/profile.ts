import { z } from "zod";

import { AVATAR_COUNT, avatarFor } from "./avatar";

/** The 8 illustrated pictures a person can choose from (D204). Stored as the id, never a path or URL. */
export const AVATAR_IDS: readonly string[] = Array.from({ length: AVATAR_COUNT }, (_, i) => `avatar-${i + 1}`);

export function isAvatarId(value: unknown): value is string {
  return typeof value === "string" && AVATAR_IDS.includes(value);
}

export const avatarSrc = (id: string) => `/avatars/${id}.jpg`;

type WithPicture = { avatar?: string | null; wallet?: string | null } | null | undefined;

/** The picture to show: the one they chose, else the stable default for their wallet. */
export function avatarOf(user: WithPicture): string {
  return user?.avatar && isAvatarId(user.avatar) ? avatarSrc(user.avatar) : avatarFor(user?.wallet);
}

/** The id behind `avatarOf`, for the picker's current selection. */
export function avatarIdOf(user: WithPicture): string {
  return user?.avatar && isAvatarId(user.avatar) ? user.avatar : avatarFor(user?.wallet).replace(/^\/avatars\//, "").replace(/\.jpg$/, "");
}

export const NAME_MAX = 32;

/** Letters and numbers (any language), spaces and . , ' ’ - _ only. Must start with a letter or number. */
const ALLOWED = /^[\p{L}\p{N}][\p{L}\p{M}\p{N} .,'’_-]*$/u;
/** Anything that reads as a link, an email or a wallet address is not a name. */
const LOOKS_LIKE_LINK = /(https?|ftp):|www\.|\w\.\w|0x[0-9a-f]{6,}/i;

/** Plain words for each way a name can be wrong, shown as they are. */
export const NAME_ERRORS = {
  empty: "Type a name.",
  long: `Keep it to ${NAME_MAX} characters or fewer.`,
  chars: "Use letters, numbers and spaces only.",
  link: "A name can't be a link, an email or a wallet address.",
} as const;

export function tidyName(raw: string): string {
  return raw.normalize("NFC").trim().replace(/\s+/g, " ");
}

/** The reason a name is not acceptable, or null when it is fine. Spaces are tidied first. */
export function nameProblem(raw: string): string | null {
  const name = tidyName(raw);
  if (!name) return NAME_ERRORS.empty;
  if (name.length > NAME_MAX) return NAME_ERRORS.long;
  if (name.includes("@") || LOOKS_LIKE_LINK.test(name)) return NAME_ERRORS.link;
  if (!ALLOWED.test(name)) return NAME_ERRORS.chars;
  return null;
}

export const displayNameSchema = z
  .string()
  .transform(tidyName)
  .superRefine((name, ctx) => {
    const problem = nameProblem(name);
    if (problem) ctx.addIssue({ code: "custom", message: problem });
  });

/** PATCH /api/me/profile: either field alone, or both. A null clears it. */
export const profilePatchSchema = z
  .object({
    displayName: displayNameSchema.nullable().optional(),
    avatar: z.string().refine(isAvatarId, "Pick one of the pictures.").nullable().optional(),
  })
  .strict()
  .refine((p) => p.displayName !== undefined || p.avatar !== undefined, "Nothing to change.");

export interface ProfileJson {
  displayName: string | null;
  avatar: string | null;
}
