import { z } from "zod";
import { after } from "next/server";
import { getDb, schema } from "@/lib/db/client";
import { createSession, isAdminEmail } from "@/lib/auth/session";
import { hashPassword, newPassword } from "@/lib/auth/password";
import { issueToken } from "@/lib/auth/tokens";
import { sendEmail, verifyEmailMessage } from "@/lib/email";
import { devLink } from "@/lib/auth/dev-link";
import { fail, json, sameOrigin } from "@/lib/http";
import { ipLimited } from "@/lib/rate-limit-ip";
import { syncPlanState } from "@/lib/credits/ledger";

const body = z.object({
  email: z.string().trim().toLowerCase().email().max(200),
  password: newPassword,
  name: z.string().trim().max(80).optional(),
  source: z.object({
    source: z.string().trim().max(100).optional(), medium: z.string().trim().max(100).optional(),
    campaign: z.string().trim().max(150).optional(), content: z.string().trim().max(150).optional(),
    fbclid: z.boolean().optional(),
  }).optional().catch(undefined),
});

export async function POST(req: Request) {
  if (!sameOrigin(req)) return fail("Bad origin", 403);
  if (ipLimited(req, "signup", 10, 60 * 60_000)) return fail("Too many attempts. Try again later.", 429);
  const p = body.safeParse(await req.json().catch(() => null));
  if (!p.success) return fail("Enter a valid email and a password of 8 to 72 characters.");
  const db = await getDb();
  const passwordHash = await hashPassword(p.data.password);
  const inserted = await db.insert(schema.users).values({
    email: p.data.email, passwordHash, name: p.data.name || null, isAdmin: isAdminEmail(p.data.email),
    signupSource: p.data.source && Object.values(p.data.source).some(Boolean) ? p.data.source : null,
  }).onConflictDoNothing({ target: schema.users.email }).returning({ id: schema.users.id });
  if (!inserted.length) return fail("An account with this email already exists. Try logging in.", 409);
  await syncPlanState(inserted[0].id);
  await createSession(inserted[0].id);
  const link = await issueToken(inserted[0].id, "verify_email");
  after(() => sendEmail(verifyEmailMessage(p.data.email, link)));
  return json({ ok: true, devLink: devLink(link) });
}
