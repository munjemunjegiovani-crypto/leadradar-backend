import { z } from "zod";
import { fail, isResponse, json, requireVerifiedUser, sameOrigin } from "@/lib/http";
import { createOrder, quote } from "@/lib/billing/orders";
import { createPaymentLink, flutterwaveConfigured } from "@/lib/billing/flutterwave";
import { env, isProd } from "@/lib/env";
import { PACKS, PLANS } from "@/lib/plans";

const body = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("plan"), planId: z.enum(["starter", "pro", "agency"]), interval: z.enum(["month", "year"]), currency: z.enum(["USD", "XAF"]) }),
  z.object({ kind: z.literal("pack"), packId: z.string().max(20), currency: z.enum(["USD", "XAF"]) }),
]);

export async function POST(req: Request) {
  if (!sameOrigin(req)) return fail("Bad origin", 403);
  const user = await requireVerifiedUser();
  if (isResponse(user)) return user;
  const p = body.safeParse(await req.json().catch(() => null));
  if (!p.success) return fail("Invalid input");
  const item = p.data.kind === "plan"
    ? ({ kind: "plan", planId: p.data.planId, interval: p.data.interval } as const)
    : ({ kind: "pack", packId: p.data.packId } as const);
  const q = await quote(user, item, p.data.currency);
  if (!q) return fail("Unknown item", 404);

  const devMode = !flutterwaveConfigured() && env().ENABLE_DEV_PAYMENTS === "true" && !isProd();
  if (!flutterwaveConfigured() && !devMode) return fail("Payments aren't switched on yet. Please check back soon.", 503);

  const txRef = await createOrder(user.id, item, q);
  if (devMode) return json({ url: `/api/billing/dev-complete?tx_ref=${txRef}` });

  const title = item.kind === "plan"
    ? `${PLANS[item.planId].name} plan (${item.interval === "year" ? "12 months" : "30 days"})`
    : `${PACKS[item.packId].credits} credits`;
  try {
    const url = await createPaymentLink({
      txRef, amount: q.amount, currency: q.currency, email: user.email, name: user.name, title,
      redirectUrl: `${env().APP_URL}/api/billing/callback`,
    });
    return json({ url });
  } catch (e) {
    console.error("checkout failed", e);
    return fail("We couldn't start the payment. Please try again.", 502);
  }
}
