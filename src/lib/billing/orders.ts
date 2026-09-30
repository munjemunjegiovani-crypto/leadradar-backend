import { and, eq, sql } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import { getDb, schema } from "../db/client";
import { PACKS, PLANS, FOUNDING_DISCOUNT, isPlanId, PAID_PLAN_IDS, type PlanId } from "../plans";
import { grantCredits } from "../credits/ledger";
import { env } from "../env";

const { orders, users } = schema;
export const FOUNDING_SLOTS = 100;

export type Currency = "USD" | "XAF";

export async function foundingSlotsLeft(): Promise<number> {
  const db = await getDb();
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(users).where(eq(users.founding, true));
  return Math.max(0, FOUNDING_SLOTS - (r?.n ?? 0));
}

export interface Quote { amount: number; currency: Currency; usdAmount: number; discounted: boolean }

export function toCurrency(usd: number, currency: Currency): number {
  if (currency === "USD") return Math.round(usd * 100) / 100;
  return Math.ceil((usd * env().XAF_PER_USD) / 50) * 50; // XAF has no decimals; round up to 50
}

export async function quote(
  user: { id: string; founding: boolean },
  item: { kind: "plan"; planId: PlanId; interval: "month" | "year" } | { kind: "pack"; packId: string },
  currency: Currency,
): Promise<Quote | null> {
  let usd: number;
  let discounted = false;
  if (item.kind === "plan") {
    if (!isPlanId(item.planId) || !PAID_PLAN_IDS.includes(item.planId)) return null;
    usd = item.interval === "year" ? PLANS[item.planId].annualUsd : PLANS[item.planId].monthlyUsd;
    if (user.founding || (await foundingSlotsLeft()) > 0) { usd = usd * (1 - FOUNDING_DISCOUNT); discounted = true; }
  } else {
    const pack = PACKS[item.packId];
    if (!pack) return null;
    usd = pack.usd;
  }
  return { amount: toCurrency(usd, currency), currency, usdAmount: Math.round(usd * 100) / 100, discounted };
}

export async function createOrder(userId: string, item: Parameters<typeof quote>[1], q: Quote): Promise<string> {
  const db = await getDb();
  const txRef = `lr_${Date.now().toString(36)}_${randomBytes(6).toString("hex")}`;
  await db.insert(orders).values({
    txRef, userId, kind: item.kind,
    planId: item.kind === "plan" ? item.planId : null,
    packId: item.kind === "pack" ? item.packId : null,
    interval: item.kind === "plan" ? item.interval : null,
    amount: String(q.amount), currency: q.currency,
  });
  return txRef;
}

/**
 * Marks an order paid and applies it, exactly once. Safe to call from the webhook,
 * the redirect callback, or both, in any order and any number of times.
 */
export async function fulfillOrder(txRef: string, providerTxId: string | null): Promise<"applied" | "already" | "unknown"> {
  const db = await getDb();
  return db.transaction(async (tx) => {
    const [o] = await tx.select().from(orders).where(eq(orders.txRef, txRef)).for("update");
    if (!o) return "unknown";
    if (o.status === "paid") return "already";
    await tx.update(orders).set({ status: "paid", providerTxId }).where(eq(orders.txRef, txRef));

    const [u] = await tx.select().from(users).where(eq(users.id, o.userId)).for("update");
    if (o.kind === "pack") {
      await grantCredits(tx, { userId: o.userId, amount: PACKS[o.packId!].credits, reason: "pack_purchase", key: `order:${txRef}`, refType: "order", refId: txRef });
      return "applied";
    }
    const plan = PLANS[o.planId as PlanId];
    const days = o.interval === "year" ? 365 : 30;
    const now = new Date();
    const sameActive = u.planId === plan.id && u.planPeriodEnd && u.planPeriodEnd > now;
    const start = sameActive ? u.planPeriodEnd! : now;
    const end = new Date(start.getTime() + days * 864e5);
    let founding = u.founding;
    if (!founding) {
      const [c] = await tx.select({ n: sql<number>`count(*)::int` }).from(users).where(eq(users.founding, true));
      if ((c?.n ?? 0) < FOUNDING_SLOTS) founding = true;
    }
    await tx.update(users).set({ planId: plan.id, planPeriodEnd: end, planInterval: o.interval, founding }).where(eq(users.id, o.userId));
    // Monthly credits, always. Annual plans get this month now; later months are granted lazily
    // by syncPlanState (same idempotency key namespace, so nothing is granted twice).
    const key = o.interval === "year" ? `annual:${o.userId}:${now.toISOString().slice(0, 7)}` : `order:${txRef}`;
    await grantCredits(tx, { userId: o.userId, amount: plan.credits, reason: "plan_purchase", key, refType: "order", refId: txRef });
    return "applied";
  });
}

export async function getOrder(txRef: string) {
  const db = await getDb();
  const [o] = await db.select().from(orders).where(eq(orders.txRef, txRef));
  return o ?? null;
}
export async function ordersForUser(userId: string) {
  const db = await getDb();
  return db.select().from(orders).where(and(eq(orders.userId, userId), eq(orders.status, "paid")));
}
