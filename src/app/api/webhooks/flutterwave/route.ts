import { getDb, schema } from "@/lib/db/client";
import { fulfillOrder, getOrder } from "@/lib/billing/orders";
import { validWebhookSignature, verifyTransaction } from "@/lib/billing/flutterwave";

interface Event { event?: string; data?: { id?: number; tx_ref?: string; status?: string } }

export async function POST(req: Request) {
  if (!validWebhookSignature(req.headers.get("verif-hash"))) return new Response("Invalid signature", { status: 401 });
  const evt = (await req.json().catch(() => null)) as Event | null;
  const d = evt?.data;
  if (!evt || evt.event !== "charge.completed" || !d?.id || !d.tx_ref) return new Response("ignored", { status: 200 });

  // Audit trail. Idempotency itself lives in fulfillOrder (safe to run any number of times).
  const db = await getDb();
  await db.insert(schema.webhookEvents).values({ id: `flw:${d.id}:${d.status}`, provider: "flutterwave", type: evt.event, payload: evt as object })
    .onConflictDoNothing();

  if (d.status !== "successful") return new Response("ok", { status: 200 });
  try {
    const [order, v] = await Promise.all([getOrder(d.tx_ref), verifyTransaction(String(d.id))]);
    if (!order) return new Response("ok", { status: 200 });
    if (v.ok && v.txRef === d.tx_ref && v.currency === order.currency && Number(v.amount) >= Number(order.amount)) {
      await fulfillOrder(d.tx_ref, v.id ?? String(d.id));
    }
    return new Response("ok", { status: 200 });
  } catch (e) {
    console.error("webhook processing failed", e);
    return new Response("retry", { status: 500 }); // ask Flutterwave to retry
  }
}
