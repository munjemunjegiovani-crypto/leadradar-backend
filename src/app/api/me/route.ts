import { getMe } from "@/lib/me";
import { fail, json } from "@/lib/http";

export async function GET() {
  const me = await getMe();
  return me ? json(me) : fail("Please sign in", 401);
}
