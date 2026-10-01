import { describe, it, expect, beforeAll } from "vitest";
import { getDb, schema } from "../db/client";
import { adminAdjustCredits, balanceFor, grantCredits, spendCredits, syncPlanState } from "./ledger";
import { createOrder, fulfillOrder, quote } from "../billing/orders";
import { eq } from "drizzle-orm";

async function newUser(email: string) {
  const db = await getDb();
  const [u] = await db.insert(schema.users).values({ email, passwordHash: "x" }).returning();
  return u;
}

describe("credit ledger", () => {
  beforeAll(async () => { await getDb(); });

  it("grants free monthly credits once per month", async () => {
    const u = await newUser("a@test.dev");
    await syncPlanState(u.id);
    await syncPlanState(u.id);
    expect(await balanceFor(u.id)).toBe(15);
  });

  it("rejects a spend when the balance is too low", async () => {
    const u = await newUser("b@test.dev");
    const r = await spendCredits({ userId: u.id, amount: 1, reason: "reveal", key: "k1" });
    expect(r).toEqual({ ok: false, reason: "insufficient" });
    expect(await balanceFor(u.id)).toBe(0);
  });

  it("is idempotent: the same key never charges twice", async () => {
    const u = await newUser("c@test.dev");
    const db = await getDb();
    await grantCredits(db, { userId: u.id, amount: 5, reason: "t", key: "g-c" });
    await grantCredits(db, { userId: u.id, amount: 5, reason: "t", key: "g-c" });
    const a = await spendCredits({ userId: u.id, amount: 1, reason: "reveal", key: "same" });
    const b = await spendCredits({ userId: u.id, amount: 1, reason: "reveal", key: "same" });
    expect(a).toEqual({ ok: true, alreadySpent: false });
    expect(b).toEqual({ ok: true, alreadySpent: true });
    expect(await balanceFor(u.id)).toBe(4);
  });

  it("only one of two simultaneous spends succeeds with one credit left", async () => {
    const u = await newUser("d@test.dev");
    const db = await getDb();
    await grantCredits(db, { userId: u.id, amount: 1, reason: "t", key: "g-d" });
    const [x, y] = await Promise.all([
      spendCredits({ userId: u.id, amount: 1, reason: "reveal", key: "r1" }),
      spendCredits({ userId: u.id, amount: 1, reason: "reveal", key: "r2" }),
    ]);
    expect([x.ok, y.ok].filter(Boolean)).toHaveLength(1);
    expect(await balanceFor(u.id)).toBe(0);
  });

  it("downgrades an expired paid plan to free", async () => {
    const u = await newUser("e@test.dev");
    const db = await getDb();
    await db.update(schema.users).set({ planId: "pro", planPeriodEnd: new Date(Date.now() - 1000) }).where(eq(schema.users.id, u.id));
    expect((await syncPlanState(u.id)).planId).toBe("free");
  });
});

describe("orders", () => {
  it("applies a paid plan exactly once even if fulfilled repeatedly", async () => {
    const u = await newUser("f@test.dev");
    const q = (await quote(u, { kind: "plan", planId: "starter", interval: "month" }, "USD"))!;
    expect(q.discounted).toBe(true);
    expect(q.amount).toBe(5.4); // $9 with the 40% founding discount
    const ref = await createOrder(u.id, { kind: "plan", planId: "starter", interval: "month" }, q);
    const results = await Promise.all([fulfillOrder(ref, "1"), fulfillOrder(ref, "1"), fulfillOrder(ref, "1")]);
    expect(results.filter((r) => r === "applied")).toHaveLength(1);
    expect(await balanceFor(u.id)).toBe(150);
    const db = await getDb();
    const [row] = await db.select().from(schema.users).where(eq(schema.users.id, u.id));
    expect(row.planId).toBe("starter");
    expect(row.founding).toBe(true);
    expect(row.planPeriodEnd!.getTime()).toBeGreaterThan(Date.now() + 29 * 864e5);
  });

  it("adds a credit pack once", async () => {
    const u = await newUser("g@test.dev");
    const q = (await quote(u, { kind: "pack", packId: "pack50" }, "USD"))!;
    const ref = await createOrder(u.id, { kind: "pack", packId: "pack50" }, q);
    await fulfillOrder(ref, "9"); await fulfillOrder(ref, "9");
    expect(await balanceFor(u.id)).toBe(50);
  });

  it("returns unknown for a made-up reference", async () => {
    expect(await fulfillOrder("nope", null)).toBe("unknown");
  });

  it("converts to XAF rounded up to 50", async () => {
    const u = await newUser("h@test.dev");
    const q = (await quote(u, { kind: "pack", packId: "pack50" }, "XAF"))!;
    expect(q.amount % 50).toBe(0);
    expect(q.amount).toBeGreaterThanOrEqual(5 * 600);
  });
});

describe("admin credit adjustments", () => {
  it("adds and removes credits through the ledger and never goes below zero", async () => {
    const u = await newUser("admin-adj@test.dev");
    expect(await adminAdjustCredits({ userId: u.id, amount: 10, adminId: "a1" })).toEqual({ ok: true, balance: 10 });
    expect(await adminAdjustCredits({ userId: u.id, amount: -4, adminId: "a1" })).toEqual({ ok: true, balance: 6 });
    expect(await adminAdjustCredits({ userId: u.id, amount: -7, adminId: "a1" })).toEqual({ ok: false, reason: "insufficient" });
    expect(await adminAdjustCredits({ userId: u.id, amount: 0, adminId: "a1" })).toEqual({ ok: false, reason: "invalid" });
    expect(await balanceFor(u.id)).toBe(6);
  });
});
