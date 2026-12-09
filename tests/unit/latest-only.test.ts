import { describe, expect, it } from "vitest";

import { createLatestOnly } from "@/lib/ui/latest-only";

describe("createLatestOnly", () => {
  it("passes a result through when nothing was reset", () => {
    const latest = createLatestOnly();
    const seen: string[] = [];
    latest.wrap((value: string) => seen.push(value))("photo 1");
    expect(seen).toEqual(["photo 1"]);
  });

  it("drops a result that arrives after a reset (a late wall photo from the last scan)", async () => {
    const latest = createLatestOnly();
    const seen: string[] = [];
    let finishOldCapture: (value: string) => void = () => {};
    const oldCapture = new Promise<string>((resolve) => {
      finishOldCapture = resolve;
    }).then(latest.wrap((value) => seen.push(value)));

    // The intern taps Try again before the old capture finishes.
    latest.reset();
    const newCapture = Promise.resolve("new photo").then(latest.wrap((value) => seen.push(value)));

    finishOldCapture("old photo");
    await Promise.all([oldCapture, newCapture]);
    expect(seen).toEqual(["new photo"]);
  });
});
