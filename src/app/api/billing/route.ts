import { isResponse, json, requireUser } from "@/lib/http";
import { ordersForUser } from "@/lib/billing/orders";
import { getPricing } from "@/lib/pricing-data";

export async function GET() {
  const user = await requireUser();
  if (isResponse(user)) return user;
  const [orders, pricing] = await Promise.all([ordersForUser(user.id), getPricing(user)]);
  return json({
    packs: pricing.packs,
    orders: orders
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .map((o) => ({ txRef: o.txRef, kind: o.kind, planId: o.planId, packId: o.packId, interval: o.interval, amount: o.amount, currency: o.currency, createdAt: o.createdAt })),
  });
}
