import { afterEach, describe, expect, it, vi } from "vitest";

import { CLIENT_MESSAGES, REQUEST_TIMEOUT_MS, sendJson, serverErrorMessage } from "@/lib/http/client-fetch";

function reply(status: number, body: unknown, headers: Record<string, string> = {}) {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  return vi.fn().mockResolvedValue(new Response(text, { status, headers }));
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("sendJson", () => {
  it("returns the reply on success, sending JSON only when there is a body", async () => {
    const fetchMock = reply(200, { id: "x1" });
    vi.stubGlobal("fetch", fetchMock);
    await expect(sendJson("/api/v1/thing", { body: { a: 1 } })).resolves.toEqual({ ok: true, value: { id: "x1" } });
    const init = fetchMock.mock.calls[0]![1] as RequestInit;
    expect(init.method).toBe("POST");
    expect(init.body).toBe('{"a":1}');
    expect(init.headers).toEqual({ "Content-Type": "application/json" });
    expect(init.credentials).toBe("same-origin");
    expect(init.cache).toBe("no-store");

    vi.stubGlobal("fetch", reply(200, { ok: true }));
    await sendJson("/api/v1/thing", {});
    const bare = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0]![1] as RequestInit;
    expect(bare.body).toBeUndefined();
    expect(bare.headers).toBeUndefined();
  });

  it("says the connection only when no reply arrives", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    await expect(sendJson("/x", {})).resolves.toEqual({ ok: false, message: CLIENT_MESSAGES.network });
    expect(CLIENT_MESSAGES.network).toBe("Couldn't reach the server. Check your connection and try again.");
  });

  it("never blames the connection when the server answers with an error", async () => {
    vi.stubGlobal("fetch", reply(500, { error: { code: "INTERNAL_ERROR", retryable: false } }));
    const result = await sendJson("/x", {});
    expect(result).toEqual({ ok: false, message: "Something went wrong on our side." });
  });

  it("shows a reference from the reply body, and asks to retry when the server says so", async () => {
    vi.stubGlobal(
      "fetch",
      reply(500, { error: { code: "INTERNAL_ERROR", retryable: true, correlationId: "1f2e3d4c-aaaa-bbbb" } }),
    );
    await expect(sendJson("/x", {})).resolves.toEqual({
      ok: false,
      message: "Something went wrong on our side. Reference 1f2e3d4c. Try again in a moment.",
    });
  });

  it("reads the reference from the header when the body is not JSON", async () => {
    vi.stubGlobal("fetch", reply(413, "<html>Too large</html>", { "X-Correlation-Id": "abcd1234ffff" }));
    await expect(sendJson("/x", {})).resolves.toEqual({
      ok: false,
      message: "Something went wrong on our side. Reference abcd1234.",
    });
  });

  it("gives the wait time on 429 from Retry-After, then from the error details", async () => {
    vi.stubGlobal("fetch", reply(429, { error: { code: "RATE_LIMITED", details: { retryAfterSeconds: 9 } } }, { "Retry-After": "42" }));
    await expect(sendJson("/x", {})).resolves.toEqual({ ok: false, message: "Too many tries. Wait 42 seconds and try again." });

    vi.stubGlobal("fetch", reply(429, { error: { code: "RATE_LIMITED", details: { retryAfterSeconds: 1 } } }));
    await expect(sendJson("/x", {})).resolves.toEqual({ ok: false, message: "Too many tries. Wait 1 second and try again." });

    vi.stubGlobal("fetch", reply(429, "slow down"));
    await expect(sendJson("/x", {})).resolves.toEqual({ ok: false, message: "Too many tries. Wait a minute and try again." });
  });

  it("lets the module's own message win over the generic wording", async () => {
    const known = (status: number, body: unknown) =>
      (body as { error?: { code?: string } } | null)?.error?.code === "NAME_TAKEN" || status === 429 ? "Module says so." : undefined;
    vi.stubGlobal("fetch", reply(409, { error: { code: "NAME_TAKEN", correlationId: "zzzzzzzz" } }));
    await expect(sendJson("/x", { known })).resolves.toEqual({ ok: false, message: "Module says so." });
    vi.stubGlobal("fetch", reply(429, null, { "Retry-After": "5" }));
    await expect(sendJson("/x", { known })).resolves.toEqual({ ok: false, message: "Module says so." });
    vi.stubGlobal("fetch", reply(500, { error: { code: "OTHER" } }));
    await expect(sendJson("/x", { known })).resolves.toEqual({ ok: false, message: "Something went wrong on our side." });
  });

  it("gives up after 15 seconds and aborts the request", async () => {
    vi.useFakeTimers();
    let seen: AbortSignal | undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn((_url: string, init: RequestInit) => {
        seen = init.signal ?? undefined;
        return new Promise((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
        });
      }),
    );
    const pending = sendJson("/x", {});
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS - 1);
    expect(seen?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await expect(pending).resolves.toEqual({ ok: false, message: CLIENT_MESSAGES.timeout });
    expect(seen?.aborted).toBe(true);
    expect(REQUEST_TIMEOUT_MS).toBe(15_000);
    expect(CLIENT_MESSAGES.timeout).toBe("This is taking too long. Check your connection and try again.");
  });

  it("counts a body that stalls past the limit as a timeout", async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => ({
        ok: true,
        status: 200,
        headers: new Headers(),
        json: () =>
          new Promise((_resolve, reject) => {
            init.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
          }),
      })),
    );
    const pending = sendJson("/x", {});
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS);
    await expect(pending).resolves.toEqual({ ok: false, message: CLIENT_MESSAGES.timeout });
  });

  it("stops when the caller cancels", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_url: string, init: RequestInit) =>
          new Promise((_resolve, reject) => {
            init.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
          }),
      ),
    );
    const controller = new AbortController();
    const pending = sendJson("/x", { signal: controller.signal });
    controller.abort();
    await expect(pending).resolves.toEqual({ ok: false, message: CLIENT_MESSAGES.cancelled });
  });
});

describe("serverErrorMessage", () => {
  it("works from the status and body alone", () => {
    expect(serverErrorMessage(500, null)).toBe("Something went wrong on our side.");
    expect(serverErrorMessage(429, { error: { details: { retryAfterSeconds: 30 } } })).toBe(
      "Too many tries. Wait 30 seconds and try again.",
    );
  });
});
