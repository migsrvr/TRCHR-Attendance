import { describe, expect, it } from "vitest";

import { officeLimitProblem } from "@/lib/ui/office-limits";

describe("officeLimitProblem", () => {
  it("accepts the defaults and the edges", () => {
    expect(officeLimitProblem(60, 25)).toBeNull();
    expect(officeLimitProblem(10, 5)).toBeNull();
    expect(officeLimitProblem(500, 100)).toBeNull();
  });

  it("refuses a radius so large that the street outside passes (a typo like 6000)", () => {
    expect(officeLimitProblem(6000, 25)).toBe("radius");
    expect(officeLimitProblem(9, 5)).toBe("radius");
    expect(officeLimitProblem(60.5, 25)).toBe("radius");
  });

  it("refuses accuracy limits out of range or not below the radius", () => {
    expect(officeLimitProblem(60, 4)).toBe("accuracy");
    expect(officeLimitProblem(200, 101)).toBe("accuracy");
    expect(officeLimitProblem(60, 60)).toBe("accuracy-not-below-radius");
  });
});
