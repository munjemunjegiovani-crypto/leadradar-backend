import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/lib/db/client";
import { fail, isResponse, json } from "@/lib/http";
import { requireAdmin } from "@/lib/admin";
import { balanceFor } from "@/lib/credits/ledger";
import { isAdminEmail } from "@/lib/auth/session";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin(req);
  if (isResponse(admin)) return admin;
  const { id } = await ctx.params;
  if (!z.string().uuid().safeParse(id).success) return fail("Not found", 404);
  const db = await getDb();
  const { users, creditLedger, orders } = schema;
  const [u] = await db.select().from(users).where(eq(users.id, id));
  if (!u) return fail("Not found", 404);
  const ledger = await db.select({
    id: creditLedger.id, delta: creditLedger.delta, reason: creditLedger.reason, createdAt: creditLedger.createdAt,
  }).from(creditLedger).where(eq(creditLedger.userId, id)).orderBy(desc(creditLedger.createdAt)).limit(25);
  const userOrders = await db.select({
    txRef: orders.txRef, kind: orders.kind, planId: orders.planId, packId: orders.packId, amount: orders.amount,
    currency: orders.currency, status: orders.status, createdAt: orders.createdAt,
  }).from(orders).where(eq(orders.userId, id)).orderBy(desc(orders.createdAt)).limit(10);
  return json({
    user: {
      id: u.id, email: u.email, name: u.name, planId: u.planId, planPeriodEnd: u.planPeriodEnd, planInterval: u.planInterval,
      frozen: u.frozen, founding: u.founding, createdAt: u.createdAt, myOffer: u.myOffer, isAdmin: isAdminEmail(u.email),
      emailVerifiedAt: u.emailVerifiedAt,
      credits: await balanceFor(id),
    },
    ledger, orders: userOrders,
  });
}
