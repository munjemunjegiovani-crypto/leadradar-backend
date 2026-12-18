import { z } from "zod";
import { after } from "next/server";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db/client";
import { fail, isResponse, json } from "@/lib/http";
import { auditAdmin, requireAdmin } from "@/lib/admin";
import { issueToken } from "@/lib/auth/tokens";
import { devLink } from "@/lib/auth/dev-link";
import { emailChecksOn, resetPasswordMessage, sendEmail, verifyEmailMessage } from "@/lib/email";

const body = z.object({ action: z.enum(["resend_verification", "mark_verified", "send_reset"]) });

/** Help a customer by hand: resend the confirmation email, confirm them yourself, or email a password reset link. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const admin = await requireAdmin(req);
  if (isResponse(admin)) return admin;
  const { id } = await ctx.params;
  if (!z.string().uuid().safeParse(id).success) return fail("Not found", 404);
  const p = body.safeParse(await req.json().catch(() => null));
  if (!p.success) return fail("Invalid input");
  const db = await getDb();
  const [u] = await db.select().from(schema.users).where(eq(schema.users.id, id));
  if (!u) return fail("Not found", 404);
  let link: string | undefined;
  if (p.data.action !== "mark_verified" && !emailChecksOn()) return fail("Email sending isn't set up yet (SMTP settings in Vercel). You can still mark the email as confirmed.", 503);

  if (p.data.action === "mark_verified") {
    if (!u.emailVerifiedAt) await db.update(schema.users).set({ emailVerifiedAt: new Date() }).where(eq(schema.users.id, id));
  } else if (p.data.action === "resend_verification") {
    if (u.emailVerifiedAt) return fail("This email is already confirmed.", 400);
    link = await issueToken(id, "verify_email");
    const l = link;
    after(() => sendEmail(verifyEmailMessage(u.email, l)));
  } else {
    if (u.frozen) return fail("This account is blocked. Unblock it first.", 400);
    link = await issueToken(id, "reset_password");
    const l = link;
    after(() => sendEmail(resetPasswordMessage(u.email, l)));
  }
  await auditAdmin(admin, p.data.action, { target: u.email, targetId: id });
  return json({ ok: true, devLink: link ? devLink(link) : undefined });
}
