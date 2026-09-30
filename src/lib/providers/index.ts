import { env } from "../env";
import { mockProvider } from "./mock";
import { outscraperProvider } from "./outscraper";
import type { LeadProvider } from "./types";

export function getLeadProvider(): LeadProvider {
  return env().LEAD_PROVIDER === "outscraper" ? outscraperProvider : mockProvider;
}
export type { LeadProvider, RawBusiness, Contacts } from "./types";
