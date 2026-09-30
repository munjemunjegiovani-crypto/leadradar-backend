export const WEIGHTS = {
  noWebsite: 45,
  brokenWebsite: 40,
  notMobileOrSlow: 20,
  noHttps: 10,
  reviewsUnder10: 15,
  reviews10to30: 8,
  lowRating: 12,
  hasContact: 10,
  fewPhotos: 5,
} as const;

export const TIERS = { hot: 75, warm: 50 } as const;

export interface ScoreInput {
  website?: string | null;
  websiteStatus?: string | null; // none | ok | broken | not_mobile_friendly | slow
  noHttps?: boolean;
  rating?: number | null;
  reviewCount?: number | null;
  photoCount?: number | null;
  hasContact: boolean;
  operational: boolean;
}

export interface ScoreResult { score: number; reasons: string[] }

export function scoreLead(b: ScoreInput): ScoreResult {
  if (!b.operational) return { score: 0, reasons: ["Closed"] };
  let score = 0;
  const reasons: string[] = [];
  const hasSite = !!b.website && b.websiteStatus !== "none";

  if (!hasSite) {
    score += WEIGHTS.noWebsite;
    reasons.push("No website");
  } else if (b.websiteStatus === "broken") {
    score += WEIGHTS.brokenWebsite;
    reasons.push("Website not loading");
  } else {
    if (b.websiteStatus === "not_mobile_friendly") {
      score += WEIGHTS.notMobileOrSlow;
      reasons.push("Site not mobile-friendly");
    } else if (b.websiteStatus === "slow") {
      score += WEIGHTS.notMobileOrSlow;
      reasons.push("Very slow website");
    }
    if (b.noHttps) {
      score += WEIGHTS.noHttps;
      reasons.push("No HTTPS");
    }
  }

  const rc = b.reviewCount;
  if (rc != null) {
    if (rc < 10) { score += WEIGHTS.reviewsUnder10; reasons.push(`${rc} review${rc === 1 ? "" : "s"}`); }
    else if (rc <= 30) { score += WEIGHTS.reviews10to30; reasons.push(`${rc} reviews`); }
  }
  if (b.rating != null && b.rating > 0 && b.rating < 3.8) {
    score += WEIGHTS.lowRating;
    reasons.push(`Rating ${b.rating.toFixed(1)}`);
  }
  if (b.photoCount != null && b.photoCount < 5) score += WEIGHTS.fewPhotos;
  if (b.hasContact) score += WEIGHTS.hasContact;

  return { score: Math.min(100, score), reasons };
}

export function tierOf(score: number): "hot" | "warm" | "cool" {
  if (score >= TIERS.hot) return "hot";
  if (score >= TIERS.warm) return "warm";
  return "cool";
}
