import { z } from "zod";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db/client";
import { fail, isResponse, json } from "@/lib/http";
import { auditAdmin, requireAdmin } from "@/lib/admin";
import { grantCredits } from "@/lib/credits/ledger";
import { PLANS } from "@/lib/plans";
import { randomUUID } from "node:crypto";

const body = z.object({
  planId: z.enum(["free", "starter", "pro", "agency"]),
  days: z.number().int().min(1).max(366).default(30),
  grantPlanCredits: z.boolean().default(false),
  note: z.string().trim().max(200).optional(),
});

/** Set a user's plan by hand (for gifts, support fixes or offline payments). Does not touch orders or payments. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin(req);
  if (isResponse(admin)) return admin;
  const { id } = await ctx.params;
  if (!z.string().uuid().safeParse(id).success) return fail("Not found", 404);
  const p = body.safeParse(await req.json().catch(() => null));
  if (!p.success) return fail("Invalid input");
  const db = await getDb();
  const [u] = await db.select({ id: schema.users.id, email: schema.users.email, planId: schema.users.planId }).from(schema.users).where(eq(schema.users.id, id));
  if (!u) return fail("Not found", 404);
  const paid = p.data.planId !== "free";
  const end = paid ? new Date(Date.now() + p.data.days * 864e5) : null;
  await db.update(schema.users).set({
    planId: p.data.planId, planPeriodEnd: end, planInterval: paid ? "month" : null,
  }).where(eq(schema.users.id, id));
  if (paid && p.data.grantPlanCredits) {
    await grantCredits(db, { userId: id, amount: PLANS[p.data.planId].credits, reason: "admin_plan_credits", key: `admin:${randomUUID()}`, refType: "admin", refId: admin.id });
  }
  await auditAdmin(admin, "plan", { target: u.email, targetId: id, from: u.planId, to: p.data.planId, days: paid ? p.data.days : null, grantPlanCredits: paid && p.data.grantPlanCredits, note: p.data.note ?? null });
  return json({ ok: true, planId: p.data.planId, planPeriodEnd: end });
}
