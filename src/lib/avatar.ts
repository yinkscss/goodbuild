/** The 8 illustrated profile pictures in public/avatars (D195). */
export const AVATAR_COUNT = 8;

/** A stable default picture for a wallet: the same address always gets the same one. */
export function avatarFor(address: string | null | undefined): string {
  if (!address) return "/avatars/avatar-1.jpg";
  let h = 0;
  for (const ch of address.toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return `/avatars/avatar-${(h % AVATAR_COUNT) + 1}.jpg`;
}
