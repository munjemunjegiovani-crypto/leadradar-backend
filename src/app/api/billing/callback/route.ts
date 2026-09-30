import { NextResponse } from "next/server";
import { fulfillOrder, getOrder } from "@/lib/billing/orders";
import { verifyTransaction } from "@/lib/billing/flutterwave";
import { frontendUrl } from "@/lib/app-url";

export async function GET(req: Request) {
  const u = new URL(req.url);
  const to = (path: string) => NextResponse.redirect(new URL(path, frontendUrl()));
  const txRef = u.searchParams.get("tx_ref");
  const status = u.searchParams.get("status");
  const transactionId = u.searchParams.get("transaction_id");
  if (status === "cancelled" || !txRef) return to("/pricing?cancelled=1");
  if (!transactionId) return to("/billing?status=pending");
  try {
    const [order, v] = await Promise.all([getOrder(txRef), verifyTransaction(transactionId)]);
    if (order && v.ok && v.txRef === txRef && v.currency === order.currency && Number(v.amount) >= Number(order.amount)) {
      await fulfillOrder(txRef, v.id ?? transactionId);
      return to("/billing?status=success");
    }
  } catch (e) {
    console.error("callback verify failed", e);
  }
  // The webhook may still complete it; the billing page shows the current state.
  return to("/billing?status=pending");
}
