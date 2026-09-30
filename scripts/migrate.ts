import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";

/** Accepts the string as copied from Neon, even with `psql '...'`, quotes, or channel_binding attached. */
function cleanUrl(raw: string | undefined): string | null {
  let s = (raw ?? "").trim();
  s = s.replace(/^psql\s+/i, "").trim().replace(/^['"]+|['"]+$/g, "").trim();
  if (!/^postgres(ql)?:\/\//.test(s)) return null;
  try {
    const u = new URL(s);
    u.searchParams.delete("channel_binding");
    return u.toString();
  } catch {
    return null;
  }
}

async function main() {
  const url = cleanUrl(process.env.DATABASE_URL);
  if (!url) {
    console.error("DATABASE_URL is empty or not a postgresql:// address. Paste it again.");
    process.exit(1);
  }
  const client = postgres(url, { max: 1 });
  try {
    await migrate(drizzle(client), { migrationsFolder: "./drizzle" });
    console.log("Migrations applied");
  } finally {
    await client.end();
  }
}

main().catch((e) => {
  console.error("Migration failed:", e instanceof Error ? e.message : e);
  const cause = (e as { cause?: unknown }).cause;
  if (cause) console.error("Reason:", cause instanceof Error ? cause.message : cause);
  process.exit(1);
});
