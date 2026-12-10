/**
 * Every staff route checks one permission from `src/lib/auth/permissions.ts`.
 * This pins which one, so IT (view and manage accounts only) can never reach
 * a review, setup or photo route by accident. A new staff route fails here
 * until it is added to the table.
 */

import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { can, type Action } from "@/lib/auth/permissions";

const APP = path.resolve(__dirname, "../../src/app");

const EXPECTED: Record<string, Partial<Record<"GET" | "POST" | "PATCH" | "DELETE", Action>>> = {
  "(hr)/hr/audit/export": { GET: "view_hr" },
  "(hr)/hr/reports/export": { GET: "view_hr" },
  "api/v1/hr/attendance": { GET: "view_hr" },
  "api/v1/hr/checkpoints": { POST: "edit_setup" },
  "api/v1/hr/checkpoints/rotate-all": { POST: "edit_setup" },
  "api/v1/hr/checkpoints/[id]/revoke": { POST: "edit_setup" },
  "api/v1/hr/checkpoints/[id]/rotate": { POST: "edit_setup" },
  "api/v1/hr/corrections": { GET: "view_hr" },
  "api/v1/hr/corrections/[id]/jev-retry": { POST: "review_corrections" },
  "api/v1/hr/corrections/[id]/reviews": { POST: "review_corrections" },
  "api/v1/hr/departments": { GET: "view_hr", POST: "edit_setup" },
  "api/v1/hr/departments/[id]": { PATCH: "edit_setup" },
  "api/v1/hr/departments/[id]/status": { POST: "edit_setup" },
  "api/v1/hr/holidays": { GET: "view_hr", POST: "edit_setup" },
  "api/v1/hr/holidays/[id]": { PATCH: "edit_setup", DELETE: "edit_setup" },
  "api/v1/hr/holidays/presets": { POST: "edit_setup" },
  "api/v1/hr/interns": { GET: "view_hr", POST: "manage_accounts" },
  "api/v1/hr/interns/[id]": { GET: "view_hr", PATCH: "edit_internships", DELETE: "manage_accounts" },
  "api/v1/hr/interns/[id]/sessions/revoke": { POST: "manage_accounts" },
  "api/v1/hr/interns/[id]/setup-link": { POST: "manage_accounts" },
  "api/v1/hr/interns/[id]/status": { POST: "manage_accounts" },
  "api/v1/hr/offices/[id]": { PATCH: "edit_setup" },
  "api/v1/hr/offices/[id]/policies": { GET: "view_hr", POST: "edit_setup" },
  "api/v1/hr/offices/[id]/policies/[version]": { PATCH: "edit_setup" },
  "api/v1/hr/offices/[id]/policies/[version]/publish": { POST: "edit_setup" },
  "api/v1/hr/reports/dtr": { GET: "view_hr" },
  "api/v1/hr/scans/[id]/checked": { POST: "review_scan_flags" },
  "api/v1/hr/scans/[id]/photo": { GET: "view_photos" },
  "api/v1/hr/sessions/[id]/correction-request": { POST: "review_corrections" },
  "api/v1/hr/users": { GET: "view_hr", POST: "manage_accounts" },
  "api/v1/hr/users/[id]/sessions/revoke": { POST: "manage_accounts" },
  "api/v1/hr/users/[id]/setup-link": { POST: "manage_accounts" },
  "api/v1/hr/users/[id]/status": { POST: "manage_accounts" },
};

function routeFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return routeFiles(full);
    return name === "route.ts" ? [full] : [];
  });
}

/** Handler name to the action its `requireApiCan` call asks for. */
function guards(source: string): Record<string, string | null> {
  const parts = source.split(/export async function (GET|POST|PATCH|PUT|DELETE)\b/);
  const result: Record<string, string | null> = {};
  for (let i = 1; i < parts.length; i += 2) {
    result[parts[i]!] = parts[i + 1]!.match(/requireApiCan\(request, "([a-z_]+)"\)/)?.[1] ?? null;
  }
  return result;
}

const staffRoutes = routeFiles(APP)
  .map((file) => path.relative(APP, path.dirname(file)).split(path.sep).join("/"))
  .filter((route) => route.startsWith("api/v1/hr") || route.startsWith("(hr)/"));

describe("staff route permissions", () => {
  it("covers every staff route", () => {
    expect(staffRoutes.sort()).toEqual(Object.keys(EXPECTED).sort());
  });

  it.each(Object.entries(EXPECTED))("%s checks the expected permission", (route, methods) => {
    const source = readFileSync(path.join(APP, route, "route.ts"), "utf8");
    expect(guards(source)).toEqual(methods);
  });

  it("keeps IT away from review, setup, internship and photo routes", () => {
    const itAllowed = Object.entries(EXPECTED).flatMap(([route, methods]) =>
      Object.entries(methods)
        .filter(([, action]) => can("IT", action!))
        .map(([method]) => `${method} ${route}`),
    );
    expect(itAllowed.every((entry) => entry.startsWith("GET ") || /interns|users/.test(entry))).toBe(true);
    expect(itAllowed).not.toContain("POST api/v1/hr/corrections/[id]/reviews");
    expect(itAllowed).not.toContain("GET api/v1/hr/scans/[id]/photo");
  });
});
