import { describe, expect, it } from "vitest";

import { isUuid, requireIdParam, requireOfficeParam, requireVersionParam } from "@/lib/http/ids";

const ID = "11111111-1111-4111-8111-111111111111";

describe("route id checks", () => {
  it("accepts UUIDs in either case", () => {
    expect(isUuid(ID)).toBe(true);
    expect(isUuid(ID.toUpperCase().replace(/-/g, "-"))).toBe(true);
    expect(requireIdParam(ID)).toBe(ID);
  });

  it.each(["foo", "", "not-a-uuid", `${ID}x`, `{${ID}}`, ID.replace(/-/g, ""), "11111111-1111-4111-8111-11111111111g"])(
    "refuses %j with a plain 404",
    (value) => {
      expect(isUuid(value)).toBe(false);
      expect(() => requireIdParam(value)).toThrowError(expect.objectContaining({ status: 404, code: "NOT_FOUND", retryable: false }));
    },
  );

  it("lets offices use the word default", () => {
    expect(requireOfficeParam("default")).toBe("default");
    expect(requireOfficeParam(ID)).toBe(ID);
    expect(() => requireOfficeParam("Default")).toThrowError(expect.objectContaining({ status: 404 }));
  });

  it("reads policy versions that fit the database column", () => {
    expect(requireVersionParam("1")).toBe(1);
    expect(requireVersionParam("2147483647")).toBe(2147483647);
    for (const bad of ["0", "-1", "1.5", "abc", "01", "1e3", "2147483648", "99999999999", ""]) {
      expect(() => requireVersionParam(bad), bad).toThrowError(expect.objectContaining({ status: 404, code: "NOT_FOUND" }));
    }
  });
});
