export type NavKey = "home" | "daily" | "templates" | "hackathon" | "deployments" | "referrals" | "credits" | "settings";

/** Opens the 28-day build page with the cash-out sheet already open: the one Cash out link every screen size uses. */
export const CASH_OUT_HREF = "/home/daily?cashout=1";
/**
 * Already on that page, the link is a same-route navigation and nothing remounts, so the links also fire this event and
 * the page opens the sheet. From any other page the `?cashout=1` in the address does it on arrival.
 */
export const CASH_OUT_EVENT = "gb:cash-out";
export const openCashOut = () => {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(CASH_OUT_EVENT));
};

/** The app's places, shared by the desktop sidebar and the phone menu. */
export const NAV: { key: NavKey; label: string; href: string }[] = [
  { key: "home", label: "Home", href: "/home" },
  { key: "daily", label: "28-day build", href: "/home/daily" },
  { key: "templates", label: "Templates", href: "/templates" },
  { key: "hackathon", label: "Hackathon", href: "/home/hackathon" },
  { key: "deployments", label: "Deployments", href: "/deployments" },
  { key: "referrals", label: "Referrals", href: "/home/referrals" },
  { key: "credits", label: "Credits", href: "/credits" },
  { key: "settings", label: "Settings", href: "/settings" },
];

/** The signed-in frame page column, shared by AppShell and the design previews so both measure the same box. */
export const SHELL_MAIN = "flex min-w-0 flex-1 flex-col overflow-x-clip px-4 py-5 sm:px-6 lg:pr-6 lg:pl-0";
export const SHELL_CONTENT = "mx-auto mt-10 w-full min-w-0 lg:mt-16";
