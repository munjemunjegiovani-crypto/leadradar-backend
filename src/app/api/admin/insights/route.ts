import { and, eq, gte, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db/client";
import { isResponse, json } from "@/lib/http";
import { requireAdmin } from "@/lib/admin";
import { env } from "@/lib/env";

const DAY = 864e5;
// Rough running costs, for the "Costs" box only (check your provider dashboards for exact bills).
const OUTSCRAPER_FREE_PER_MONTH = 500;
const OUTSCRAPER_USD_PER_1000 = 3;
const AI_USD_PER_MESSAGE = 0.002;

const startOfUtcDay = () => { const d = new Date(); d.setUTCHours(0, 0, 0, 0); return d; };
const startOfUtcMonth = () => { const d = startOfUtcDay(); d.setUTCDate(1); return d; };

/** Money, costs, ad sign-ups and search trends for the admin overview. */
export async function GET(req: Request) {
  const admin = await requireAdmin(req);
  if (isResponse(admin)) return admin;
  const db = await getDb();
  const e = env();
  const { users, orders, searches, usageEvents } = schema;
  const rate = e.XAF_PER_USD;
  const since30 = new Date(Date.now() - 30 * DAY);
  const toXaf = (amount: number, currency: string) => Math.round(currency.toUpperCase() === "XAF" ? amount : amount * rate);

  // ---- Money (paid orders only)
  const paid = await db.select({ amount: orders.amount, currency: orders.currency, planId: orders.planId, packId: orders.packId, kind: orders.kind, createdAt: orders.createdAt })
    .from(orders).where(eq(orders.status, "paid"));
  const byPlan = new Map<string, { xaf: number; orders: number }>();
  const byDay = new Map<string, number>();
  let totalXaf = 0;
  for (const o of paid) {
    const x = toXaf(Number(o.amount), o.currency);
    totalXaf += x;
    const key = o.kind === "pack" ? `Credit pack (${o.packId ?? "?"})` : (o.planId ?? "plan");
    const cur = byPlan.get(key) ?? { xaf: 0, orders: 0 };
    byPlan.set(key, { xaf: cur.xaf + x, orders: cur.orders + 1 });
    if (o.createdAt >= since30) { const d = o.createdAt.toISOString().slice(0, 10); byDay.set(d, (byDay.get(d) ?? 0) + x); }
  }
  const days = Array.from({ length: 30 }, (_, i) => new Date(Date.now() - (29 - i) * DAY).toISOString().slice(0, 10));

  // ---- Costs
  const units = async (kind: string, since: Date) => {
    const [r] = await db.select({ n: sql<number>`coalesce(sum(${usageEvents.units}), 0)::int` }).from(usageEvents)
      .where(and(eq(usageEvents.kind, kind), gte(usageEvents.createdAt, since)));
    return r?.n ?? 0;
  };
  const [scraperToday, scraperMonth, aiToday, aiMonth] = await Promise.all([
    units("scraper_records", startOfUtcDay()), units("scraper_records", startOfUtcMonth()),
    units("ai_message", startOfUtcDay()), units("ai_message", startOfUtcMonth()),
  ]);
  const scraperUsd = (Math.max(0, scraperMonth - OUTSCRAPER_FREE_PER_MONTH) / 1000) * OUTSCRAPER_USD_PER_1000;
  const aiUsd = e.ANTHROPIC_API_KEY ? aiMonth * AI_USD_PER_MESSAGE : 0;

  // ---- Sign-ups -> confirmed -> paid, by where people came from (last 30 days)
  const recent = await db.select({
    source: users.signupSource, verified: sql<boolean>`${users.emailVerifiedAt} is not null`,
    paid: sql<boolean>`exists (select 1 from orders o where o.user_id = ${users.id} and o.status = 'paid')`,
  }).from(users).where(gte(users.createdAt, since30));
  const funnel = { signups: 0, verified: 0, paid: 0 };
  const bySource = new Map<string, { source: string; campaign: string; ad: string; signups: number; verified: number; paid: number }>();
  for (const u of recent) {
    const s = u.source ?? {};
    const source = s.source || (s.fbclid ? "facebook" : "direct / unknown");
    const row = bySource.get(`${source}|${s.campaign ?? ""}|${s.content ?? ""}`) ?? { source, campaign: s.campaign ?? "", ad: s.content ?? "", signups: 0, verified: 0, paid: 0 };
    row.signups++; funnel.signups++;
    if (u.verified) { row.verified++; funnel.verified++; }
    if (u.paid) { row.paid++; funnel.paid++; }
    bySource.set(`${source}|${s.campaign ?? ""}|${s.content ?? ""}`, row);
  }

  // ---- What people search for (last 30 days)
  const cat = sql<string>`lower(trim(${searches.category}))`;
  const loc = sql<string>`lower(trim(${searches.location}))`;
  const n = sql<number>`count(*)::int`;
  const [topCategories, topLocations] = await Promise.all([
    db.select({ name: cat, n }).from(searches).where(gte(searches.createdAt, since30)).groupBy(cat).orderBy(sql`count(*) desc`).limit(10),
    db.select({ name: loc, n }).from(searches).where(gte(searches.createdAt, since30)).groupBy(loc).orderBy(sql`count(*) desc`).limit(10),
  ]);

  return json({
    money: {
      totalXaf, investmentXaf: e.INVESTMENT_XAF,
      byPlan: [...byPlan].map(([name, v]) => ({ name, ...v })).sort((a, b) => b.xaf - a.xaf),
      byDay: days.map((d) => ({ day: d, n: byDay.get(d) ?? 0 })),
    },
    costs: {
      scraperToday, scraperCap: e.SCRAPER_DAILY_RECORD_CAP, scraperMonth, scraperFree: OUTSCRAPER_FREE_PER_MONTH,
      scraperXafMonth: Math.round(scraperUsd * rate), aiToday, aiMonth, aiXafMonth: Math.round(aiUsd * rate), aiOn: !!e.ANTHROPIC_API_KEY,
    },
    funnel, bySource: [...bySource.values()].sort((a, b) => b.signups - a.signups),
    topCategories, topLocations,
  });
}
