export type NavKey = "home" | "daily" | "templates" | "hackathon" | "deployments" | "referrals" | "credits" | "settings";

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
