import { z } from "zod";
import { appUrl } from "./app-url";

const schema = z.object({
  NODE_ENV: z.string().default("development"),
  APP_URL: z.string().default("http://localhost:3000"),
  FRONTEND_URL: z.string().optional(),
  DATABASE_URL: z.string().optional(),
  // Tolerates stray spaces/quotes/capitals and an empty value (falls back to mock).
  LEAD_PROVIDER: z.preprocess(
    (v) => {
      const s = String(v ?? "").trim().replace(/^['"]+|['"]+$/g, "").trim().toLowerCase();
      return s === "" ? "mock" : s;
    },
    z.enum(["mock", "outscraper"]),
  ),
  OUTSCRAPER_API_KEY: z.string().optional(),
  ANTHROPIC_API_KEY: z.string().optional(),
  FLUTTERWAVE_SECRET_KEY: z.string().optional(),
  FLUTTERWAVE_WEBHOOK_HASH: z.string().optional(),
  XAF_PER_USD: z.coerce.number().default(600),
  ADMIN_EMAILS: z.string().default(""),
  SCRAPER_DAILY_RECORD_CAP: z.coerce.number().default(2000),
  // Dev only: lets you test checkout without Flutterwave keys. Ignored in production.
  ENABLE_DEV_PAYMENTS: z.string().optional(),
});

let cached: z.infer<typeof schema> | null = null;

export function env() {
  if (!cached) {
    cached = schema.parse(process.env);
    cached.APP_URL = appUrl();
    if (cached.NODE_ENV === "production") {
      if (cached.LEAD_PROVIDER === "outscraper" && !cached.OUTSCRAPER_API_KEY)
        throw new Error("OUTSCRAPER_API_KEY is required when LEAD_PROVIDER=outscraper");
      if (!cached.DATABASE_URL) throw new Error("DATABASE_URL is required in production");
    }
  }
  return cached;
}

export const isProd = () => env().NODE_ENV === "production";
