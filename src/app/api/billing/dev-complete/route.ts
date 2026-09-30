import { NextResponse } from "next/server";
import { fulfillOrder, getOrder } from "@/lib/billing/orders";
import { getUser } from "@/lib/auth/session";
import { env, isProd } from "@/lib/env";
import { frontendUrl } from "@/lib/app-url";
import { flutterwaveConfigured } from "@/lib/billing/flutterwave";

// Development-only stand-in for the payment page. Hard-disabled in production or when real keys exist.
export async function GET(req: Request) {
  if (isProd() || flutterwaveConfigured() || env().ENABLE_DEV_PAYMENTS !== "true") return new NextResponse("Not found", { status: 404 });
  const user = await getUser();
  const txRef = new URL(req.url).searchParams.get("tx_ref");
  const order = txRef ? await getOrder(txRef) : null;
  if (!user || !order || order.userId !== user.id) return new NextResponse("Not found", { status: 404 });
  await fulfillOrder(order.txRef, `dev_${order.txRef}`);
  return NextResponse.redirect(new URL("/billing?status=success", frontendUrl()));
}
