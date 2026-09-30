import { json } from "@/lib/http";

// The backend has no website of its own. This tells anyone who opens the address what it is.
export function GET() {
  return json({ service: "leadradar-api", status: "running", health: "/api/health" });
}
