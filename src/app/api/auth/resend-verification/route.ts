import { after } from "next/server";
import { issueToken } from "@/lib/auth/tokens";
import { sendEmail, verifyEmailMessage } from "@/lib/email";
import { devLink } from "@/lib/auth/dev-link";
import { fail, isResponse, json, rateLimited, requireUser, sameOrigin } from "@/lib/http";

export async function POST(req: Request) {
  if (!sameOrigin(req)) return fail("Bad origin", 403);
  const user = await requireUser();
  if (isResponse(user)) return user;
  if (user.emailVerifiedAt) return json({ ok: true, alreadyVerified: true });
  if (await rateLimited(user.id, "resend-verification", 3, 3600)) return fail("We've sent a few emails already. Check your spam folder, or try again in an hour.", 429);
  const link = await issueToken(user.id, "verify_email");
  after(() => sendEmail(verifyEmailMessage(user.email, link)));
  return json({ ok: true, devLink: devLink(link) });
}
