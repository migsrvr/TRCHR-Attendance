import { afterEach, describe, expect, it, vi } from "vitest";

// No signed-in session: Better Auth finds none.
vi.mock("@/lib/auth", () => ({ auth: { api: { getSession: vi.fn(async () => null) } } }));

import { GET } from "@/app/(hr)/hr/reports/export/route";

afterEach(() => vi.unstubAllEnvs());

describe("DTR CSV export route", () => {
  it("asks for sign-in in production when no one is signed in", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const response = await GET(new Request("http://localhost/hr/reports/export?period=month"));
    expect(response.status).toBe(401);
  });

  it("downloads the previewed scope as CSV", async () => {
    const response = await GET(new Request("http://localhost/hr/reports/export?subject=ana-reyes&period=first&from=2026-10-01&options=1&each=1&pending=1"));
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("text/csv; charset=utf-8");
    expect(response.headers.get("Content-Disposition")).toBe('attachment; filename="dtr-ana-reyes-2026-10-01-to-2026-10-15.csv"');
    const body = await response.text();
    expect(body).toContain("Total credited,,,,68h 41m,4121");
  });

  it("refuses an invalid custom range", async () => {
    const response = await GET(new Request("http://localhost/hr/reports/export?period=custom&from=2026-10-20&to=2026-10-01"));
    expect(response.status).toBe(400);
  });
});
