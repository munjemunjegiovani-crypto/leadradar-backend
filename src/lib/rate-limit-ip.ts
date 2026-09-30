// Best-effort per-instance limiter for unauthenticated endpoints (signup/login/removal form).
// For multi-instance production, replace with Upstash Redis (see README).
const hits = new Map<string, number[]>();

/**
 * The visitor's IP. When the site is served through the Netlify frontend, Netlify's own header carries
 * the real visitor address; otherwise fall back to the usual proxy headers.
 */
export function clientIp(req: Request): string {
  const h = req.headers;
  return (
    h.get("x-nf-client-connection-ip") ??
    (h.get("x-forwarded-for") ?? "").split(",")[0].trim() ??
    ""
  ) || h.get("x-real-ip") || "unknown";
}

/** Generic sliding-window limiter on any string key. Returns true when the limit is exceeded. */
export function keyLimited(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const arr = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (arr.length >= limit) { hits.set(key, arr); return true; }
  arr.push(now);
  hits.set(key, arr);
  if (hits.size > 5000) for (const [k, v] of hits) if (!v.some((t) => now - t < windowMs)) hits.delete(k);
  return false;
}

export function ipLimited(req: Request, bucket: string, limit: number, windowMs: number): boolean {
  return keyLimited(`${bucket}:${clientIp(req)}`, limit, windowMs);
}
