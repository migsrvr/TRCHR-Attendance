import { afterEach, describe, expect, it, vi } from "vitest";

import { getMockModeReason, isMockModeEnabled } from "@/lib/auth/session";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("mock mode gate", () => {
  it("stays off in production even when USE_MOCK_APIS=1", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("USE_MOCK_APIS", "1");
    expect(isMockModeEnabled()).toBe(false);
    expect(getMockModeReason()).toBeNull();
  });

  it("still allows an explicit mock flag in development", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("USE_MOCK_APIS", "1");
    expect(isMockModeEnabled()).toBe(true);
    expect(getMockModeReason()).toBe("explicit");
  });
});
