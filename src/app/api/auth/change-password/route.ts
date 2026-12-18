import { z } from "zod";
import { after } from "next/server";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db/client";
import { checkPassword, hashPassword, newPassword } from "@/lib/auth/password";
import { destroyOtherSessions } from "@/lib/auth/session";
import { passwordChangedMessage, sendEmail } from "@/lib/email";
import { fail, isResponse, json, rateLimited, requireUser, sameOrigin } from "@/lib/http";

const body = z.object({ currentPassword: z.string().min(1).max(200), newPassword });

export async function POST(req: Request) {
  if (!sameOrigin(req)) return fail("Bad origin", 403);
  const user = await requireUser();
  if (isResponse(user)) return user;
  if (await rateLimited(user.id, "change-password", 5, 15 * 60)) return fail("Too many attempts. Try again in a few minutes.", 429);
  const p = body.safeParse(await req.json().catch(() => null));
  if (!p.success) return fail(p.error?.issues.find((i) => i.path[0] === "newPassword")?.message ?? "Enter your current password and a new one.");
  if (!(await checkPassword(p.data.currentPassword, user.passwordHash))) return fail("Your current password is not correct.", 400);
  if (p.data.currentPassword === p.data.newPassword) return fail("Choose a password that is different from your current one.");
  const db = await getDb();
  await db.update(schema.users).set({ passwordHash: await hashPassword(p.data.newPassword) }).where(eq(schema.users.id, user.id));
  await destroyOtherSessions(user.id, true);
  after(() => sendEmail(passwordChangedMessage(user.email)));
  return json({ ok: true });
}
