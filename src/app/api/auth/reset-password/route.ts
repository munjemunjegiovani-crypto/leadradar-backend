import { z } from "zod";
import { after } from "next/server";
import { eq, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db/client";
import { consumeToken } from "@/lib/auth/tokens";
import { hashPassword, newPassword } from "@/lib/auth/password";
import { destroyOtherSessions } from "@/lib/auth/session";
import { passwordChangedMessage, sendEmail } from "@/lib/email";
import { fail, json, sameOrigin } from "@/lib/http";
import { ipLimited } from "@/lib/rate-limit-ip";

const body = z.object({ token: z.string().min(10).max(200), password: newPassword });

export async function POST(req: Request) {
  if (!sameOrigin(req)) return fail("Bad origin", 403);
  if (ipLimited(req, "reset", 10, 15 * 60_000)) return fail("Too many attempts. Try again in a few minutes.", 429);
  const p = body.safeParse(await req.json().catch(() => null));
  if (!p.success) return fail(p.error?.issues.find((i) => i.path[0] === "password")?.message ?? "This link is not valid.");
  const userId = await consumeToken(p.data.token, "reset_password");
  if (!userId) return fail("This link has expired or was already used. Ask for a new one on the login page.", 400);
  const db = await getDb();
  const [u] = await db.update(schema.users).set({
    passwordHash: await hashPassword(p.data.password),
    // Opening the link proves they own the email.
    emailVerifiedAt: sql`coalesce(${schema.users.emailVerifiedAt}, now())`,
  }).where(eq(schema.users.id, userId)).returning({ email: schema.users.email });
  await destroyOtherSessions(userId, false);
  if (u) after(() => sendEmail(passwordChangedMessage(u.email)));
  return json({ ok: true });
}
