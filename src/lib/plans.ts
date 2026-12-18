export type PlanId = "free" | "starter" | "pro" | "agency";

export interface Plan {
  id: PlanId;
  name: string;
  monthlyUsd: number;
  annualUsd: number;
  credits: number;
  searchesPerDay: number;
  resultsPerSearch: number;
  aiMessagesPerMonth: number;
  audit: boolean;
  csvExport: boolean;
  seats: number;
}

export const PLANS: Record<PlanId, Plan> = {
  free: { id: "free", name: "Free", monthlyUsd: 0, annualUsd: 0, credits: 15, searchesPerDay: 1, resultsPerSearch: 20, aiMessagesPerMonth: 5, audit: false, csvExport: false, seats: 1 },
  starter: { id: "starter", name: "Starter", monthlyUsd: 9, annualUsd: 90, credits: 150, searchesPerDay: 20, resultsPerSearch: 50, aiMessagesPerMonth: 50, audit: false, csvExport: true, seats: 1 },
  pro: { id: "pro", name: "Pro", monthlyUsd: 24, annualUsd: 240, credits: 500, searchesPerDay: 60, resultsPerSearch: 100, aiMessagesPerMonth: 200, audit: true, csvExport: true, seats: 1 },
  agency: { id: "agency", name: "Agency", monthlyUsd: 59, annualUsd: 590, credits: 1500, searchesPerDay: 150, resultsPerSearch: 200, aiMessagesPerMonth: 1000, audit: true, csvExport: true, seats: 3 },
};

export const PAID_PLAN_IDS: PlanId[] = ["starter", "pro", "agency"];

export interface Pack { id: string; credits: number; usd: number }
export const PACKS: Record<string, Pack> = {
  pack50: { id: "pack50", credits: 50, usd: 5 },
  pack200: { id: "pack200", credits: 200, usd: 15 },
  pack600: { id: "pack600", credits: 600, usd: 39 },
};

/** Founding-member discount: 40% off, applied to plan checkouts while enabled. */
export const FOUNDING_DISCOUNT = 0.4;

export function isPlanId(v: unknown): v is PlanId {
  return typeof v === "string" && v in PLANS;
}
