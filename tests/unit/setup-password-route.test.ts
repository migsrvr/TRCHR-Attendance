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

import { POST } from "@/app/api/v1/auth/setup-password/route";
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

describe("POST /api/v1/auth/setup-password", () => {
  beforeEach(() => {
    vi.mocked(redeemSetupToken).mockClear();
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
});
