import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { env } from "@/lib/env";
import { frontendOrigins } from "@/lib/app-url";

export const dynamic = "force-dynamic";

/**
 * Safe diagnostics: reports which settings are present/valid and the *kind* of database error.
 * Never returns values, passwords or connection strings.
 */
export async function GET() {
  const url = process.env.DATABASE_URL ?? "";
  const checks: Record<string, unknown> = {
    databaseUrlSet: url.length > 0,
    databaseUrlLooksValid: /^postgres(ql)?:\/\/[^:]+:[^@]+@[^/]+\//.test(url.trim()),
    databaseUrlHasChannelBinding: /channel_binding/.test(url),
    frontendUrlSet: frontendOrigins().length > 0,
    emailConfigured: !!process.env.SMTP_HOST,
  };

  try {
    env();
    checks.settingsOk = true;
  } catch (e) {
    checks.settingsOk = false;
    const issues = (e as { issues?: { path?: unknown[] }[] }).issues;
    checks.badSettings = issues?.map((i) => (i.path ?? []).join(".")) ?? ["unknown"];
  }

  try {
    const db = await getDb();
    await db.execute(sql`select 1`);
    checks.database = "ok";
    try {
      await db.execute(sql`select count(*) from users`);
      checks.tablesPresent = true;
    } catch {
      checks.tablesPresent = false;
    }
  } catch (e) {
    const c = (e as { cause?: { code?: string } }).cause ?? (e as { code?: string });
    checks.database = "failed";
    checks.databaseErrorCode = (c as { code?: string })?.code ?? (e instanceof Error ? e.name : "unknown");
    console.error("health: database check failed:", e instanceof Error ? e.message : e);
  }

  const ok = checks.database === "ok" && checks.settingsOk === true && checks.tablesPresent === true;
  return Response.json({ ok, ...checks }, { status: ok ? 200 : 503 });
}
