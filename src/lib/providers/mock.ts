import type { LeadProvider, RawBusiness } from "./types";

function rng(seed: string) {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) { h = Math.imul(h ^ seed.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

const FIRST = ["Golden", "Blue", "Royal", "Sunrise", "Urban", "Green", "Happy", "Grand", "Lucky", "Fresh", "Prime", "Elite", "Coastal", "Pearl", "Maple"];
const SECOND = ["Corner", "House", "Spot", "Place", "Kitchen", "Studio", "Hub", "Point", "Garden", "Palace", "Express", "Lounge"];

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** Deterministic fake data so development and tests never spend money. */
export const mockProvider: LeadProvider = {
  name: "mock",
  async search({ category, location, limit }) {
    const r = rng(`${category}|${location}`.toLowerCase());
    const out: RawBusiness[] = [];
    const n = Math.min(limit, 60);
    for (let i = 0; i < n; i++) {
      const name = `${FIRST[Math.floor(r() * FIRST.length)]} ${SECOND[Math.floor(r() * SECOND.length)]} ${category.split(" ")[0]}`.replace(/s$/i, "");
      const hasSite = r() > 0.45;
      const roll = r();
      out.push({
        placeId: `mock_${slug(category)}_${slug(location)}_${i}`,
        name: `${name} #${i + 1}`,
        category,
        address: `${Math.floor(r() * 300) + 1} Main Street, ${location}`,
        city: location.split(",")[0].trim(),
        country: location.split(",").pop()?.trim(),
        rating: Math.round((2.6 + r() * 2.3) * 10) / 10,
        reviewCount: Math.floor(Math.pow(r(), 2.2) * 400),
        website: hasSite ? `https://www.${slug(name)}-${i}.example` : undefined,
        websiteStatus: hasSite ? (roll < 0.25 ? "broken" : roll < 0.5 ? "not_mobile_friendly" : "ok") : "none",
        noHttps: hasSite && r() < 0.2,
        phone: r() > 0.1 ? `+1 555 01${String(Math.floor(r() * 100)).padStart(2, "0")}` : undefined,
        photoCount: Math.floor(r() * 40),
        socials: r() > 0.5 ? { facebook: `https://facebook.com/${slug(name)}-${i}` } : undefined,
        operational: r() > 0.05,
      });
    }
    return out;
  },
  async enrichContacts(b) {
    const r = rng(b.placeId);
    return r() > 0.5 && b.website
      ? { email: `hello@${new URL(b.website).hostname.replace(/^www\./, "")}` }
      : {};
  },
};
