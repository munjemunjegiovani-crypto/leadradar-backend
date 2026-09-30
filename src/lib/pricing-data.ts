import { PACKS, PLANS, PAID_PLAN_IDS, FOUNDING_DISCOUNT } from "./plans";
import { foundingSlotsLeft, toCurrency } from "./billing/orders";

export interface PriceCell { USD: number; XAF: number; listUsd: number; listXAF: number }

export async function getPricing(user: { founding: boolean } | null) {
  const slots = await foundingSlotsLeft();
  const discounted = !!user?.founding || slots > 0;
  const f = discounted ? 1 - FOUNDING_DISCOUNT : 1;
  const cell = (usd: number, disc: boolean): PriceCell => {
    const v = disc ? usd * f : usd;
    return { USD: toCurrency(v, "USD"), XAF: toCurrency(v, "XAF"), listUsd: usd, listXAF: toCurrency(usd, "XAF") };
  };
  return {
    slots, discounted,
    plans: PAID_PLAN_IDS.map((id) => ({
      ...PLANS[id], month: cell(PLANS[id].monthlyUsd, true), year: cell(PLANS[id].annualUsd, true),
    })),
    packs: Object.values(PACKS).map((p) => ({ ...p, price: cell(p.usd, false) })),
  };
}
export type Pricing = Awaited<ReturnType<typeof getPricing>>;
