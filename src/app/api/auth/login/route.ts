import { z } from "zod";
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db/client";
import { createSession } from "@/lib/auth/session";
import { fail, json, sameOrigin } from "@/lib/http";
import { ipLimited, keyLimited } from "@/lib/rate-limit-ip";

const body = z.object({ email: z.string().trim().toLowerCase().email(), password: z.string().min(1).max(200) });
// Compared against when the email is unknown so response time doesn't reveal which emails exist.
const DUMMY = "$2b$10$CwTycUXWue0Thq9StjUM0uJ8.jU7cFZz8Xk5Q0q7cQ1p9m5yVYJ3S";

export async function POST(req: Request) {
  if (!sameOrigin(req)) return fail("Bad origin", 403);
  if (ipLimited(req, "login", 15, 15 * 60_000)) return fail("Too many attempts. Try again in a few minutes.", 429);
  const p = body.safeParse(await req.json().catch(() => null));
  if (!p.success) return fail("Enter your email and password.");
  if (keyLimited(`login-email:${p.data.email}`, 10, 15 * 60_000)) return fail("Too many attempts. Try again in a few minutes.", 429);
  const db = await getDb();
  const [u] = await db.select().from(schema.users).where(eq(schema.users.email, p.data.email));
  const ok = await bcrypt.compare(p.data.password, u?.passwordHash ?? DUMMY);
  if (!u || !ok || u.frozen) return fail("Incorrect email or password.", 401);
  await createSession(u.id);
  return json({ ok: true });
}
