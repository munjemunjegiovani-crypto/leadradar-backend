import { and, desc, eq, gte, sql, inArray } from "drizzle-orm";
import { getDb, schema } from "./db/client";
import { getLeadProvider, type RawBusiness } from "./providers";
import { checkWebsite } from "./providers/website-check";
import { scoreLead } from "./scoring/score";
import { PLANS, type PlanId } from "./plans";
import { env } from "./env";
import { recordUsage, usageCount } from "./http";

const { searches, searchResults, businesses, removedBusinesses } = schema;
const CACHE_DAYS = 30;

export const normalizeKey = (category: string, location: string) =>
  `${category}|${location}`.toLowerCase().replace(/[^\p{L}\p{N}|]+/gu, " ").replace(/\s+/g, " ").trim();

const startOfUtcDay = () => { const d = new Date(); d.setUTCHours(0, 0, 0, 0); return d; };

export type StartResult =
  | { ok: true; searchId: string; cached: boolean; needsJob: boolean }
  | { ok: false; status: number; error: string };

export async function startSearch(userId: string, planId: PlanId, category: string, location: string): Promise<StartResult> {
  const plan = PLANS[planId];
  const db = await getDb();

  if ((await usageCount(userId, "search", startOfUtcDay())) >= plan.searchesPerDay) {
    return { ok: false, status: 429, error: `You've used all ${plan.searchesPerDay} searches for today on the ${plan.name} plan. Upgrade for more, or come back tomorrow.` };
  }

  const cacheKey = normalizeKey(category, location);
  const since = new Date(Date.now() - CACHE_DAYS * 864e5);
  const [hit] = await db.select().from(searches).where(and(
    eq(searches.cacheKey, cacheKey), eq(searches.status, "done"),
    gte(searches.createdAt, since), gte(searches.requestedLimit, plan.resultsPerSearch),
  )).orderBy(desc(searches.createdAt)).limit(1);

  await recordUsage(userId, "search");

  if (hit && hit.resultCount > 0) {
    const [row] = await db.insert(searches).values({
      userId, category, location, cacheKey, status: "done", requestedLimit: plan.resultsPerSearch,
    }).returning({ id: searches.id });
    await db.execute(sql`
      insert into search_results (search_id, business_id, rank)
      select ${row.id}, business_id, rank from search_results
      where search_id = ${hit.id} order by rank limit ${plan.resultsPerSearch}`);
    const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(searchResults).where(eq(searchResults.searchId, row.id));
    await db.update(searches).set({ resultCount: n }).where(eq(searches.id, row.id));
    return { ok: true, searchId: row.id, cached: true, needsJob: false };
  }

  const spent = await sumScraperRecordsToday();
  if (spent >= env().SCRAPER_DAILY_RECORD_CAP) {
    return { ok: false, status: 503, error: "We're at today's data-collection capacity. New locations will be available again tomorrow; cached locations still work." };
  }

  const [row] = await db.insert(searches).values({
    userId, category, location, cacheKey, status: "queued", requestedLimit: plan.resultsPerSearch,
  }).returning({ id: searches.id });
  return { ok: true, searchId: row.id, cached: false, needsJob: true };
}

async function sumScraperRecordsToday(): Promise<number> {
  const db = await getDb();
  const [r] = await db.select({ n: sql<number>`coalesce(sum(${schema.usageEvents.units}), 0)::int` })
    .from(schema.usageEvents)
    .where(and(eq(schema.usageEvents.kind, "scraper_records"), gte(schema.usageEvents.createdAt, startOfUtcDay())));
  return r?.n ?? 0;
}

async function mapLimit<T, R>(items: T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const idx = i++; out[idx] = await fn(items[idx]); }
  }));
  return out;
}

export async function runSearch(searchId: string): Promise<void> {
  const db = await getDb();
  const [s] = await db.select().from(searches).where(eq(searches.id, searchId));
  if (!s || s.status !== "queued") return;
  await db.update(searches).set({ status: "running" }).where(eq(searches.id, searchId));
  try {
    const provider = getLeadProvider();
    const raw = await provider.search({ category: s.category, location: s.location, limit: s.requestedLimit });
    await recordUsage(s.userId, "scraper_records", raw.length);

    const removed = new Set((await db.select({ id: removedBusinesses.providerPlaceId }).from(removedBusinesses)).map((r) => r.id));
    const list = raw.filter((b) => b.operational && !removed.has(b.placeId));

    // Check up to 25 live websites (poor-website detection). Others stay "unchecked".
    const toCheck = list.filter((b) => b.website && !b.websiteStatus).slice(0, 25);
    await mapLimit(toCheck, 5, async (b) => {
      const r = await checkWebsite(b.website!);
      b.websiteStatus = r.status; b.noHttps = r.noHttps;
    });

    const scored = list.map((b) => {
      const hasContact = !!(b.email || b.phone || (b.socials && Object.keys(b.socials).length));
      const { score, reasons } = scoreLead({
        website: b.website, websiteStatus: b.websiteStatus, noHttps: b.noHttps, rating: b.rating,
        reviewCount: b.reviewCount, photoCount: b.photoCount, hasContact, operational: b.operational,
      });
      return { b, score, reasons };
    }).sort((a, z) => z.score - a.score);

    const ids: string[] = [];
    for (const { b, score, reasons } of scored) ids.push(await upsertBusiness(b, score, reasons));

    if (ids.length) {
      await db.insert(searchResults).values(ids.map((businessId, rank) => ({ searchId, businessId, rank })))
        .onConflictDoNothing();
    }
    await db.update(searches).set({ status: "done", resultCount: ids.length }).where(eq(searches.id, searchId));
  } catch (e) {
    console.error("search failed", searchId, e);
    await db.update(searches).set({ status: "failed", error: "We couldn't fetch results for that search. Please try again in a minute." })
      .where(eq(searches.id, searchId));
  }
}

async function upsertBusiness(b: RawBusiness, score: number, reasons: string[]): Promise<string> {
  const db = await getDb();
  const values = {
    providerPlaceId: b.placeId, name: b.name, category: b.category, address: b.address, city: b.city,
    country: b.country, latitude: b.latitude, longitude: b.longitude,
    rating: b.rating != null ? String(b.rating) : null, reviewCount: b.reviewCount,
    website: b.website, websiteStatus: b.websiteStatus ?? (b.website ? "unchecked" : "none"),
    phone: b.phone, email: b.email, socials: b.socials, leadScore: score, scoreReasons: reasons,
    updatedAt: new Date(),
  };
  const [row] = await db.insert(businesses).values(values).onConflictDoUpdate({
    target: businesses.providerPlaceId,
    set: {
      name: values.name, category: values.category, address: values.address, city: values.city,
      country: values.country, rating: values.rating, reviewCount: values.reviewCount,
      website: values.website, websiteStatus: values.websiteStatus,
      phone: sql`coalesce(excluded.phone, ${businesses.phone})`,
      email: sql`coalesce(excluded.email, ${businesses.email})`,
      socials: sql`coalesce(excluded.socials, ${businesses.socials})`,
      leadScore: values.leadScore, scoreReasons: values.scoreReasons, updatedAt: values.updatedAt,
    },
  }).returning({ id: businesses.id });
  return row.id;
}

export interface LeadDTO {
  id: string; name: string; category: string | null; address: string | null;
  rating: number | null; reviewCount: number | null; website: string | null; websiteStatus: string | null;
  score: number; reasons: string[]; channels: { phone: boolean; email: boolean; social: boolean };
  revealed: boolean; contacts: { email: string | null; phone: string | null; socials: Record<string, string> } | null;
  saved: { status: string; notes: string | null } | null;
}

export interface FeedFilters { noWebsite?: boolean; lowReviews?: boolean; hasPhone?: boolean; }

export async function getFeed(userId: string, searchId: string, cursor: number, pageSize: number, f: FeedFilters) {
  const db = await getDb();
  const [s] = await db.select().from(searches).where(and(eq(searches.id, searchId), eq(searches.userId, userId)));
  if (!s) return null;
  const conds = [eq(searchResults.searchId, searchId), gte(searchResults.rank, cursor)];
  if (f.noWebsite) conds.push(eq(businesses.websiteStatus, "none"));
  if (f.lowReviews) conds.push(sql`coalesce(${businesses.reviewCount}, 0) < 30`);
  if (f.hasPhone) conds.push(sql`${businesses.phone} is not null`);
  conds.push(sql`not exists (select 1 from removed_businesses r where r.provider_place_id = ${businesses.providerPlaceId})`);
  const rows = await db.select({ b: businesses, rank: searchResults.rank })
    .from(searchResults).innerJoin(businesses, eq(businesses.id, searchResults.businessId))
    .where(and(...conds)).orderBy(searchResults.rank).limit(pageSize + 1);
  const page = rows.slice(0, pageSize);
  const ids = page.map((r) => r.b.id);
  const reveals = ids.length ? new Set((await db.select({ id: schema.contactReveals.businessId }).from(schema.contactReveals)
    .where(and(eq(schema.contactReveals.userId, userId), inArray(schema.contactReveals.businessId, ids)))).map((r) => r.id)) : new Set<string>();
  const saved = ids.length ? await db.select().from(schema.savedLeads)
    .where(and(eq(schema.savedLeads.userId, userId), inArray(schema.savedLeads.businessId, ids))) : [];
  const savedMap = new Map(saved.map((x) => [x.businessId, x]));
  const leads = page.map(({ b }) => toDTO(b, reveals.has(b.id), savedMap.get(b.id)));
  return {
    search: { id: s.id, status: s.status, error: s.error, category: s.category, location: s.location, count: s.resultCount },
    leads,
    nextCursor: rows.length > pageSize ? rows[pageSize].rank : null,
  };
}

export function toDTO(b: typeof businesses.$inferSelect, revealed: boolean, saved?: { status: string; notes: string | null }): LeadDTO {
  const socials = b.socials ?? {};
  return {
    id: b.id, name: b.name, category: b.category, address: b.address,
    rating: b.rating != null ? Number(b.rating) : null, reviewCount: b.reviewCount,
    website: b.website, websiteStatus: b.websiteStatus,
    score: b.leadScore ?? 0, reasons: b.scoreReasons ?? [],
    channels: { phone: !!b.phone, email: !!b.email, social: Object.keys(socials).length > 0 },
    revealed,
    contacts: revealed ? { email: b.email, phone: b.phone, socials } : null,
    saved: saved ? { status: saved.status, notes: saved.notes } : null,
  };
}
