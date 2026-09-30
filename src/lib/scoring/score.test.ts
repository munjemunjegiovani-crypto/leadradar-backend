import { describe, it, expect } from "vitest";
import { scoreLead, tierOf } from "./score";

describe("scoreLead", () => {
  it("rates a business with no website and few reviews as warm", () => {
    const r = scoreLead({ website: null, rating: 4.5, reviewCount: 6, hasContact: true, operational: true });
    expect(r.score).toBe(45 + 15 + 10);
    expect(r.reasons).toEqual(["No website", "6 reviews"]);
    expect(tierOf(r.score)).toBe("warm");
  });
  it("adds points for a poor rating", () => {
    const r = scoreLead({ website: null, rating: 3.2, reviewCount: 4, hasContact: true, operational: true });
    expect(r.score).toBe(45 + 15 + 12 + 10);
    expect(tierOf(r.score)).toBe("hot");
  });
  it("treats a broken site as a strong signal but not stacked with mobile/https", () => {
    const r = scoreLead({ website: "http://x.com", websiteStatus: "broken", noHttps: true, hasContact: false, operational: true });
    expect(r.score).toBe(40);
    expect(r.reasons).toEqual(["Website not loading"]);
  });
  it("scores a healthy business low", () => {
    const r = scoreLead({ website: "https://x.com", websiteStatus: "ok", rating: 4.7, reviewCount: 500, hasContact: true, operational: true });
    expect(r.score).toBe(10);
    expect(tierOf(r.score)).toBe("cool");
  });
  it("gives closed businesses zero", () => {
    expect(scoreLead({ website: null, hasContact: true, operational: false }).score).toBe(0);
  });
  it("caps at 100", () => {
    const r = scoreLead({ website: null, rating: 2, reviewCount: 1, photoCount: 0, hasContact: true, operational: true });
    expect(r.score).toBeLessThanOrEqual(100);
  });
  it("uses singular for one review", () => {
    expect(scoreLead({ website: null, reviewCount: 1, hasContact: false, operational: true }).reasons).toContain("1 review");
  });
});
