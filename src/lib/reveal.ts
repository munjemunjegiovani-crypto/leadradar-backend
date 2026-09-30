import { and, eq } from "drizzle-orm";
import { getDb, schema } from "./db/client";
import { getLeadProvider } from "./providers";
import { balanceFor, spendCredits } from "./credits/ledger";
import { toDTO } from "./search";

const { businesses, contactReveals } = schema;
const RECHECK_MS = 90 * 864e5;

export type RevealResult =
  | { ok: true; lead: ReturnType<typeof toDTO>; charged: boolean }
  | { ok: false; status: 402 | 404; error: string; code: "no_credits" | "not_found" | "no_contact"; lead?: ReturnType<typeof toDTO> };

export async function revealContacts(userId: string, businessId: string): Promise<RevealResult> {
  const db = await getDb();
  const [b0] = await db.select().from(businesses).where(eq(businesses.id, businessId));
  if (!b0) return { ok: false, status: 404, error: "Lead not found", code: "not_found" };

  const [already] = await db.select().from(contactReveals)
    .where(and(eq(contactReveals.userId, userId), eq(contactReveals.businessId, businessId)));
  if (already) return { ok: true, lead: toDTO(b0, true), charged: false };

  if ((await balanceFor(userId)) < 1) {
    return { ok: false, status: 402, code: "no_credits", error: "You're out of credits. Upgrade your plan or buy a credit pack to unlock more leads." };
  }

  let b = b0;
  const stale = !b.contactsCheckedAt || Date.now() - b.contactsCheckedAt.getTime() > RECHECK_MS;
  if (!b.email && stale) {
    const found = await getLeadProvider().enrichContacts({ placeId: b.providerPlaceId, website: b.website, name: b.name });
    const [upd] = await db.update(businesses).set({
      email: b.email ?? found.email ?? null,
      phone: b.phone ?? found.phone ?? null,
      socials: { ...(found.socials ?? {}), ...(b.socials ?? {}) },
      contactsCheckedAt: new Date(),
    }).where(eq(businesses.id, businessId)).returning();
    b = upd;
  }

  const hasContact = !!(b.email || b.phone || Object.keys(b.socials ?? {}).length);
  if (!hasContact) {
    return { ok: false, status: 402, code: "no_contact", error: "We couldn't find any contact details for this business, so no credit was used.", lead: toDTO(b, false) };
  }

  const spend = await spendCredits({
    userId, amount: 1, reason: "reveal", key: `reveal:${userId}:${businessId}`, refType: "business", refId: businessId,
  });
  if (!spend.ok) return { ok: false, status: 402, code: "no_credits", error: "You're out of credits. Upgrade your plan or buy a credit pack to unlock more leads." };

  await db.insert(contactReveals).values({ userId, businessId }).onConflictDoNothing();
  return { ok: true, lead: toDTO(b, true), charged: !spend.alreadySpent };
}
