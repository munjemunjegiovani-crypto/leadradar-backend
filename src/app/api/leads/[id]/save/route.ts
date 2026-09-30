import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db/client";
import { fail, isResponse, json, requireUser, sameOrigin } from "@/lib/http";

const body = z.object({
  status: z.enum(["new", "contacted", "replied", "won", "lost"]).optional(),
  notes: z.string().max(2000).optional(),
});

export async function PUT(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(req)) return fail("Bad origin", 403);
  const user = await requireUser();
  if (isResponse(user)) return user;
  const { id } = await ctx.params;
  if (!z.string().uuid().safeParse(id).success) return fail("Not found", 404);
  const p = body.safeParse(await req.json().catch(() => ({})));
  if (!p.success) return fail("Invalid input");
  const db = await getDb();
  const [b] = await db.select({ id: schema.businesses.id }).from(schema.businesses).where(eq(schema.businesses.id, id));
  if (!b) return fail("Not found", 404);
  const [row] = await db.insert(schema.savedLeads).values({
    userId: user.id, businessId: id, status: p.data.status ?? "new", notes: p.data.notes ?? null,
  }).onConflictDoUpdate({
    target: [schema.savedLeads.userId, schema.savedLeads.businessId],
    set: { ...(p.data.status && { status: p.data.status }), ...(p.data.notes !== undefined && { notes: p.data.notes }), updatedAt: new Date() },
  }).returning();
  return json({ saved: { status: row.status, notes: row.notes } });
}

export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(req)) return fail("Bad origin", 403);
  const user = await requireUser();
  if (isResponse(user)) return user;
  const { id } = await ctx.params;
  if (!z.string().uuid().safeParse(id).success) return fail("Not found", 404);
  const db = await getDb();
  await db.delete(schema.savedLeads).where(and(eq(schema.savedLeads.userId, user.id), eq(schema.savedLeads.businessId, id)));
  return json({ ok: true });
}
