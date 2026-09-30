/** Turns a loosely typed value (missing https://, spaces, quotes, trailing slash) into an origin, or null. */
function toOrigin(raw: string | undefined | null): string | null {
  let s = (raw ?? "").trim().replace(/^['"]+|['"]+$/g, "").trim();
  if (!s) return null;
  if (!/^https?:\/\//i.test(s)) s = `https://${s}`;
  try {
    return new URL(s).origin;
  } catch {
    return null;
  }
}

/** This backend's own public URL. Never throws (a bad value must not break the build). */
export function appUrl(): string {
  for (const raw of [process.env.APP_URL, process.env.VERCEL_PROJECT_PRODUCTION_URL, process.env.VERCEL_URL]) {
    const o = toOrigin(raw);
    if (o) return o;
  }
  return "http://localhost:3000";
}

/** Website (frontend) origins allowed to call this API. FRONTEND_URL may hold several, comma-separated. */
export function frontendOrigins(): string[] {
  const out: string[] = [];
  for (const part of (process.env.FRONTEND_URL ?? "").split(",")) {
    const o = toOrigin(part);
    if (o && !out.includes(o)) out.push(o);
  }
  return out;
}

/** Where the browser is sent after a payment (the first FRONTEND_URL). */
export function frontendUrl(): string {
  return frontendOrigins()[0] ?? "http://localhost:5173";
}
