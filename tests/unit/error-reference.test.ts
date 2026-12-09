import { describe, expect, it } from "vitest";

import { errorReference } from "@/lib/ui/error-reference";

describe("errorReference", () => {
  it("shows the first 8 characters of the digest", () => {
    expect(errorReference(Object.assign(new Error("x"), { digest: "2876543210123" }))).toBe("Reference 28765432");
    expect(errorReference(Object.assign(new Error("x"), { digest: "abc" }))).toBe("Reference ABC");
  });

  it("is empty without a digest", () => {
    expect(errorReference(new Error("x"))).toBeNull();
    expect(errorReference("thrown string")).toBeNull();
    expect(errorReference(null)).toBeNull();
    expect(errorReference(Object.assign(new Error("x"), { digest: "  " }))).toBeNull();
  });
});
