import { desc, ilike, or, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db/client";
import { isResponse, json } from "@/lib/http";
import { PAGE_SIZE, pageParam, requireAdmin } from "@/lib/admin";
import { isAdminEmail } from "@/lib/auth/session";

export async function GET(req: Request) {
  const admin = await requireAdmin(req);
  if (isResponse(admin)) return admin;
  const db = await getDb();
  const { users } = schema;
  const q = (new URL(req.url).searchParams.get("q") ?? "").trim().slice(0, 100);
  const page = pageParam(req.url);
  const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const where = q ? or(ilike(users.email, like), ilike(users.name, like)) : undefined;

  const rows = await db
    .select({
      id: users.id, email: users.email, name: users.name, planId: users.planId, planPeriodEnd: users.planPeriodEnd,
      frozen: users.frozen, founding: users.founding, createdAt: users.createdAt, emailVerifiedAt: users.emailVerifiedAt,
      credits: sql<number>`(select coalesce(sum(cl.delta), 0)::int from credit_ledger cl where cl.user_id = "users"."id")`,
    })
    .from(users).where(where).orderBy(desc(users.createdAt)).limit(PAGE_SIZE + 1).offset((page - 1) * PAGE_SIZE);

  return json({
    page, hasMore: rows.length > PAGE_SIZE,
    users: rows.slice(0, PAGE_SIZE).map((u) => ({ ...u, isAdmin: isAdminEmail(u.email) })),
  });
}
