import { describe, expect, it } from "vitest";

import { captureSelfie } from "@/lib/device/photo-capture";
import { alignToServerClock, MAX_PHOTO_DATA_URL_CHARS } from "@/lib/ui/scan-state";
import { MAX_SCAN_BODY_BYTES } from "@/lib/ui/scan-state";

describe("selfie capture", () => {
  it("returns nothing, never a placeholder, when a real camera has no frame", async () => {
    await expect(captureSelfie({ video: null, cameraOff: false, watermarkText: "x" })).resolves.toBeNull();
  });

  it("still synthesizes a frame in developer camera-off mode", async () => {
    const frame = await captureSelfie({ video: null, cameraOff: true, watermarkText: "x" });
    expect(frame?.facingMode).toBe("user");
  });
});

describe("phone clock correction", () => {
  const serverNow = "2026-10-19T01:00:00.000Z";

  it.each([-5 * 60_000, 5 * 60_000])("shifts a fix from a phone that is %i ms off", (skew) => {
    const receivedAtMs = Date.parse(serverNow) + skew;
    const captured = new Date(receivedAtMs + 4_000).toISOString();
    expect(alignToServerClock(captured, serverNow, receivedAtMs)).toBe("2026-10-19T01:00:04.000Z");
  });

  it("leaves the time alone when the server sent no clock", () => {
    expect(alignToServerClock(serverNow, undefined, 0)).toBe(serverNow);
  });
});

describe("scan body cap", () => {
  it("fits two maximum-size photos plus the rest of the request", () => {
    expect(MAX_SCAN_BODY_BYTES).toBeGreaterThan(2 * MAX_PHOTO_DATA_URL_CHARS + 4 * 1024);
  });
});
