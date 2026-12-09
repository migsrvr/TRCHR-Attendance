import { afterEach, describe, expect, it, vi } from "vitest";

import { correctionErrorMessage, createHttpCorrectionsApi, createMockCorrectionsApi } from "@/lib/corrections/api";

describe("correctionErrorMessage", () => {
  it("explains known error codes", () => {
    expect(correctionErrorMessage(409, { error: { code: "OPEN_REQUEST_EXISTS" } })).toBe(
      "You already have an open request for this day. Add details to it instead.",
    );
    expect(correctionErrorMessage(409, { error: { code: "REQUEST_FINALIZED" } })).toBe(
      "HR has already decided this request, so it can't take replies.",
    );
    expect(correctionErrorMessage(422, { error: { code: "INTERVAL_INVALID" } })).toBe(
      "Those times don't work for that day. Check Time in and Time out.",
    );
  });

  it("falls back on the HTTP status", () => {
    expect(correctionErrorMessage(401, null)).toBe("You've been signed out. Sign in again, then send it again.");
    expect(correctionErrorMessage(500, "boom")).toBe("Something went wrong on our side.");
  });
});

describe("createMockCorrectionsApi", () => {
  const request = {
    clientRequestId: "c1",
    attendanceDate: "2026-10-15",
    reason: "missed_clock_out" as const,
    explanation: "The client meeting ran late.",
    proposedTimeOut: "18:05",
  };

  it("accepts a request and a reply", async () => {
    const api = createMockCorrectionsApi({ delayMs: 0 });
    await expect(api.create(request)).resolves.toMatchObject({ ok: true, value: { status: "PENDING" } });
    await expect(api.reply("corr-oct15", "More detail")).resolves.toMatchObject({ ok: true });
  });

  it("returns the same request for a repeated client request id", async () => {
    const api = createMockCorrectionsApi({ delayMs: 0 });
    const first = await api.create(request);
    const second = await api.create(request);
    expect(first).toEqual(second);
  });

  it("can simulate a failure", async () => {
    const api = createMockCorrectionsApi({ delayMs: 0, fail: true });
    await expect(api.create(request)).resolves.toMatchObject({ ok: false });
    await expect(api.reply("corr-oct15", "x")).resolves.toMatchObject({ ok: false });
  });
});

describe("corrections API over HTTP", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("tells a rate limit apart from a lost connection", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: { code: "RATE_LIMITED", retryable: true, details: { retryAfterSeconds: 20 } } }), { status: 429 }),
      ),
    );
    await expect(createHttpCorrectionsApi().reply("corr-1", "More detail")).resolves.toEqual({
      ok: false,
      message: "Too many tries. Wait 20 seconds and try again.",
    });
  });
});
