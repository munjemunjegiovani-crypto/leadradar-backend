import { and, eq, gte, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db/client";
import { isResponse, json } from "@/lib/http";
import { requireAdmin } from "@/lib/admin";

const DAY = 864e5;

export async function GET(req: Request) {
  const admin = await requireAdmin(req);
  if (isResponse(admin)) return admin;
  const db = await getDb();
  const { users, searches, contactReveals, orders, creditLedger, removalRequests, messages } = schema;
  const since7 = new Date(Date.now() - 7 * DAY);
  const since14 = new Date(Date.now() - 14 * DAY);
  const since30 = new Date(Date.now() - 30 * DAY);
  const count = sql<number>`count(*)::int`;

  const [[totalUsers], [newUsers7], [frozen], [searches7], [reveals7], [msgs7], [removalCount]] = await Promise.all([
    db.select({ n: count }).from(users),
    db.select({ n: count }).from(users).where(gte(users.createdAt, since7)),
    db.select({ n: count }).from(users).where(eq(users.frozen, true)),
    db.select({ n: count }).from(searches).where(gte(searches.createdAt, since7)),
    db.select({ n: count }).from(contactReveals).where(gte(contactReveals.createdAt, since7)),
    db.select({ n: count }).from(messages).where(gte(messages.createdAt, since7)),
    db.select({ n: count }).from(removalRequests),
  ]);

  const byPlan = await db.select({ planId: users.planId, n: count }).from(users).groupBy(users.planId);
  const revenue = await db
    .select({ currency: orders.currency, total: sql<string>`coalesce(sum(${orders.amount}), 0)::text`, n: count })
    .from(orders).where(and(eq(orders.status, "paid"), gte(orders.createdAt, since30))).groupBy(orders.currency);
  const [spent7] = await db
    .select({ n: sql<number>`coalesce(-sum(${creditLedger.delta}), 0)::int` })
    .from(creditLedger).where(and(sql`${creditLedger.delta} < 0`, gte(creditLedger.createdAt, since7)));

  const day = (col: Parameters<typeof sql>[1]) => sql<string>`to_char(date_trunc('day', ${col}), 'YYYY-MM-DD')`;
  const signupDays = await db.select({ d: day(users.createdAt), n: count }).from(users)
    .where(gte(users.createdAt, since14)).groupBy(day(users.createdAt)).orderBy(day(users.createdAt));
  const searchDays = await db.select({ d: day(searches.createdAt), n: count }).from(searches)
    .where(gte(searches.createdAt, since14)).groupBy(day(searches.createdAt)).orderBy(day(searches.createdAt));

  // Fill every one of the last 14 days so charts have no gaps.
  const days = Array.from({ length: 14 }, (_, i) => new Date(Date.now() - (13 - i) * DAY).toISOString().slice(0, 10));
  const fill = (rows: { d: string; n: number }[]) => days.map((d) => ({ day: d, n: rows.find((r) => r.d === d)?.n ?? 0 }));

  return json({
    totals: {
      users: totalUsers.n, newUsers7d: newUsers7.n, frozenUsers: frozen.n,
      searches7d: searches7.n, reveals7d: reveals7.n, messages7d: msgs7.n,
      creditsSpent7d: spent7?.n ?? 0, removalRequests: removalCount.n,
    },
    byPlan: byPlan.map((r) => ({ planId: r.planId, n: r.n })),
    revenue30d: revenue.map((r) => ({ currency: r.currency, total: Number(r.total), orders: r.n })),
    signups: fill(signupDays), searches: fill(searchDays),
    since30: since30.toISOString(),
  });
}
