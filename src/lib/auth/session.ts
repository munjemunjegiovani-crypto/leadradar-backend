import { cookies } from "next/headers";
import { createHash, randomBytes } from "node:crypto";
import { eq, and, gt, ne } from "drizzle-orm";
import { getDb, schema } from "../db/client";
import { env, isProd } from "../env";

const COOKIE = "lr_session";
const DAYS = 30;
const { sessions, users } = schema;

const hash = (t: string) => createHash("sha256").update(t).digest("hex");

export async function createSession(userId: string) {
  const db = await getDb();
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + DAYS * 864e5);
  await db.insert(sessions).values({ tokenHash: hash(token), userId, expiresAt });
  (await cookies()).set(COOKIE, token, {
    httpOnly: true, sameSite: "lax", secure: isProd(), path: "/", expires: expiresAt,
  });
}

export async function destroySession() {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) {
    const db = await getDb();
    await db.delete(sessions).where(eq(sessions.tokenHash, hash(token)));
  }
  jar.delete(COOKIE);
}

/** Signs the user out everywhere, except (optionally) this browser. Used after a password change or reset. */
export async function destroyOtherSessions(userId: string, keepCurrent: boolean) {
  const db = await getDb();
  const token = keepCurrent ? (await cookies()).get(COOKIE)?.value : undefined;
  await db.delete(sessions).where(token
    ? and(eq(sessions.userId, userId), ne(sessions.tokenHash, hash(token)))
    : eq(sessions.userId, userId));
}

export type SessionUser = typeof users.$inferSelect;

export async function getUser(): Promise<SessionUser | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const db = await getDb();
  const [row] = await db
    .select({ user: users })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.tokenHash, hash(token)), gt(sessions.expiresAt, new Date())));
  if (!row || row.user.frozen) return null;
  return row.user;
}

export function isAdminEmail(email: string) {
  return env().ADMIN_EMAILS.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean).includes(email.toLowerCase());
}
