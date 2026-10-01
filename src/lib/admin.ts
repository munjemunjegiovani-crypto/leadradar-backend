import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { getUser, isAdminEmail, type SessionUser } from "./auth/session";
import { getDb, schema } from "./db/client";
import { fail, sameOrigin } from "./http";

/**
 * Admin gate. The ADMIN_EMAILS setting is the single source of truth (not a database flag), so removing an
 * address there removes access immediately. Everyone else gets a plain "Not found" so the admin area
 * doesn't advertise itself.
 */
export async function requireAdmin(req: Request): Promise<SessionUser | NextResponse> {
  if (req.method !== "GET" && !sameOrigin(req)) return fail("Bad origin", 403);
  const u = await getUser();
  if (!u || !isAdminEmail(u.email)) return fail("Not found", 404);
  return u;
}

/** Every admin action is recorded in the events table (provider "admin") so changes can be reviewed later. */
export async function auditAdmin(admin: SessionUser, action: string, details: Record<string, unknown>) {
  const db = await getDb();
  await db.insert(schema.webhookEvents).values({
    id: `admin:${randomUUID()}`, provider: "admin", type: action,
    payload: { adminId: admin.id, adminEmail: admin.email, ...details },
  });
}

export const PAGE_SIZE = 25;
export function pageParam(url: string): number {
  const n = Number(new URL(url).searchParams.get("page") ?? "1");
  return Number.isInteger(n) && n >= 1 && n <= 10_000 ? n : 1;
}
