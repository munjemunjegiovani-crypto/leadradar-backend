import { timingSafeEqual } from "node:crypto";
import { env } from "../env";

const API = "https://api.flutterwave.com/v3";

function secret() {
  const k = env().FLUTTERWAVE_SECRET_KEY;
  if (!k) throw new Error("FLUTTERWAVE_SECRET_KEY is not set");
  return k;
}

export const flutterwaveConfigured = () => !!env().FLUTTERWAVE_SECRET_KEY;

export async function createPaymentLink(input: {
  txRef: string; amount: number; currency: string; email: string; name?: string | null; title: string; redirectUrl: string;
}): Promise<string> {
  const res = await fetch(`${API}/payments`, {
    method: "POST",
    headers: { Authorization: `Bearer ${secret()}`, "content-type": "application/json" },
    body: JSON.stringify({
      tx_ref: input.txRef, amount: input.amount, currency: input.currency, redirect_url: input.redirectUrl,
      customer: { email: input.email, name: input.name ?? undefined },
      customizations: { title: "LeadRadar", description: input.title },
    }),
    signal: AbortSignal.timeout(20_000),
  });
  const j = (await res.json().catch(() => ({}))) as { status?: string; data?: { link?: string }; message?: string };
  if (!res.ok || j.status !== "success" || !j.data?.link) throw new Error(`Flutterwave: ${j.message ?? res.status}`);
  return j.data.link;
}

export interface VerifiedTx { ok: boolean; txRef?: string; amount?: number; currency?: string; id?: string }

/** Never trust the redirect or webhook body alone: ask Flutterwave for the transaction itself. */
export async function verifyTransaction(transactionId: string): Promise<VerifiedTx> {
  const res = await fetch(`${API}/transactions/${encodeURIComponent(transactionId)}/verify`, {
    headers: { Authorization: `Bearer ${secret()}` }, signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) return { ok: false };
  const j = (await res.json()) as { status?: string; data?: { status?: string; tx_ref?: string; amount?: number; currency?: string; id?: number } };
  const d = j.data;
  return {
    ok: j.status === "success" && d?.status === "successful",
    txRef: d?.tx_ref, amount: d?.amount, currency: d?.currency, id: d?.id != null ? String(d.id) : undefined,
  };
}

export function validWebhookSignature(header: string | null): boolean {
  const expected = env().FLUTTERWAVE_WEBHOOK_HASH;
  if (!expected || !header) return false;
  const a = Buffer.from(header), b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
