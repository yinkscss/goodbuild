/** At most 6 bonus tries a minute per person. Claims are one-time anyway; this only stops a script hammering a route. */
const recent = new Map<string, number[]>();
export function limited(userId: string, now = Date.now()) {
  const hits = (recent.get(userId) ?? []).filter((t) => now - t < 60_000);
  hits.push(now);
  recent.set(userId, hits);
  if (recent.size > 5_000) for (const [k, v] of recent) if (v.every((t) => now - t >= 60_000)) recent.delete(k);
  return hits.length > 6;
}
