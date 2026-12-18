import { describe, it, expect, vi, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db/client";

// A tiny cookie jar standing in for the browser, and captured emails instead of real sending.
const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (k: string) => (jar.has(k) ? { value: jar.get(k)! } : undefined),
    set: (k: string, v: string) => { jar.set(k, v); },
    delete: (k: string) => { jar.delete(k); },
  }),
}));
const sent: { to: string; subject: string; text: string }[] = [];
vi.mock("@/lib/email", async (orig) => ({
  ...(await orig<typeof import("@/lib/email")>()),
  sendEmail: async (m: { to: string; subject: string; text: string }) => { sent.push(m); return true; },
  emailConfigured: () => false,
}));
vi.mock("next/server", async (orig) => ({
  ...(await orig<typeof import("next/server")>()),
  after: (fn: () => unknown) => { void fn(); },
}));

import { POST as signup } from "./signup/route";
import { POST as login } from "./login/route";
import { POST as verify } from "./verify-email/route";
import { POST as resend } from "./resend-verification/route";
import { POST as forgot } from "./forgot-password/route";
import { POST as reset } from "./reset-password/route";
import { POST as change } from "./change-password/route";
import { POST as search } from "../searches/route";
import { getMe } from "@/lib/me";

let ip = 0;
const post = (body: unknown) => new Request("http://localhost/api/x", {
  method: "POST", body: JSON.stringify(body),
  headers: { "content-type": "application/json", "x-forwarded-for": `10.0.0.${++ip % 250}` },
});
const tokenOf = (link: string) => new URL(link).searchParams.get("token")!;
const flush = () => new Promise((r) => setTimeout(r, 0));

describe("accounts: verification and passwords", () => {
  beforeEach(() => { jar.clear(); sent.length = 0; });

  it("stores only a hash of the password", async () => {
    expect((await signup(post({ email: "hash@test.dev", password: "secret-pass-1" }))).status).toBe(200);
    const db = await getDb();
    const [u] = await db.select().from(schema.users).where(eq(schema.users.email, "hash@test.dev"));
    expect(u.passwordHash).not.toContain("secret-pass-1");
    expect(u.passwordHash.startsWith("$2")).toBe(true);
  });

  it("signs up unverified, blocks paid actions, then verifies with the emailed link (once)", async () => {
    const r = await signup(post({ email: "New@Test.dev", password: "password123" }));
    const j = await r.json();
    await flush();
    expect(j.devLink).toContain("/verify-email?token=");
    expect(sent[0].to).toBe("new@test.dev");
    expect(sent[0].text).toContain(j.devLink);
    expect((await getMe())!.emailVerified).toBe(false);

    const blocked = await search(post({ category: "restaurants", location: "Douala" }));
    expect(blocked.status).toBe(403);
    expect((await blocked.json()).code).toBe("email_unverified");

    expect((await verify(post({ token: tokenOf(j.devLink) }))).status).toBe(200);
    expect((await getMe())!.emailVerified).toBe(true);
    expect((await verify(post({ token: tokenOf(j.devLink) }))).status).toBe(400); // already used
    expect((await search(post({ category: "restaurants", location: "Douala" }))).status).not.toBe(403);
  });

  it("a resent link replaces the old one", async () => {
    const first = await (await signup(post({ email: "resend@test.dev", password: "password123" }))).json();
    const again = await (await resend(post({}))).json();
    expect(again.devLink).toBeTruthy();
    expect((await verify(post({ token: tokenOf(first.devLink) }))).status).toBe(400);
    expect((await verify(post({ token: tokenOf(again.devLink) }))).status).toBe(200);
  });

  it("rejects bad tokens and too-short or too-long passwords", async () => {
    expect((await verify(post({ token: "not-a-real-token-123" }))).status).toBe(400);
    expect((await signup(post({ email: "short@test.dev", password: "1234567" }))).status).toBe(400);
    expect((await signup(post({ email: "long@test.dev", password: "x".repeat(73) }))).status).toBe(400);
  });

  it("forgot password: same answer for unknown emails; reset works once and signs out everywhere", async () => {
    await signup(post({ email: "forgot@test.dev", password: "oldpassword1" }));
    const unknown = await (await forgot(post({ email: "nobody@test.dev" }))).json();
    jar.clear();
    const known = await (await forgot(post({ email: "forgot@test.dev" }))).json();
    expect(known.message).toBe(unknown.message);
    expect(unknown.devLink).toBeUndefined();
    expect(known.devLink).toContain("/reset-password?token=");

    const t = tokenOf(known.devLink);
    expect((await reset(post({ token: t, password: "short" }))).status).toBe(400);
    expect((await reset(post({ token: t, password: "newpassword1" }))).status).toBe(200);
    expect((await reset(post({ token: t, password: "another-pass1" }))).status).toBe(400); // used up

    const db = await getDb();
    const [u] = await db.select().from(schema.users).where(eq(schema.users.email, "forgot@test.dev"));
    expect(await db.select().from(schema.sessions).where(eq(schema.sessions.userId, u.id))).toHaveLength(0);
    expect(u.emailVerifiedAt).not.toBeNull();
    expect((await login(post({ email: "forgot@test.dev", password: "oldpassword1" }))).status).toBe(401);
    expect((await login(post({ email: "forgot@test.dev", password: "newpassword1" }))).status).toBe(200);
  });

  it("change password needs the current one, keeps this browser signed in, signs out others", async () => {
    await signup(post({ email: "change@test.dev", password: "firstpass1" }));
    const here = jar.get("lr_session")!;
    jar.clear();
    await login(post({ email: "change@test.dev", password: "firstpass1" })); // a second device
    jar.set("lr_session", here);

    expect((await change(post({ currentPassword: "wrong-pass", newPassword: "secondpass1" }))).status).toBe(400);
    expect((await change(post({ currentPassword: "firstpass1", newPassword: "firstpass1" }))).status).toBe(400);
    expect((await change(post({ currentPassword: "firstpass1", newPassword: "secondpass1" }))).status).toBe(200);
    await flush();
    expect(sent.some((m) => m.subject.includes("password was changed"))).toBe(true);

    const db = await getDb();
    const [u] = await db.select().from(schema.users).where(eq(schema.users.email, "change@test.dev"));
    expect(await db.select().from(schema.sessions).where(eq(schema.sessions.userId, u.id))).toHaveLength(1);
    expect(await getMe()).not.toBeNull();
    jar.clear();
    expect((await login(post({ email: "change@test.dev", password: "secondpass1" }))).status).toBe(200);
  });
});
