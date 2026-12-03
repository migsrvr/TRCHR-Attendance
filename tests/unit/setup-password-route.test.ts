import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/modules/accounts", () => ({
  redeemSetupToken: vi.fn().mockResolvedValue({ userId: "user-1", email: "ana.reyes@school.edu.ph", role: "INTERN" }),
}));

vi.mock("@/lib/auth", () => ({
  auth: {
    api: {
      signInEmail: vi.fn().mockResolvedValue(new Response(null, { status: 200 })),
    },
  },
}));

vi.mock("@/lib/http/logger", () => ({ logInfo: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }));

import { POST } from "@/app/api/v1/auth/setup-password/route";
import { auth } from "@/lib/auth";
import { logError, logWarn } from "@/lib/http/logger";
import { MIN_PASSWORD_LENGTH } from "@/lib/ui/password";
import { redeemSetupToken } from "@/modules/accounts";

let requestCount = 0;

function setupRequest(newPassword: string): Request {
  requestCount += 1;
  return new Request("http://localhost:3000/api/v1/auth/setup-password", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "http://localhost:3000",
      // A fresh address per request keeps the shared rate limiter out of the way.
      "x-forwarded-for": `203.0.113.${requestCount}`,
    },
    body: JSON.stringify({ token: "setup-token-123", newPassword, privacyNoticeVersion: "v1" }),
  });
}

const PASSWORD = "correct-horse-battery";

function signedInResponse(): Response {
  const headers = new Headers();
  headers.append("set-cookie", "better-auth.session_token=abc.def; Path=/; HttpOnly; SameSite=Lax");
  return new Response(JSON.stringify({ token: "abc" }), { status: 200, headers });
}

/** Everything written to the logs, to check nothing personal went in. */
function logged(): string {
  return JSON.stringify([...vi.mocked(logWarn).mock.calls, ...vi.mocked(logError).mock.calls]);
}

describe("POST /api/v1/auth/setup-password", () => {
  beforeEach(() => {
    vi.mocked(redeemSetupToken).mockClear();
    vi.mocked(logWarn).mockClear();
    vi.mocked(logError).mockClear();
    vi.mocked(auth.api.signInEmail).mockReset();
    vi.mocked(auth.api.signInEmail).mockResolvedValue(signedInResponse() as never);
  });

  it("accepts a password of exactly the minimum length the set-password screen allows", async () => {
    const res = await POST(setupRequest("a".repeat(MIN_PASSWORD_LENGTH)));
    expect(res.status).toBe(200);
    expect(redeemSetupToken).toHaveBeenCalledTimes(1);
  });

  it("rejects a password one character shorter than the minimum", async () => {
    const res = await POST(setupRequest("a".repeat(MIN_PASSWORD_LENGTH - 1)));
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: { code: "VALIDATION_ERROR" } });
    expect(redeemSetupToken).not.toHaveBeenCalled();
  });

  it("signs the person in and sends them on when sign-in works", async () => {
    const res = await POST(setupRequest(PASSWORD));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, signedIn: true, redirectTo: "/welcome/camera" });
    expect(res.headers.get("set-cookie")).toContain("better-auth.session_token=abc.def");
  });

  describe("when the password saved but sign-in did not", () => {
    const outcomes = {
      "sign-in is refused": () => new Response(JSON.stringify({ code: "ACCOUNT_PENDING" }), { status: 403 }),
      "sign-in answers without a session cookie": () => new Response(null, { status: 200 }),
    };

    for (const [label, reply] of Object.entries(outcomes)) {
      it(`still reports the save and sends them to sign in when ${label}`, async () => {
        vi.mocked(auth.api.signInEmail).mockResolvedValue(reply() as never);
        const res = await POST(setupRequest(PASSWORD));
        expect(res.status).toBe(200);
        expect(await res.json()).toMatchObject({
          ok: true,
          signedIn: false,
          redirectTo: "/sign-in?notice=password-saved",
        });
        expect(res.headers.get("set-cookie")).toBeNull();
        expect(logWarn).toHaveBeenCalledTimes(1);
      });
    }

    it("still reports the save when sign-in throws", async () => {
      vi.mocked(auth.api.signInEmail).mockRejectedValue(new Error("db hiccup"));
      const res = await POST(setupRequest(PASSWORD));
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ ok: true, signedIn: false, redirectTo: "/sign-in?notice=password-saved" });
      expect(logWarn).toHaveBeenCalledTimes(1);
    });

    it("logs the failure without the email or password", async () => {
      vi.mocked(auth.api.signInEmail).mockRejectedValue(new Error(`bad login for ana.reyes@school.edu.ph ${PASSWORD}`));
      await POST(setupRequest(PASSWORD));
      expect(logged()).not.toContain("ana.reyes");
      expect(logged()).not.toContain(PASSWORD);
    });
  });
});
