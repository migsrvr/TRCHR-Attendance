import { afterEach, describe, expect, it, vi } from "vitest";

import { createHttpReviewsApi, createMockReviewsApi, reviewErrorMessage } from "@/lib/reviews/api";
import { validateDecisionNote } from "@/lib/ui/review-decision";

describe("validateDecisionNote", () => {
  it("requires a short explanation the intern will read", () => {
    expect(validateDecisionNote("")).toMatch(/note/i);
    expect(validateDecisionNote("  ok ")).toMatch(/note/i);
    expect(validateDecisionNote("Confirmed with the team lead.")).toBeNull();
    expect(validateDecisionNote("x".repeat(2001))).toMatch(/2,000/);
  });
});

describe("reviews API", () => {
  const request = { correctionId: "corr-oct15", version: 3, decision: "APPROVE" as const, note: "Confirmed with the team." };

  it("records a decision", async () => {
    const api = createMockReviewsApi({ delayMs: 0 });
    expect(await api.decide(request)).toEqual({ ok: true, value: { status: "APPROVED", version: 4 } });
    expect(await api.decide({ ...request, decision: "REJECT" })).toMatchObject({ ok: true, value: { status: "REJECTED" } });
    expect(await api.decide({ ...request, decision: "ASK_INFO" })).toMatchObject({ ok: true, value: { status: "NEEDS_INFO" } });
  });

  it("reports a changed request as a conflict, not a generic error", async () => {
    const api = createMockReviewsApi({ delayMs: 0, conflict: true });
    expect(await api.decide(request)).toEqual({ ok: false, conflict: true, message: reviewErrorMessage(409, { error: { code: "REQUEST_CHANGED" } }) });
  });

  it("maps other errors to plain messages", () => {
    expect(reviewErrorMessage(409, { error: { code: "REQUEST_FINALIZED" } })).toMatch(/already decided/);
    expect(reviewErrorMessage(500, null)).toBe("Something went wrong on our side.");
  });
});

describe("reviews API over HTTP", () => {
  afterEach(() => vi.unstubAllGlobals());
  const request = { correctionId: "corr-1", version: 3, decision: "APPROVE" as const, note: "Confirmed." };

  it("flags a changed request as a conflict", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: { code: "REQUEST_CHANGED" } }), { status: 409 })),
    );
    await expect(createHttpReviewsApi().decide(request)).resolves.toEqual({
      ok: false,
      conflict: true,
      message: reviewErrorMessage(409, { error: { code: "REQUEST_CHANGED" } }),
    });
  });

  it("reports a 500 as a server error and no reply as the connection", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: { code: "INTERNAL_ERROR", correlationId: "deadbeef00" } }), { status: 500 })),
    );
    await expect(createHttpReviewsApi().decide(request)).resolves.toEqual({
      ok: false,
      conflict: false,
      message: "Something went wrong on our side. Reference deadbeef.",
    });
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    await expect(createHttpReviewsApi().retryJev("corr-1")).resolves.toEqual({
      ok: false,
      message: "Couldn't reach the server. Check your connection and try again.",
    });
  });
});
