/** Owner alerts about the day's money start at 9:00 a.m. Lagos, 4 hours before the 1:00 p.m. opening. */
export const ALERT_BEFORE_MS = 4 * 3_600_000;

/** "9:01 a.m." in Nigeria. */
export const lagosTime = (d: Date) => {
  const t = new Date(d.getTime() + 3_600_000);
  return `${t.getUTCHours() % 12 || 12}:${String(t.getUTCMinutes()).padStart(2, "0")} ${t.getUTCHours() < 12 ? "a.m." : "p.m."}`;
};

/** "Fri 1 Jan" in Nigeria. */
export const lagosDay = (d: Date) => {
  const [w, m, day] = new Date(d.getTime() + 3_600_000).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }).replace(",", "").split(" ");
  return `${w} ${day} ${m}`;
};
