import { afterEach, describe, expect, it, vi } from "vitest";

import {
  createHttpAuthApi,
  createMockAuthApi,
  mapAuthError,
  setPasswordFailureMessage,
  signInFailureMessage,
} from "@/lib/auth/client-api";
import { CLIENT_MESSAGES, REQUEST_TIMEOUT_MS } from "@/lib/http/client-fetch";

describe("mapAuthError", () => {
  it("maps Better Auth error codes", () => {
    expect(mapAuthError(401, { code: "INVALID_EMAIL_OR_PASSWORD" })).toBe("invalid");
    expect(mapAuthError(400, { code: "INVALID_TOKEN" })).toBe("expired");
    expect(mapAuthError(400, { code: "PASSWORD_TOO_SHORT" })).toBe("weak");
    expect(mapAuthError(403, { code: "ACCOUNT_DISABLED" })).toBe("disabled");
  });

  it("treats VALIDATION_ERROR as a server reply; the set-password flow maps it to weak", () => {
    expect(mapAuthError(400, { error: { code: "VALIDATION_ERROR" } })).toBe("server");
  });

  it("falls back on the status", () => {
    expect(mapAuthError(429, null)).toBe("rate-limited");
    expect(mapAuthError(401, null)).toBe("invalid");
    expect(mapAuthError(500, "boom")).toBe("server");
  });
});

describe("createMockAuthApi", () => {
  it("signs interns in to Home and HR to the HR panel", async () => {
    const api = createMockAuthApi({ delayMs: 0 });
    await expect(api.signIn({ email: "ana.reyes@school.edu.ph", password: "anything1", rememberMe: true })).resolves.toEqual({
      ok: true,
      redirectTo: "/dashboard",
    });
    await expect(api.signIn({ email: "hr@toprealty.com.ph", password: "anything1", rememberMe: false })).resolves.toEqual({
      ok: true,
      redirectTo: "/hr",
    });
  });

  it("rejects the password 'wrong' so the error state can be tested", async () => {
    const api = createMockAuthApi({ delayMs: 0 });
    await expect(api.signIn({ email: "ana.reyes@school.edu.ph", password: "wrong", rememberMe: true })).resolves.toEqual({
      ok: false,
      reason: "invalid",
    });
  });

  it("sets a password unless the token is 'expired'", async () => {
    const api = createMockAuthApi({ delayMs: 0 });
    await expect(api.setPassword({ token: "demo-intern", newPassword: "leasing2026" })).resolves.toEqual({
      ok: true,
      redirectTo: "/welcome/camera",
    });
    await expect(api.setPassword({ token: "demo-hr", newPassword: "leasing2026" })).resolves.toEqual({
      ok: true,
      redirectTo: "/hr",
    });
    await expect(api.setPassword({ token: "expired", newPassword: "leasing2026" })).resolves.toEqual({
      ok: false,
      reason: "expired",
    });
  });
});

describe("createHttpAuthApi setPassword", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function replyWith(status: number, body: unknown) {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status })));
  }

  const input = { token: "setup-token", newPassword: "leasing2026" };

  it("follows the page the server chose", async () => {
    replyWith(200, { ok: true, role: "INTERN", signedIn: true, redirectTo: "/welcome/camera" });
    await expect(createHttpAuthApi().setPassword(input)).resolves.toEqual({ ok: true, redirectTo: "/welcome/camera" });
    replyWith(200, { ok: true, role: "HR", signedIn: false, redirectTo: "/sign-in?notice=password-saved" });
    await expect(createHttpAuthApi().setPassword(input)).resolves.toEqual({
      ok: true,
      redirectTo: "/sign-in?notice=password-saved",
    });
  });

  it("goes to sign in when the server names no page, or one on another site", async () => {
    replyWith(200, { ok: true });
    await expect(createHttpAuthApi().setPassword(input)).resolves.toEqual({ ok: true, redirectTo: "/sign-in" });
    replyWith(200, { ok: true, redirectTo: "//evil.example/hr" });
    await expect(createHttpAuthApi().setPassword(input)).resolves.toEqual({ ok: true, redirectTo: "/sign-in" });
  });

  it("reports a weak password when the server rejects the body", async () => {
    replyWith(400, { error: { code: "VALIDATION_ERROR", message: "Invalid request body." } });
    await expect(createHttpAuthApi().setPassword(input)).resolves.toEqual({ ok: false, reason: "weak" });
  });

  it("reports a server problem, not the connection, when the server answers with an error", async () => {
    replyWith(500, { error: { code: "INTERNAL_ERROR" } });
    await expect(createHttpAuthApi().setPassword(input)).resolves.toEqual({ ok: false, reason: "server" });
    replyWith(403, { error: { code: "CSRF_ORIGIN_MISMATCH" } });
    await expect(createHttpAuthApi().setPassword(input)).resolves.toEqual({ ok: false, reason: "server" });
  });

  it("keeps rate limits and expired links distinct", async () => {
    replyWith(429, { error: { code: "RATE_LIMITED" } });
    await expect(createHttpAuthApi().setPassword(input)).resolves.toEqual({ ok: false, reason: "rate-limited" });
    replyWith(400, { error: { code: "INVALID_TOKEN" } });
    await expect(createHttpAuthApi().setPassword(input)).resolves.toEqual({ ok: false, reason: "expired" });
  });

  it("reports the connection only when no reply arrives", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    await expect(createHttpAuthApi().setPassword(input)).resolves.toEqual({ ok: false, reason: "network" });
  });
});

describe("createHttpAuthApi signIn", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  const input = { email: "ana@school.edu.ph", password: "leasing2026", rememberMe: true };

  it("reports a server problem, not the connection, when the server answers with a 500", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ code: "INTERNAL" }), { status: 500 })));
    await expect(createHttpAuthApi().signIn(input)).resolves.toEqual({ ok: false, reason: "server" });
  });

  it("reports the connection only when no reply arrives", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    await expect(createHttpAuthApi().signIn(input)).resolves.toEqual({ ok: false, reason: "network" });
  });

  it("stops waiting after the request time limit", async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_url: string, init: RequestInit) =>
          new Promise((_resolve, reject) => {
            init.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
          }),
      ),
    );
    const pending = createHttpAuthApi().signIn(input);
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS);
    await expect(pending).resolves.toEqual({ ok: false, reason: "timeout" });
  });
});

describe("auth failure messages", () => {
  it("never blames the connection for a server error", () => {
    expect(signInFailureMessage("server")).not.toMatch(/connection/);
    expect(setPasswordFailureMessage("server")).not.toMatch(/connection/);
  });

  it("uses the shared wording for no reply and a timeout", () => {
    expect(signInFailureMessage("network")).toBe(CLIENT_MESSAGES.network);
    expect(signInFailureMessage("timeout")).toBe(CLIENT_MESSAGES.timeout);
    expect(setPasswordFailureMessage("network")).toBe(CLIENT_MESSAGES.network);
    expect(setPasswordFailureMessage("timeout")).toBe(CLIENT_MESSAGES.timeout);
  });

  it("keeps the other reasons' wording", () => {
    expect(signInFailureMessage("invalid")).toBe("That email and password don't match. Check both and try again.");
    expect(setPasswordFailureMessage("rate-limited")).toBe("Too many tries. Wait a minute, then try again.");
    expect(setPasswordFailureMessage("privacy")).toBe("The privacy notice changed. Reload this page, then try again.");
  });
});
