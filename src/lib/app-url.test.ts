import { afterEach, describe, expect, it } from "vitest";
import { appUrl, frontendOrigins, frontendUrl } from "./app-url";
import { sameOrigin } from "./http";

const saved = { ...process.env };
afterEach(() => { process.env = { ...saved }; });

describe("appUrl", () => {
  it("fixes a missing scheme, quotes and trailing slash", () => {
    process.env.APP_URL = ` "my-api.vercel.app/" `;
    expect(appUrl()).toBe("https://my-api.vercel.app");
  });
  it("never throws on garbage", () => {
    process.env.APP_URL = "http://";
    delete process.env.VERCEL_URL; delete process.env.VERCEL_PROJECT_PRODUCTION_URL;
    expect(appUrl()).toBe("http://localhost:3000");
  });
});

describe("frontend origins", () => {
  it("parses several comma-separated addresses", () => {
    process.env.FRONTEND_URL = "https://site.netlify.app/, http://localhost:5173";
    expect(frontendOrigins()).toEqual(["https://site.netlify.app", "http://localhost:5173"]);
    expect(frontendUrl()).toBe("https://site.netlify.app");
  });
  it("defaults to the local dev server when unset", () => {
    delete process.env.FRONTEND_URL;
    expect(frontendUrl()).toBe("http://localhost:5173");
  });
});

describe("sameOrigin", () => {
  const req = (origin?: string) => new Request("https://api.example.com/api/x", { method: "POST", headers: origin ? { origin } : {} });
  it("accepts requests from the configured frontend and rejects others", () => {
    process.env.FRONTEND_URL = "https://site.netlify.app";
    expect(sameOrigin(req("https://site.netlify.app"))).toBe(true);
    expect(sameOrigin(req("https://evil.example"))).toBe(false);
    expect(sameOrigin(req())).toBe(true);
  });
});
