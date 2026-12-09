import { APIError } from "better-auth/api";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getSession = vi.fn();
const findUnique = vi.fn();
const findFirst = vi.fn();
const redirect = vi.fn((url: string) => {
  throw Object.assign(new Error("NEXT_REDIRECT"), { url });
});

vi.mock("@/lib/auth", () => ({ auth: { api: { getSession } } }));
vi.mock("@/lib/db", () => ({ prisma: { user: { findUnique }, internship: { findFirst } } }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ cookie: "x=1" }) }));
vi.mock("next/navigation", () => ({ redirect }));

const { requireApiUser, requirePageIntern } = await import("@/lib/auth/session");

const user = { id: "u-1", email: "a@example.test", name: "Ana", role: "INTERN", status: "ACTIVE" };
const request = () => new Request("http://localhost/api/v1/me");

beforeEach(() => {
  getSession.mockReset();
  findUnique.mockReset().mockResolvedValue(user);
  findFirst.mockReset();
  redirect.mockClear();
});

afterEach(() => vi.unstubAllEnvs());

describe("session lookup", () => {
  it("treats no session as signed out", async () => {
    getSession.mockResolvedValue(null);
    await expect(requireApiUser(request())).rejects.toMatchObject({ status: 401, code: "UNAUTHENTICATED" });
  });

  it("treats a session Better Auth refuses (401) as signed out", async () => {
    getSession.mockRejectedValue(new APIError("UNAUTHORIZED", { message: "Failed to get session" }));
    await expect(requireApiUser(request())).rejects.toMatchObject({ status: 401, code: "UNAUTHENTICATED" });
  });

  it("lets a database outage through instead of signing the user out", async () => {
    const outage = new APIError("INTERNAL_SERVER_ERROR", { message: "Failed to get session" });
    getSession.mockRejectedValue(outage);
    await expect(requireApiUser(request())).rejects.toBe(outage);
  });

  it("lets other errors through too", async () => {
    const boom = new Error("Can't reach database server");
    getSession.mockRejectedValue(boom);
    await expect(requireApiUser(request())).rejects.toBe(boom);
  });

  it("signs in a valid session", async () => {
    getSession.mockResolvedValue({ user: { id: "u-1" }, session: { id: "s-1" } });
    await expect(requireApiUser(request())).resolves.toMatchObject({ userId: "u-1", sessionId: "s-1" });
  });
});

describe("intern page guard", () => {
  beforeEach(() => {
    // Real mode: mock mode is off outside tests with a database configured.
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("USE_MOCK_APIS", "");
    vi.stubEnv("DATABASE_URL", "postgresql://example.invalid/db");
    getSession.mockResolvedValue({ user: { id: "u-1" }, session: { id: "s-1" } });
  });

  it("shows the error page when the internship lookup fails", async () => {
    const boom = new Error("Can't reach database server");
    findFirst.mockRejectedValue(boom);
    await expect(requirePageIntern("/dashboard")).rejects.toBe(boom);
    expect(redirect).not.toHaveBeenCalled();
  });

  it("still sends an intern with no internship to sign-in", async () => {
    findFirst.mockResolvedValue(null);
    await expect(requirePageIntern("/dashboard")).rejects.toMatchObject({ url: "/sign-in" });
  });
});
