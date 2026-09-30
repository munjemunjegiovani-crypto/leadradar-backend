import { and, desc, eq, inArray } from "drizzle-orm";
import { getDb, schema } from "./db/client";
import { toDTO } from "./search";

export async function getSavedLeads(userId: string) {
  const db = await getDb();
  const rows = await db.select({ b: schema.businesses, s: schema.savedLeads })
    .from(schema.savedLeads).innerJoin(schema.businesses, eq(schema.businesses.id, schema.savedLeads.businessId))
    .where(eq(schema.savedLeads.userId, userId)).orderBy(desc(schema.savedLeads.updatedAt));
  const ids = rows.map((r) => r.b.id);
  const rev = ids.length ? new Set((await db.select({ id: schema.contactReveals.businessId }).from(schema.contactReveals)
    .where(and(eq(schema.contactReveals.userId, userId), inArray(schema.contactReveals.businessId, ids)))).map((r) => r.id)) : new Set<string>();
  return rows.map((r) => toDTO(r.b, rev.has(r.b.id), r.s));
}
