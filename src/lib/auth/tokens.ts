import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import { getDb, schema } from "../db/client";
import { frontendUrl } from "../app-url";

export type TokenKind = "verify_email" | "reset_password";
const LIFETIME_MS: Record<TokenKind, number> = { verify_email: 24 * 3600_000, reset_password: 3600_000 };
const PAGE: Record<TokenKind, string> = { verify_email: "/verify-email", reset_password: "/reset-password" };

const hash = (t: string) => createHash("sha256").update(t).digest("hex");

/** Creates a one-time link for the user (older unused links of the same kind stop working). */
export async function issueToken(userId: string, kind: TokenKind): Promise<string> {
  const db = await getDb();
  const token = randomBytes(32).toString("base64url");
  await db.delete(schema.authTokens).where(and(eq(schema.authTokens.userId, userId), eq(schema.authTokens.kind, kind)));
  await db.insert(schema.authTokens).values({
    userId, kind, tokenHash: hash(token), expiresAt: new Date(Date.now() + LIFETIME_MS[kind]),
  });
  return `${frontendUrl()}${PAGE[kind]}?token=${encodeURIComponent(token)}`;
}

/** Uses up a link. Returns the user id if the link is valid, unused and not expired; otherwise null. */
export async function consumeToken(token: string, kind: TokenKind): Promise<string | null> {
  if (!token || token.length > 200) return null;
  const db = await getDb();
  const [row] = await db.update(schema.authTokens).set({ usedAt: new Date() }).where(and(
    eq(schema.authTokens.tokenHash, hash(token)), eq(schema.authTokens.kind, kind),
    isNull(schema.authTokens.usedAt), gt(schema.authTokens.expiresAt, new Date()),
  )).returning({ userId: schema.authTokens.userId });
  return row?.userId ?? null;
}
