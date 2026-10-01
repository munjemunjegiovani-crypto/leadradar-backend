import { z } from "zod";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db/client";
import { fail, isResponse, json } from "@/lib/http";
import { auditAdmin, requireAdmin } from "@/lib/admin";
import { isAdminEmail } from "@/lib/auth/session";

const body = z.object({ frozen: z.boolean(), note: z.string().trim().max(200).optional() });

/** Block (or unblock) an account. A blocked user is signed out everywhere and can't log in. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin(req);
  if (isResponse(admin)) return admin;
  const { id } = await ctx.params;
  if (!z.string().uuid().safeParse(id).success) return fail("Not found", 404);
  const p = body.safeParse(await req.json().catch(() => null));
  if (!p.success) return fail("Invalid input");
  const db = await getDb();
  const [u] = await db.select({ id: schema.users.id, email: schema.users.email }).from(schema.users).where(eq(schema.users.id, id));
  if (!u) return fail("Not found", 404);
  if (p.data.frozen && (u.id === admin.id || isAdminEmail(u.email))) return fail("You can't block an admin account.", 400);
  await db.update(schema.users).set({ frozen: p.data.frozen }).where(eq(schema.users.id, id));
  if (p.data.frozen) await db.delete(schema.sessions).where(eq(schema.sessions.userId, id));
  await auditAdmin(admin, p.data.frozen ? "block" : "unblock", { target: u.email, targetId: id, note: p.data.note ?? null });
  return json({ ok: true, frozen: p.data.frozen });
}
