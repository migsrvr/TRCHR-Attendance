import { afterEach, describe, expect, it, vi } from "vitest";

// No signed-in session: Better Auth finds none.
vi.mock("@/lib/auth", () => ({ auth: { api: { getSession: vi.fn(async () => null) } } }));

import { GET } from "@/app/(hr)/hr/audit/export/route";

afterEach(() => vi.unstubAllEnvs());

describe("audit CSV export route", () => {
  it("asks for sign-in in production when no one is signed in", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const response = await GET(new Request("http://localhost/hr/audit/export"));
    expect(response.status).toBe(401);
  });

  it("exports the filtered entries", async () => {
    const response = await GET(new Request("http://localhost/hr/audit/export?who=system"));
    expect(response.headers.get("Content-Disposition")).toBe('attachment; filename="audit-log.csv"');
    const lines = (await response.text()).trim().split("\r\n");
    expect(lines).toHaveLength(2);
    expect(lines[1]).toBe("2026-10-17 00:41,System,Held session for review,Luis Ramos · Oct 16,Time out landed after midnight");
  });
});
