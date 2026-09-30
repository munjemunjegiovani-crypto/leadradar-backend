import { z } from "zod";
import bcrypt from "bcryptjs";
import { getDb, schema } from "@/lib/db/client";
import { createSession, isAdminEmail } from "@/lib/auth/session";
import { fail, json, sameOrigin } from "@/lib/http";
import { ipLimited } from "@/lib/rate-limit-ip";
import { syncPlanState } from "@/lib/credits/ledger";

const body = z.object({
  email: z.string().trim().toLowerCase().email().max(200),
  password: z.string().min(8).max(200),
  name: z.string().trim().max(80).optional(),
});

export async function POST(req: Request) {
  if (!sameOrigin(req)) return fail("Bad origin", 403);
  if (ipLimited(req, "signup", 10, 60 * 60_000)) return fail("Too many attempts. Try again later.", 429);
  const p = body.safeParse(await req.json().catch(() => null));
  if (!p.success) return fail("Enter a valid email and a password of at least 8 characters.");
  const db = await getDb();
  const passwordHash = await bcrypt.hash(p.data.password, 10);
  const inserted = await db.insert(schema.users).values({
    email: p.data.email, passwordHash, name: p.data.name || null, isAdmin: isAdminEmail(p.data.email),
  }).onConflictDoNothing({ target: schema.users.email }).returning({ id: schema.users.id });
  if (!inserted.length) return fail("An account with this email already exists. Try logging in.", 409);
  await syncPlanState(inserted[0].id);
  await createSession(inserted[0].id);
  return json({ ok: true });
}
