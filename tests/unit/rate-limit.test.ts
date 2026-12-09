import { afterEach, describe, expect, it, vi } from "vitest";

import { errorResponse } from "@/lib/http/errors";
import { assertRateLimit, createRateLimiter } from "@/lib/http/rate-limit";

afterEach(() => vi.useRealTimers());

function limitedResponse() {
  const limiter = createRateLimiter({ windowMs: 60_000, max: 1 });
  assertRateLimit(limiter, "k");
  try {
    assertRateLimit(limiter, "k");
  } catch (error) {
    return errorResponse(error, "corr-1");
  }
  throw new Error("expected the second call to be limited");
}

describe("429 responses", () => {
  it("send Retry-After in whole seconds and keep the body", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-09T00:00:00.000Z"));
    const limiter = createRateLimiter({ windowMs: 60_000, max: 1 });
    assertRateLimit(limiter, "k");
    vi.setSystemTime(new Date("2026-12-09T00:00:20.400Z"));
    let res: Response | null = null;
    try {
      assertRateLimit(limiter, "k");
    } catch (error) {
      res = errorResponse(error, "corr-1");
    }
    expect(res?.status).toBe(429);
    expect(res?.headers.get("retry-after")).toBe("40");
    const body = (await res!.json()) as { error: { code: string; retryable: boolean; details: { retryAfterSeconds: number } } };
    expect(body.error).toMatchObject({ code: "RATE_LIMITED", retryable: true, details: { retryAfterSeconds: 40 } });
  });

  it("send a Retry-After of at least one second", () => {
    expect(Number(limitedResponse().headers.get("retry-after"))).toBeGreaterThanOrEqual(1);
  });

  it("other errors have no Retry-After", () => {
    expect(errorResponse(new Error("boom"), "corr-2").headers.get("retry-after")).toBeNull();
  });
});
