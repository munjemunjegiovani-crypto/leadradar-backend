import { sql } from "drizzle-orm";
import { getDb, schema } from "./db/client";

/** Takes a business out of the product: blanks its contact details and blocks it from coming back. */
export async function removeBusiness(businessId: string, reason: string): Promise<boolean> {
  const db = await getDb();
  const [b] = await db.select({ placeId: schema.businesses.providerPlaceId }).from(schema.businesses)
    .where(sql`${schema.businesses.id} = ${businessId}`);
  if (!b) return false;
  await db.insert(schema.removedBusinesses).values({ providerPlaceId: b.placeId, reason }).onConflictDoNothing();
  await db.execute(sql`update businesses set email = null, phone = null, socials = null, lead_score = 0 where id = ${businessId}`);
  return true;
}
