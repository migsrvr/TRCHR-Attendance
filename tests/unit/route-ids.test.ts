/**
 * Every API route with an [id] or [version] in its path checks the format
 * before the value reaches the database (Prisma throws on a malformed UUID,
 * which used to answer 500). The check comes after the sign-in check, so a
 * signed-out caller still gets 401.
 */

import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { describe, expect, it, vi } from "vitest";

const guard = vi.hoisted(() => ({ requireApiCan: vi.fn() }));
vi.mock("@/lib/auth/session", () => guard);
const accounts = vi.hoisted(() => ({ getInternProfile: vi.fn(), updateIntern: vi.fn(), deleteIntern: vi.fn() }));
vi.mock("@/modules/accounts", () => accounts);

import { GET } from "@/app/api/v1/hr/interns/[id]/route";
import { AppError } from "@/lib/http/errors";

const API = path.resolve(__dirname, "../../src/app/api");

function routeFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return routeFiles(full);
    return name === "route.ts" ? [full] : [];
  });
}

describe("API routes with ids in the path", () => {
  const files = routeFiles(API).filter((file) => /\[(id|version)\]/.test(file));

  it("finds the routes", () => {
    expect(files.length).toBeGreaterThan(15);
  });

  it.each(files.map((file) => [path.relative(API, file).replace(/\\/g, "/"), file]))("%s checks its params", (_name, file) => {
    const source = readFileSync(file, "utf8");
    const handlers = source.split(/export async function (?:GET|POST|PATCH|PUT|DELETE)\b/).slice(1);
    for (const handler of handlers) {
      if (!handler.includes("context.params")) continue;
      expect(handler).toMatch(/require(Id|Office)Param\(/);
      if (file.includes("[version]")) expect(handler).toMatch(/requireVersionParam\(/);
      // The format check never runs before the sign-in check.
      const signIn = handler.search(/requireApi(Can|User|Intern)\(/);
      const check = handler.search(/require(Id|Office|Version)Param\(/);
      expect(signIn).toBeGreaterThan(-1);
      expect(check).toBeGreaterThan(signIn);
    }
  });

  it("answers 404 with the error envelope and never asks the database", async () => {
    guard.requireApiCan.mockResolvedValueOnce({ userId: "hr-1", role: "HR", status: "ACTIVE" });
    const res = await GET(new Request("http://localhost/api/v1/hr/interns/foo"), { params: Promise.resolve({ id: "foo" }) });
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ error: { code: "NOT_FOUND", retryable: false } });
    expect(accounts.getInternProfile).not.toHaveBeenCalled();
  });

  it("still answers 401 to a signed-out caller", async () => {
    guard.requireApiCan.mockRejectedValueOnce(new AppError(401, "UNAUTHENTICATED", "Sign in required.", false));
    const res = await GET(new Request("http://localhost/api/v1/hr/interns/foo"), { params: Promise.resolve({ id: "foo" }) });
    expect(res.status).toBe(401);
  });
});
