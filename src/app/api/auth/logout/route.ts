import { destroySession } from "@/lib/auth/session";
import { json, fail, sameOrigin } from "@/lib/http";

export async function POST(req: Request) {
  if (!sameOrigin(req)) return fail("Bad origin", 403);
  await destroySession();
  return json({ ok: true });
}
