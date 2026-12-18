import { fail, isResponse, requireVerifiedUser } from "@/lib/http";
import { getSavedLeads } from "@/lib/saved";
import { syncPlanState } from "@/lib/credits/ledger";
import { PLANS } from "@/lib/plans";

// Neutralise spreadsheet formula injection (cells starting with = + - @ or tab/CR).
const cell = (v: unknown) => {
  let s = v == null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s) && !/^\+[\d\s().-]{6,}$/.test(s)) s = `'${s}`; // real phone numbers stay intact
  return `"${s.replace(/"/g, '""')}"`;
};

export async function GET() {
  const user = await requireVerifiedUser();
  if (isResponse(user)) return user;
  const { planId } = await syncPlanState(user.id);
  if (!PLANS[planId].csvExport) return fail("CSV export is available on paid plans.", 402);
  const leads = await getSavedLeads(user.id);
  const head = ["Name", "Category", "Address", "Rating", "Reviews", "Website", "Score", "Why a good lead", "Email", "Phone", "Facebook", "Instagram", "Status", "Notes"];
  const rows = leads.map((l) => [
    l.name, l.category, l.address, l.rating, l.reviewCount, l.website, l.score, l.reasons.join("; "),
    l.contacts?.email, l.contacts?.phone, l.contacts?.socials.facebook, l.contacts?.socials.instagram, l.saved?.status, l.saved?.notes,
  ]);
  const csv = [head, ...rows].map((r) => r.map(cell).join(",")).join("\r\n");
  return new Response(csv, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="leadradar-saved-leads.csv"' } });
}
