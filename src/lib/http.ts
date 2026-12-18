import { NextResponse } from "next/server";
import { getUser, type SessionUser } from "./auth/session";
import { getDb, schema } from "./db/client";
import { and, eq, gte, sql } from "drizzle-orm";
import { appUrl, frontendOrigins } from "./app-url";
import { emailChecksOn } from "./email";

export const json = (data: unknown, status = 200) => NextResponse.json(data, { status });
export const fail = (message: string, status = 400, extra: object = {}) =>
  NextResponse.json({ error: message, ...extra }, { status });

export async function requireUser(): Promise<SessionUser | NextResponse> {
  const u = await getUser();
  return u ?? fail("Please sign in", 401);
}
/** Signed in AND email confirmed. Used for actions that cost money (searches, unlocks, AI, payments). */
export async function requireVerifiedUser(): Promise<SessionUser | NextResponse> {
  const u = await getUser();
  if (!u) return fail("Please sign in", 401);
  if (!u.emailVerifiedAt && emailChecksOn()) return fail("Please confirm your email first. We sent you a link; you can ask for a new one at the top of the page.", 403, { code: "email_unverified" });
  return u;
}
export const isResponse = (v: unknown): v is NextResponse => v instanceof NextResponse;

/** Same-origin check for state-changing requests (CSRF defence in depth on top of SameSite=Lax). */
export function sameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return true; // non-browser clients / same-origin GET-style fetches
  try { return new URL(origin).host === new URL(req.url).host || origin === appUrl() || frontendOrigins().includes(origin); }
  catch { return false; }
}

export async function usageCount(userId: string, kind: string, since: Date): Promise<number> {
  const db = await getDb();
  const [r] = await db
    .select({ n: sql<number>`coalesce(sum(${schema.usageEvents.units}), 0)::int` })
    .from(schema.usageEvents)
    .where(and(eq(schema.usageEvents.userId, userId), eq(schema.usageEvents.kind, kind), gte(schema.usageEvents.createdAt, since)));
  return r?.n ?? 0;
}
export async function recordUsage(userId: string, kind: string, units = 1) {
  const db = await getDb();
  await db.insert(schema.usageEvents).values({ userId, kind, units });
}

/** Simple DB-backed rate limit: max `limit` events of `kind` in the last `windowSec`. */
export async function rateLimited(userId: string, kind: string, limit: number, windowSec: number) {
  const n = await usageCount(userId, `rl:${kind}`, new Date(Date.now() - windowSec * 1000));
  if (n >= limit) return true;
  await recordUsage(userId, `rl:${kind}`);
  return false;
}
