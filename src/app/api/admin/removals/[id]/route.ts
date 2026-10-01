import { z } from "zod";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db/client";
import { fail, isResponse, json } from "@/lib/http";
import { auditAdmin, requireAdmin } from "@/lib/admin";
import { removeBusiness } from "@/lib/removal";

const body = z.object({ businessId: z.string().uuid() });

/** Remove one listing that a removal request points at, after you've checked the request is genuine. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin(req);
  if (isResponse(admin)) return admin;
  const { id } = await ctx.params;
  if (!z.string().uuid().safeParse(id).success) return fail("Not found", 404);
  const p = body.safeParse(await req.json().catch(() => null));
  if (!p.success) return fail("Invalid input");
  const db = await getDb();
  const [r] = await db.select().from(schema.removalRequests).where(eq(schema.removalRequests.id, id));
  if (!r) return fail("Not found", 404);
  const ok = await removeBusiness(p.data.businessId, `approved by admin for request from ${r.email}`);
  if (!ok) return fail("Business not found", 404);
  await auditAdmin(admin, "remove_business", { requestId: id, businessId: p.data.businessId, requester: r.email });
  return json({ ok: true });
}
