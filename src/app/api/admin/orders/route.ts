import { desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db/client";
import { isResponse, json } from "@/lib/http";
import { PAGE_SIZE, pageParam, requireAdmin } from "@/lib/admin";

export async function GET(req: Request) {
  const admin = await requireAdmin(req);
  if (isResponse(admin)) return admin;
  const db = await getDb();
  const { orders, users } = schema;
  const status = new URL(req.url).searchParams.get("status");
  const page = pageParam(req.url);
  const where = status === "paid" || status === "pending" || status === "failed" ? eq(orders.status, status) : undefined;
  const rows = await db.select({
    txRef: orders.txRef, userId: orders.userId, email: users.email, kind: orders.kind, planId: orders.planId, packId: orders.packId,
    interval: orders.interval, amount: orders.amount, currency: orders.currency, status: orders.status, createdAt: orders.createdAt,
  }).from(orders).innerJoin(users, eq(users.id, orders.userId)).where(where)
    .orderBy(desc(orders.createdAt)).limit(PAGE_SIZE + 1).offset((page - 1) * PAGE_SIZE);
  return json({ page, hasMore: rows.length > PAGE_SIZE, orders: rows.slice(0, PAGE_SIZE) });
}
