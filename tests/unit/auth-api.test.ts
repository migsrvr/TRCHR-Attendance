import { afterEach, describe, expect, it, vi } from "vitest";

import { createHttpAuthApi, createMockAuthApi, mapAuthError } from "@/lib/auth/client-api";

describe("mapAuthError", () => {
  it("maps Better Auth error codes", () => {
    expect(mapAuthError(401, { code: "INVALID_EMAIL_OR_PASSWORD" })).toBe("invalid");
    expect(mapAuthError(400, { code: "INVALID_TOKEN" })).toBe("expired");
    expect(mapAuthError(400, { code: "PASSWORD_TOO_SHORT" })).toBe("weak");
    expect(mapAuthError(403, { code: "ACCOUNT_DISABLED" })).toBe("disabled");
  });

  it("leaves VALIDATION_ERROR to the set-password flow, so sign-in is unchanged", () => {
    expect(mapAuthError(400, { error: { code: "VALIDATION_ERROR" } })).toBe("network");
  });

  it("falls back on the status", () => {
    expect(mapAuthError(429, null)).toBe("rate-limited");
    expect(mapAuthError(401, null)).toBe("invalid");
    expect(mapAuthError(500, "boom")).toBe("network");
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
