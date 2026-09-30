import { z } from "zod";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db/client";
import { fail, isResponse, json, requireUser, sameOrigin } from "@/lib/http";

const body = z.object({
  name: z.string().trim().max(80).optional(),
  myOffer: z.string().trim().max(400).optional(),
  senderName: z.string().trim().max(80).optional(),
});

export async function PUT(req: Request) {
  if (!sameOrigin(req)) return fail("Bad origin", 403);
  const user = await requireUser();
  if (isResponse(user)) return user;
  const p = body.safeParse(await req.json().catch(() => null));
  if (!p.success) return fail("Invalid input");
  const db = await getDb();
  await db.update(schema.users).set({
    ...(p.data.name !== undefined && { name: p.data.name || null }),
    ...(p.data.myOffer !== undefined && { myOffer: p.data.myOffer || null }),
    ...(p.data.senderName !== undefined && { senderName: p.data.senderName || null }),
  }).where(eq(schema.users.id, user.id));
  return json({ ok: true });
}
