import { describe, expect, it } from "vitest";

import { scanRefusalLabel, scanWarningLabels } from "@/lib/ui/scan-flags";

describe("scanRefusalLabel", () => {
  it.each([
    ["OUTSIDE_GEOFENCE", "REJECTED", "Outside office area"],
    ["LOCATION_UNCERTAIN", "UNCERTAIN", "Location not precise enough"],
    ["LOCATION_SPOOF_SUSPECTED", "REJECTED", "Location looked faked"],
    ["LOCATION_PRE_INTENT", "REJECTED", "Old location"],
    ["LOCATION_STALE", "REJECTED", "Old location"],
    ["PHOTO_BLANK_FRAME", "REJECTED", "Photo problem"],
    ["PHOTO_TAMPERED", "REJECTED", "Photo problem"],
    ["PHOTO_EVIDENCE_REQUIRED", "REJECTED", "Photo problem"],
  ] as const)("names %s plainly", (code, status, label) => {
    expect(scanRefusalLabel(status, { code })).toBe(label);
  });

  it("is empty for accepted scans", () => {
    expect(scanRefusalLabel("ACCEPTED", { code: "OUTSIDE_GEOFENCE" })).toBeUndefined();
  });

  it("falls back on the status when an old row has no code", () => {
    expect(scanRefusalLabel("UNCERTAIN", null)).toBe("Location not precise enough");
    expect(scanRefusalLabel("REJECTED", {})).toBe("Refused");
  });
});

describe("scanWarningLabels", () => {
  it("lists shared-device and identical-coordinate warnings", () => {
    expect(
      scanWarningLabels({
        sharedDeviceWarning: true,
        sharedWithInternName: "Ana Cruz",
        gpsWarnings: ["ZERO_JITTER_COORDINATES"],
      }),
    ).toEqual([
      "Same phone used by Ana Cruz within 12 hours",
      "Exact same GPS pin as before (possible fake GPS)",
    ]);
    expect(scanWarningLabels({ sharedDeviceWarning: true })).toEqual([
      "Same phone used by another intern within 12 hours",
    ]);
  });

  it("names the office Wi-Fi and refused-tries flags", () => {
    expect(scanWarningLabels({ offNetwork: true, triesBeforeSuccess: 2 })).toEqual([
      "Not on office Wi-Fi",
      "2 refused tries first",
    ]);
    expect(scanWarningLabels({ triesBeforeSuccess: 1 })).toEqual(["1 refused try first"]);
  });

  it("is empty when there is nothing to flag", () => {
    expect(scanWarningLabels(null)).toEqual([]);
    expect(scanWarningLabels({ photoVerified: true })).toEqual([]);
  });
});
