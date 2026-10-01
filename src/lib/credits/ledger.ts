import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { getDb, schema, type DB, type Tx } from "../db/client";
import { PLANS, type PlanId } from "../plans";

const { creditLedger, users } = schema;
type Q = DB | Tx;

export async function getBalance(q: Q, userId: string): Promise<number> {
  const [row] = await q
    .select({ total: sql<number>`coalesce(sum(${creditLedger.delta}), 0)::int` })
    .from(creditLedger)
    .where(eq(creditLedger.userId, userId));
  return row?.total ?? 0;
}

interface GrantInput {
  userId: string;
  amount: number;
  reason: string;
  key: string;
  refType?: string;
  refId?: string;
}

/** Idempotent: a repeated key inserts nothing. Returns true when credits were added. */
export async function grantCredits(q: Q, input: GrantInput): Promise<boolean> {
  const rows = await q
    .insert(creditLedger)
    .values({
      userId: input.userId, delta: input.amount, reason: input.reason,
      refType: input.refType, refId: input.refId, idempotencyKey: input.key,
    })
    .onConflictDoNothing({ target: creditLedger.idempotencyKey })
    .returning({ id: creditLedger.id });
  return rows.length > 0;
}

export type SpendResult = { ok: true; alreadySpent: boolean } | { ok: false; reason: "insufficient" };

/**
 * Spends credits inside a transaction that locks the user row first, so two
 * simultaneous spends can never both pass the balance check.
 */
export async function spendCredits(
  input: { userId: string; amount: number; reason: string; key: string; refType?: string; refId?: string },
): Promise<SpendResult> {
  const db = await getDb();
  return db.transaction(async (tx) => {
    await tx.execute(sql`select id from ${users} where ${users.id} = ${input.userId} for update`);
    const [existing] = await tx
      .select({ id: creditLedger.id })
      .from(creditLedger)
      .where(eq(creditLedger.idempotencyKey, input.key));
    if (existing) return { ok: true, alreadySpent: true } as const;
    const balance = await getBalance(tx, input.userId);
    if (balance < input.amount) return { ok: false, reason: "insufficient" } as const;
    await tx.insert(creditLedger).values({
      userId: input.userId, delta: -input.amount, reason: input.reason,
      refType: input.refType, refId: input.refId, idempotencyKey: input.key,
    });
    return { ok: true, alreadySpent: false } as const;
  });
}

const monthKey = (d = new Date()) => d.toISOString().slice(0, 7);

/**
 * Resolves the user's effective plan: downgrades expired paid plans to free and
 * grants the free monthly credits once per calendar month.
 */
export async function syncPlanState(userId: string): Promise<{ planId: PlanId; periodEnd: Date | null }> {
  const db = await getDb();
  return db.transaction(async (tx) => {
    const [u] = await tx.select().from(users).where(eq(users.id, userId)).for("update");
    if (!u) throw new Error("User not found");
    let planId = u.planId as PlanId;
    if (planId !== "free" && (!u.planPeriodEnd || u.planPeriodEnd < new Date())) {
      await tx.update(users).set({ planId: "free", planPeriodEnd: null }).where(eq(users.id, userId));
      planId = "free";
    }
    if (planId === "free") {
      await grantCredits(tx, {
        userId, amount: PLANS.free.credits, reason: "monthly_free_grant", key: `free:${userId}:${monthKey()}`,
      });
    }
    if (planId !== "free" && u.planInterval === "year") {
      await grantCredits(tx, {
        userId, amount: PLANS[planId].credits, reason: "annual_monthly_grant", key: `annual:${userId}:${monthKey()}`,
      });
    }
    return { planId, periodEnd: planId === "free" ? null : u.planPeriodEnd };
  });
}

export async function balanceFor(userId: string): Promise<number> {
  const db = await getDb();
  return getBalance(db, userId);
}

export async function hasSpent(userId: string, key: string): Promise<boolean> {
  const db = await getDb();
  const [r] = await db.select({ id: creditLedger.id }).from(creditLedger)
    .where(and(eq(creditLedger.userId, userId), eq(creditLedger.idempotencyKey, key)));
  return !!r;
}

/**
 * Admin credit change. Goes through the same ledger as everything else (append-only, own idempotency key),
 * so it shows up in the user's history. A deduction can never push the balance below zero.
 */
export async function adminAdjustCredits(
  input: { userId: string; amount: number; adminId: string },
): Promise<{ ok: true; balance: number } | { ok: false; reason: "insufficient" | "invalid" }> {
  if (!Number.isInteger(input.amount) || input.amount === 0) return { ok: false, reason: "invalid" };
  const key = `admin:${randomUUID()}`;
  if (input.amount > 0) {
    const db = await getDb();
    await grantCredits(db, { userId: input.userId, amount: input.amount, reason: "admin_grant", key, refType: "admin", refId: input.adminId });
  } else {
    const r = await spendCredits({ userId: input.userId, amount: -input.amount, reason: "admin_deduct", key, refType: "admin", refId: input.adminId });
    if (!r.ok) return { ok: false, reason: "insufficient" };
  }
  return { ok: true, balance: await balanceFor(input.userId) };
}
