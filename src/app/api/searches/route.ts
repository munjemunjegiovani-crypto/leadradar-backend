import { z } from "zod";
import { after } from "next/server";
import { fail, isResponse, json, rateLimited, requireVerifiedUser, sameOrigin } from "@/lib/http";
import { startSearch, runSearch } from "@/lib/search";
import { syncPlanState } from "@/lib/credits/ledger";

export const maxDuration = 60;

const body = z.object({
  category: z.string().trim().min(2).max(80),
  location: z.string().trim().min(2).max(100),
});

export async function POST(req: Request) {
  if (!sameOrigin(req)) return fail("Bad origin", 403);
  const user = await requireVerifiedUser();
  if (isResponse(user)) return user;
  const p = body.safeParse(await req.json().catch(() => null));
  if (!p.success) return fail("Enter a business type (e.g. restaurants) and a location (e.g. Toronto, Canada).");
  if (await rateLimited(user.id, "search", 10, 60)) return fail("Slow down a little and try again in a minute.", 429);
  const { planId } = await syncPlanState(user.id);
  const r = await startSearch(user.id, planId, p.data.category, p.data.location);
  if (!r.ok) return fail(r.error, r.status);
  if (r.needsJob) after(() => runSearch(r.searchId));
  return json({ searchId: r.searchId, cached: r.cached });
}
