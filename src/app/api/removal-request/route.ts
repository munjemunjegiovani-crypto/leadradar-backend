import { z } from "zod";
import { sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db/client";
import { fail, json, sameOrigin } from "@/lib/http";
import { ipLimited } from "@/lib/rate-limit-ip";

const body = z.object({
  businessName: z.string().trim().min(2).max(120),
  email: z.string().trim().toLowerCase().email().max(200),
});

/**
 * Public "remove my business" form. Every request is stored for review. A business is removed
 * automatically only when the requester's email matches the business's own listed email or the
 * domain of its website, so a stranger can't wipe a competitor's listing.
 */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return fail("Bad origin", 403);
  if (ipLimited(req, "removal", 5, 60 * 60_000)) return fail("Too many requests. Try again later.", 429);
  const p = body.safeParse(await req.json().catch(() => null));
  if (!p.success) return fail("Enter the business name and a contact email.");
  const db = await getDb();
  const b = schema.businesses;
  const domain = p.data.email.split("@")[1];
  const matches = await db.select({ id: b.id, placeId: b.providerPlaceId }).from(b).where(sql`
    lower(${b.name}) = ${p.data.businessName.toLowerCase()}
    and (lower(${b.email}) = ${p.data.email}
      or regexp_replace(lower(coalesce(${b.website}, '')), '^https?://(www\\.)?([^/]+).*$', '\\2') = ${domain})`);
  for (const m of matches) {
    await db.insert(schema.removedBusinesses).values({ providerPlaceId: m.placeId, reason: `verified request from ${p.data.email}` }).onConflictDoNothing();
    await db.execute(sql`update businesses set email = null, phone = null, socials = null, lead_score = 0 where id = ${m.id}`);
  }
  await db.insert(schema.removalRequests).values({ businessName: p.data.businessName, email: p.data.email, autoRemoved: matches.length });
  return json({ ok: true, removed: matches.length > 0 });
}
