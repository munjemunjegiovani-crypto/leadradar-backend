import { z } from "zod";
import { fail, isResponse, json, requireUser } from "@/lib/http";
import { getFeed } from "@/lib/search";

const uuid = z.string().uuid();

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (isResponse(user)) return user;
  const { id } = await ctx.params;
  if (!uuid.safeParse(id).success) return fail("Not found", 404);
  const u = new URL(req.url);
  const cursor = Math.max(0, Number(u.searchParams.get("cursor") ?? 0) || 0);
  const feed = await getFeed(user.id, id, cursor, 20, {
    noWebsite: u.searchParams.get("noWebsite") === "1",
    lowReviews: u.searchParams.get("lowReviews") === "1",
    hasPhone: u.searchParams.get("hasPhone") === "1",
  });
  return feed ? json(feed) : fail("Not found", 404);
}
