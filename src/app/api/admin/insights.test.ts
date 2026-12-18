import { describe, it, expect, vi, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db/client";

let current: typeof schema.users.$inferSelect | null = null;
vi.mock("@/lib/auth/session", () => ({
  getUser: async () => current,
  isAdminEmail: (e: string) => e.toLowerCase() === "boss@test.dev",
}));
const sent: { to: string; subject: string }[] = [];
vi.mock("@/lib/email", async (orig) => ({
  ...(await orig<typeof import("@/lib/email")>()),
  sendEmail: async (m: { to: string; subject: string }) => { sent.push(m); return true; },
  emailConfigured: () => false,
}));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: (fn: () => unknown) => { void fn(); } }));

import { GET as insights } from "./insights/route";
import { POST as emailAction } from "./users/[id]/email/route";

async function mk(email: string, extra: Partial<typeof schema.users.$inferInsert> = {}) {
  const db = await getDb();
  const [u] = await db.insert(schema.users).values({ email, passwordHash: "x", ...extra }).returning();
  return u;
}
const post = (body: unknown) => new Request("http://localhost/api/admin/x", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const flush = () => new Promise((r) => setTimeout(r, 0));

describe("admin insights", () => {
  beforeEach(() => { current = null; sent.length = 0; });

  it("is hidden from non-admins", async () => {
    expect((await insights(new Request("http://localhost/api/admin/insights"))).status).toBe(404);
    current = await mk("someone@test.dev");
    expect((await insights(new Request("http://localhost/api/admin/insights"))).status).toBe(404);
  });

  it("adds up money in FCFA, ad sign-ups, costs and top searches", async () => {
    const db = await getDb();
    current = await mk("boss@test.dev", { emailVerifiedAt: new Date() });
    const fromAd = await mk("ad1@test.dev", { emailVerifiedAt: new Date(), signupSource: { source: "facebook", campaign: "launch", content: "video-a" } });
    await mk("ad2@test.dev", { signupSource: { source: "facebook", campaign: "launch", content: "video-a" } });
    await mk("fb@test.dev", { signupSource: { fbclid: true } });
    await db.insert(schema.orders).values([
      { txRef: "t1", userId: fromAd.id, kind: "plan", planId: "starter", amount: "5.40", currency: "USD", status: "paid" },
      { txRef: "t2", userId: fromAd.id, kind: "pack", packId: "pack50", amount: "3000", currency: "XAF", status: "paid" },
      { txRef: "t3", userId: fromAd.id, kind: "plan", planId: "pro", amount: "14.40", currency: "USD", status: "failed" },
    ]);
    await db.insert(schema.searches).values([
      { userId: fromAd.id, category: "Restaurants", location: "Douala", cacheKey: "a", status: "done" },
      { userId: fromAd.id, category: "restaurants ", location: "Buea", cacheKey: "b", status: "done" },
      { userId: fromAd.id, category: "salons", location: "Douala", cacheKey: "c", status: "done" },
    ]);
    await db.insert(schema.usageEvents).values([
      { userId: fromAd.id, kind: "scraper_records", units: 120 }, { userId: fromAd.id, kind: "ai_message", units: 1 },
    ]);

    const j = await (await insights(new Request("http://localhost/api/admin/insights"))).json();
    expect(j.money.totalXaf).toBe(Math.round(5.4 * 600) + 3000); // failed orders don't count
    expect(j.money.investmentXaf).toBe(50000);
    expect(j.money.byDay).toHaveLength(30);
    expect(j.money.byPlan.map((p: { name: string }) => p.name).sort()).toEqual(["Credit pack (pack50)", "starter"]);
    const ad = j.bySource.find((r: { ad: string }) => r.ad === "video-a");
    expect(ad).toMatchObject({ source: "facebook", campaign: "launch", signups: 2, verified: 1, paid: 1 });
    expect(j.bySource.find((r: { source: string; ad: string }) => r.source === "facebook" && r.ad === "").signups).toBe(1);
    expect(j.funnel.paid).toBe(1);
    expect(j.costs.scraperToday).toBe(120);
    expect(j.costs.scraperCap).toBe(200);
    expect(j.costs.aiToday).toBe(1);
    expect(j.topCategories[0]).toEqual({ name: "restaurants", n: 2 });
    expect(j.topLocations[0]).toEqual({ name: "douala", n: 2 });
  });

  it("lets an admin resend confirmation, confirm by hand, and send a reset link", async () => {
    current = await mk("boss@test.dev2", {});
    current = { ...current, email: "boss@test.dev" };
    const db = await getDb();
    const u = await mk("helpme@test.dev");

    const r1 = await (await emailAction(post({ action: "resend_verification" }), ctx(u.id))).json();
    await flush();
    expect(r1.devLink).toContain("/verify-email?token=");
    expect(sent[0]).toMatchObject({ to: "helpme@test.dev" });

    expect((await emailAction(post({ action: "mark_verified" }), ctx(u.id))).status).toBe(200);
    const [after1] = await db.select().from(schema.users).where(eq(schema.users.id, u.id));
    expect(after1.emailVerifiedAt).not.toBeNull();
    expect((await emailAction(post({ action: "resend_verification" }), ctx(u.id))).status).toBe(400);

    const r3 = await (await emailAction(post({ action: "send_reset" }), ctx(u.id))).json();
    expect(r3.devLink).toContain("/reset-password?token=");
    const log = await db.select().from(schema.webhookEvents).where(eq(schema.webhookEvents.provider, "admin"));
    expect(log.map((l) => l.type)).toEqual(expect.arrayContaining(["resend_verification", "mark_verified", "send_reset"]));

    current = await mk("notboss@test.dev");
    expect((await emailAction(post({ action: "send_reset" }), ctx(u.id))).status).toBe(404);
  });
});
