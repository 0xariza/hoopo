import { describe, expect, it } from "vitest";
import { isCronRequest } from "../cron";

const secret = "a".repeat(32);

describe("cron requests", () => {
  it("accepts only the exact bearer secret", () => {
    expect(isCronRequest(`Bearer ${secret}`, secret)).toBe(true);
    expect(isCronRequest(`Bearer ${secret}b`, secret)).toBe(false);
    expect(isCronRequest(secret, secret)).toBe(false);
    expect(isCronRequest(null, secret)).toBe(false);
  });

  it("stays closed without a strong secret", () => {
    expect(isCronRequest("Bearer ", "")).toBe(false);
    expect(isCronRequest("Bearer ", undefined)).toBe(false);
    expect(isCronRequest("Bearer short", "short")).toBe(false);
  });
});
