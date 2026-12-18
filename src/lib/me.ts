import { getUser, isAdminEmail } from "./auth/session";
import { balanceFor, syncPlanState } from "./credits/ledger";
import { PLANS } from "./plans";
import { emailChecksOn } from "./email";

export async function getMe() {
  const u = await getUser();
  if (!u) return null;
  const { planId, periodEnd } = await syncPlanState(u.id);
  return {
    id: u.id, email: u.email, name: u.name, myOffer: u.myOffer, senderName: u.senderName,
    isAdmin: isAdminEmail(u.email), founding: u.founding, emailVerified: !!u.emailVerifiedAt, emailChecksOn: emailChecksOn(),
    plan: PLANS[planId], planPeriodEnd: periodEnd,
    daysLeft: periodEnd ? Math.max(0, Math.ceil((periodEnd.getTime() - Date.now()) / 864e5)) : null, credits: await balanceFor(u.id),
  };
}
