import { z } from "zod";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db/client";
import { fail, isResponse, json, rateLimited, recordUsage, requireVerifiedUser, sameOrigin, usageCount } from "@/lib/http";
import { generateMessage } from "@/lib/ai/message";
import { syncPlanState } from "@/lib/credits/ledger";
import { PLANS } from "@/lib/plans";

export const maxDuration = 30;

const body = z.object({
  businessId: z.string().uuid(),
  channel: z.enum(["email", "whatsapp", "dm", "call_script"]),
  tone: z.enum(["friendly", "professional", "direct"]).default("friendly"),
});

export async function POST(req: Request) {
  if (!sameOrigin(req)) return fail("Bad origin", 403);
  const user = await requireVerifiedUser();
  if (isResponse(user)) return user;
  const p = body.safeParse(await req.json().catch(() => null));
  if (!p.success) return fail("Invalid input");
  if (await rateLimited(user.id, "ai", 15, 60)) return fail("Slow down a little and try again in a minute.", 429);

  const { planId } = await syncPlanState(user.id);
  const plan = PLANS[planId];
  const monthStart = new Date(); monthStart.setUTCDate(1); monthStart.setUTCHours(0, 0, 0, 0);
  if ((await usageCount(user.id, "ai_message", monthStart)) >= plan.aiMessagesPerMonth) {
    return fail(`You've used all ${plan.aiMessagesPerMonth} AI messages this month on the ${plan.name} plan. Upgrade for more.`, 429);
  }

  const offer = user.myOffer?.trim();
  if (!offer) return fail("First tell us what you offer (Settings → “What I offer”) so the message can be written for you.", 422, { code: "no_offer" });

  const db = await getDb();
  const [b] = await db.select().from(schema.businesses).where(eq(schema.businesses.id, p.data.businessId));
  if (!b) return fail("Lead not found", 404);

  const draft = await generateMessage({
    channel: p.data.channel, tone: p.data.tone,
    sender: { name: user.senderName || user.name || "a local freelancer", offer },
    business: { name: b.name, category: b.category, city: b.city, reasons: b.scoreReasons ?? [] },
  });
  await recordUsage(user.id, "ai_message");
  await db.insert(schema.messages).values({
    userId: user.id, businessId: b.id, channel: p.data.channel, subject: draft.subject ?? null, body: draft.body,
  });
  return json({ draft });
}
