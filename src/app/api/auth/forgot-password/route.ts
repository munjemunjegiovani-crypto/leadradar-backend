import { z } from "zod";
import { after } from "next/server";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db/client";
import { issueToken } from "@/lib/auth/tokens";
import { emailChecksOn, resetPasswordMessage, sendEmail } from "@/lib/email";
import { devLink } from "@/lib/auth/dev-link";
import { fail, json, sameOrigin } from "@/lib/http";
import { ipLimited, keyLimited } from "@/lib/rate-limit-ip";

const body = z.object({ email: z.string().trim().toLowerCase().email().max(200) });
const DONE = "If an account exists for that email, we've sent a link to reset the password. Check your inbox and spam folder.";

export async function POST(req: Request) {
  if (!sameOrigin(req)) return fail("Bad origin", 403);
  if (ipLimited(req, "forgot", 5, 15 * 60_000)) return fail("Too many attempts. Try again in a few minutes.", 429);
  if (!emailChecksOn()) return fail("Password reset by email isn't available yet. Please contact LeadRadar support for help.", 503);
  const p = body.safeParse(await req.json().catch(() => null));
  if (!p.success) return fail("Enter a valid email address.");
  // Same answer whether or not the account exists, so this can't be used to find out who has an account.
  if (keyLimited(`forgot-email:${p.data.email}`, 3, 60 * 60_000)) return json({ ok: true, message: DONE });
  const db = await getDb();
  const [u] = await db.select().from(schema.users).where(eq(schema.users.email, p.data.email));
  if (!u || u.frozen) return json({ ok: true, message: DONE });
  const link = await issueToken(u.id, "reset_password");
  after(() => sendEmail(resetPasswordMessage(u.email, link)));
  return json({ ok: true, message: DONE, devLink: devLink(link) });
}
