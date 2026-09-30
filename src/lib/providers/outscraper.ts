import type { LeadProvider, RawBusiness, Contacts } from "./types";
import { env } from "../env";

/**
 * NOTE: field names below follow Outscraper's documented Google Maps output, but they
 * were written without a live API key. Run one real search and compare (see README).
 * Every field is read defensively so a renamed field degrades to "missing", not a crash.
 */
const BASE = "https://api.app.outscraper.com";

type Row = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

function headers() {
  const key = env().OUTSCRAPER_API_KEY;
  if (!key) throw new Error("OUTSCRAPER_API_KEY is not set");
  return { "X-API-KEY": key };
}

async function getJson(url: string, timeoutMs = 55_000): Promise<unknown> {
  const res = await fetch(url, { headers: headers(), signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`Outscraper responded ${res.status}`);
  return res.json();
}

async function pollResult(resultsLocation: string): Promise<unknown> {
  for (let i = 0; i < 25; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    const j = (await getJson(resultsLocation)) as { status?: string; data?: unknown };
    if (j.status === "Success") return j;
    if (j.status === "Error") throw new Error("Outscraper job failed");
  }
  throw new Error("Outscraper job timed out");
}

function flatten(data: unknown): Row[] {
  if (!Array.isArray(data)) return [];
  return data.flatMap((x) => (Array.isArray(x) ? (x as Row[]) : [x as Row])).filter((x) => x && typeof x === "object");
}

function firstEmail(row: Row): string | undefined {
  for (const k of ["email_1", "email", "emails"]) {
    const v = row[k];
    if (typeof v === "string" && v.includes("@")) return v;
    if (Array.isArray(v)) {
      const f = v.find((e) => typeof e === "string" && e.includes("@") ) as string | undefined;
      if (f) return f;
    }
  }
  return undefined;
}

function toBusiness(r: Row): RawBusiness | null {
  const placeId = str(r.place_id) ?? str(r.google_id);
  const name = str(r.name);
  if (!placeId || !name) return null;
  const website = str(r.site) ?? str(r.website);
  const socials: Record<string, string> = {};
  for (const k of ["facebook", "instagram", "linkedin", "twitter", "whatsapp", "youtube"]) {
    const v = str(r[k]); if (v) socials[k] = v;
  }
  const status = str(r.business_status);
  return {
    placeId, name,
    category: str(r.type) ?? str(r.category),
    address: str(r.full_address) ?? str(r.address),
    city: str(r.city), country: str(r.country),
    latitude: num(r.latitude), longitude: num(r.longitude),
    rating: num(r.rating), reviewCount: num(r.reviews),
    website, websiteStatus: website ? undefined : "none",
    phone: str(r.phone), email: firstEmail(r), socials,
    photoCount: num(r.photos_count),
    operational: !status || status.toUpperCase() === "OPERATIONAL",
  };
}

export const outscraperProvider: LeadProvider = {
  name: "outscraper",
  async search({ category, location, limit }) {
    const q = encodeURIComponent(`${category}, ${location}`);
    const url = `${BASE}/maps/search-v3?query=${q}&limit=${limit}&async=false&dropDuplicates=true&language=en`;
    let j = (await getJson(url)) as { status?: string; results_location?: string; data?: unknown };
    if (j.status === "Pending" && j.results_location) j = (await pollResult(j.results_location)) as typeof j;
    return flatten(j.data).map(toBusiness).filter((b): b is RawBusiness => !!b);
  },
  async enrichContacts(b): Promise<Contacts> {
    if (!b.website) return {};
    try {
      const domain = new URL(b.website).hostname.replace(/^www\./, "");
      const j = (await getJson(`${BASE}/emails-and-contacts?query=${encodeURIComponent(domain)}&async=false`, 40_000)) as { data?: unknown };
      const row = flatten(j.data)[0] ?? {};
      const email = firstEmail(row);
      const socials: Record<string, string> = {};
      for (const k of ["facebook", "instagram", "linkedin", "twitter", "whatsapp"]) {
        const v = str(row[k]); if (v) socials[k] = v;
      }
      const phone = Array.isArray(row.phones) ? str((row.phones as unknown[])[0]) : str(row.phone);
      return { email, phone, socials };
    } catch {
      return {}; // enrichment is best-effort: "not found" must never fail an unlock
    }
  },
};
