import { describe, it, expect, vi, beforeEach } from "vitest";
import { getDb, schema } from "@/lib/db/client";
import { eq } from "drizzle-orm";

// The admin gate reads the signed-in user from the session cookie; tests supply the user directly.
let current: typeof schema.users.$inferSelect | null = null;
vi.mock("@/lib/auth/session", () => ({
  getUser: async () => current,
  isAdminEmail: (e: string) => e.toLowerCase() === "boss@test.dev",
}));

import { GET as stats } from "./stats/route";
import { GET as usersList } from "./users/route";
import { POST as credits } from "./users/[id]/credits/route";
import { POST as plan } from "./users/[id]/plan/route";
import { POST as freeze } from "./users/[id]/freeze/route";

async function mk(email: string) {
  const db = await getDb();
  const [u] = await db.insert(schema.users).values({ email, passwordHash: "x" }).returning();
  return u;
}
const post = (body: unknown) => new Request("http://localhost/api/admin/x", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

describe("admin API", () => {
  beforeEach(() => { current = null; });

  it("hides the admin area from signed-out visitors and ordinary users", async () => {
    expect((await stats(new Request("http://localhost/api/admin/stats"))).status).toBe(404);
    current = await mk("plain@test.dev");
    expect((await stats(new Request("http://localhost/api/admin/stats"))).status).toBe(404);
    expect((await credits(post({ amount: 5 }), ctx(current.id))).status).toBe(404);
  });

  it("lets an admin see stats and users", async () => {
    current = await mk("boss@test.dev");
    const r = await stats(new Request("http://localhost/api/admin/stats"));
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j.totals.users).toBeGreaterThan(0);
    expect(j.signups).toHaveLength(14);
    const list = await (await usersList(new Request("http://localhost/api/admin/users?q=boss"))).json();
    expect(list.users[0].email).toBe("boss@test.dev");
    expect(list.users[0].isAdmin).toBe(true);
    const all = await (await usersList(new Request("http://localhost/api/admin/users"))).json();
    expect(all.users.every((u: { credits: number }) => typeof u.credits === "number")).toBe(true);
  });

  it("adjusts credits, sets plans, and blocks users; the admin cannot be blocked", async () => {
    const admin = await mk("boss2@test.dev");
    current = { ...admin, email: "boss@test.dev" };
    const target = await mk("target@test.dev");

    const c = await credits(post({ amount: 25, note: "welcome" }), ctx(target.id));
    expect((await c.json()).credits).toBe(25);
    const seen = await (await usersList(new Request("http://localhost/api/admin/users?q=target@test.dev"))).json();
    expect(seen.users[0].credits).toBe(25);
    const bad = await credits(post({ amount: -26 }), ctx(target.id));
    expect(bad.status).toBe(400);

    const p = await plan(post({ planId: "pro", days: 10, grantPlanCredits: true }), ctx(target.id));
    expect(p.status).toBe(200);
    const db = await getDb();
    const [row] = await db.select().from(schema.users).where(eq(schema.users.id, target.id));
    expect(row.planId).toBe("pro");

    expect((await freeze(post({ frozen: true }), ctx(target.id))).status).toBe(200);
    const [after] = await db.select().from(schema.users).where(eq(schema.users.id, target.id));
    expect(after.frozen).toBe(true);
    expect((await freeze(post({ frozen: true }), ctx(admin.id))).status).toBe(400);

    const log = await db.select().from(schema.webhookEvents).where(eq(schema.webhookEvents.provider, "admin"));
    expect(log.map((l) => l.type)).toEqual(expect.arrayContaining(["credits", "plan", "block"]));
  });
});
