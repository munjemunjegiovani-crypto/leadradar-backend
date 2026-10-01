import { z } from "zod";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db/client";
import { fail, isResponse, json } from "@/lib/http";
import { auditAdmin, requireAdmin } from "@/lib/admin";
import { adminAdjustCredits } from "@/lib/credits/ledger";

const body = z.object({
  amount: z.number().int().refine((n) => n !== 0 && Math.abs(n) <= 100_000, "Enter a whole number between -100000 and 100000, not zero."),
  note: z.string().trim().max(200).optional(),
});

/** Add (positive) or remove (negative) credits. Recorded in the credit ledger and the admin log. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin(req);
  if (isResponse(admin)) return admin;
  const { id } = await ctx.params;
  if (!z.string().uuid().safeParse(id).success) return fail("Not found", 404);
  const p = body.safeParse(await req.json().catch(() => null));
  if (!p.success) return fail(p.error.issues[0]?.message ?? "Invalid input");
  const db = await getDb();
  const [u] = await db.select({ id: schema.users.id, email: schema.users.email }).from(schema.users).where(eq(schema.users.id, id));
  if (!u) return fail("Not found", 404);
  const r = await adminAdjustCredits({ userId: id, amount: p.data.amount, adminId: admin.id });
  if (!r.ok) return fail(r.reason === "insufficient" ? "That would take the balance below zero." : "Invalid amount.");
  await auditAdmin(admin, "credits", { target: u.email, targetId: id, amount: p.data.amount, note: p.data.note ?? null, balance: r.balance });
  return json({ ok: true, credits: r.balance });
}
