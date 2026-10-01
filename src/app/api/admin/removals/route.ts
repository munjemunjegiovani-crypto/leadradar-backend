import { desc, inArray, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db/client";
import { isResponse, json } from "@/lib/http";
import { PAGE_SIZE, pageParam, requireAdmin } from "@/lib/admin";

export async function GET(req: Request) {
  const admin = await requireAdmin(req);
  if (isResponse(admin)) return admin;
  const db = await getDb();
  const { removalRequests: rr, businesses: b, removedBusinesses: rb } = schema;
  const page = pageParam(req.url);
  const rows = await db.select().from(rr).orderBy(desc(rr.createdAt)).limit(PAGE_SIZE + 1).offset((page - 1) * PAGE_SIZE);
  const shown = rows.slice(0, PAGE_SIZE);
  const names = [...new Set(shown.map((r) => r.businessName.toLowerCase()))];
  const found = names.length
    ? await db.select({ id: b.id, name: b.name, address: b.address, city: b.city, website: b.website, placeId: b.providerPlaceId })
      .from(b).where(inArray(sql`lower(${b.name})`, names)).limit(200)
    : [];
  const removedIds = found.length
    ? new Set((await db.select({ id: rb.providerPlaceId }).from(rb).where(inArray(rb.providerPlaceId, found.map((f) => f.placeId)))).map((r) => r.id))
    : new Set<string>();
  return json({
    page, hasMore: rows.length > PAGE_SIZE,
    requests: shown.map((r) => ({
      id: r.id, businessName: r.businessName, email: r.email, autoRemoved: r.autoRemoved, createdAt: r.createdAt,
      matches: found.filter((f) => f.name.toLowerCase() === r.businessName.toLowerCase()).slice(0, 5)
        .map((f) => ({ id: f.id, name: f.name, address: f.address, city: f.city, website: f.website, removed: removedIds.has(f.placeId) })),
    })),
  });
}
