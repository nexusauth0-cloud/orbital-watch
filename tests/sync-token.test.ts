import { beforeEach, describe, expect, it, vi } from "vitest";
import { createSyncToken, verifySyncToken } from "@/lib/sync-token";

const KEY = "unit-test-sync-key-with-at-least-32-chars";

describe("short-lived sync token", () => {
  beforeEach(() => {
    vi.stubEnv("ORBITAL_WATCH_SYNC_KEY", KEY);
  });

  it("accepts a token it created", () => {
    expect(verifySyncToken(createSyncToken())).toBe(true);
  });

  it("rejects tampering and malformed tokens", () => {
    const token = createSyncToken();
    expect(verifySyncToken(`${token}x`)).toBe(false);
    expect(verifySyncToken("malformed")).toBe(false);
    expect(verifySyncToken(null)).toBe(false);
  });

  it("rejects tokens signed with a different key", () => {
    const token = createSyncToken();
    vi.stubEnv("ORBITAL_WATCH_SYNC_KEY", "a-different-test-key-with-32-chars");
    expect(verifySyncToken(token)).toBe(false);
  });

  it("rejects expired tokens", () => {
    const originalNow = Date.now;
    Date.now = () => originalNow() - 11 * 60_000;
    try {
      const expired = createSyncToken();
      Date.now = originalNow;
      expect(verifySyncToken(expired)).toBe(false);
    } finally {
      Date.now = originalNow;
    }
  });
});
