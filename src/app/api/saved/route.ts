import { isResponse, json, requireUser } from "@/lib/http";
import { getSavedLeads } from "@/lib/saved";

export async function GET() {
  const user = await requireUser();
  if (isResponse(user)) return user;
  return json({ leads: await getSavedLeads(user.id) });
}
