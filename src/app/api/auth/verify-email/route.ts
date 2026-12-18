import { z } from "zod";
import { and, eq, isNull } from "drizzle-orm";
import { getDb, schema } from "@/lib/db/client";
import { consumeToken } from "@/lib/auth/tokens";
import { fail, json, sameOrigin } from "@/lib/http";
import { ipLimited } from "@/lib/rate-limit-ip";

const body = z.object({ token: z.string().min(10).max(200) });

export async function POST(req: Request) {
  if (!sameOrigin(req)) return fail("Bad origin", 403);
  if (ipLimited(req, "verify-email", 20, 15 * 60_000)) return fail("Too many attempts. Try again in a few minutes.", 429);
  const p = body.safeParse(await req.json().catch(() => null));
  if (!p.success) return fail("This link is not valid.");
  const userId = await consumeToken(p.data.token, "verify_email");
  if (!userId) return fail("This link has expired or was already used. Log in and ask for a new one.", 400);
  const db = await getDb();
  await db.update(schema.users).set({ emailVerifiedAt: new Date() })
    .where(and(eq(schema.users.id, userId), isNull(schema.users.emailVerifiedAt)));
  return json({ ok: true });
}
