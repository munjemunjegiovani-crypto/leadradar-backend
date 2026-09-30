import { getUser } from "@/lib/auth/session";
import { getPricing } from "@/lib/pricing-data";
import { json } from "@/lib/http";

// Public: the landing page uses it for the founding-member counter. Prices adapt if the visitor is signed in.
export async function GET() {
  const user = await getUser().catch(() => null);
  return json(await getPricing(user));
}
