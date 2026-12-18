import { z } from "zod";
import { fail, isResponse, json, rateLimited, requireVerifiedUser, sameOrigin } from "@/lib/http";
import { revealContacts } from "@/lib/reveal";
import { balanceFor } from "@/lib/credits/ledger";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(req)) return fail("Bad origin", 403);
  const user = await requireVerifiedUser();
  if (isResponse(user)) return user;
  const { id } = await ctx.params;
  if (!z.string().uuid().safeParse(id).success) return fail("Not found", 404);
  if (await rateLimited(user.id, "reveal", 30, 60)) return fail("Slow down a little and try again in a minute.", 429);
  const r = await revealContacts(user.id, id);
  const credits = await balanceFor(user.id);
  if (r.ok) return json({ lead: r.lead, charged: r.charged, credits });
  const status = r.code === "no_contact" ? 200 : r.status;
  return json({ error: r.error, code: r.code, lead: r.lead ?? null, credits }, status);
}
