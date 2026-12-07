import { afterEach, describe, expect, it, vi } from "vitest";

import { readClientDevice } from "@/lib/device/use-device";

const IPHONE_MESSENGER =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/MessengerForiOS;FBAV/450.0]";
const ANDROID_CHROME =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";

describe("useDevice in the browser", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("reads the phone from the browser, not the server's 'other'", () => {
    vi.stubGlobal("navigator", { userAgent: IPHONE_MESSENGER, maxTouchPoints: 5 });
    expect(readClientDevice()).toEqual({ platform: "ios", inApp: "Messenger" });
  });

  it("returns the same object until the browser changes, so React does not re-render forever", () => {
    vi.stubGlobal("navigator", { userAgent: ANDROID_CHROME, maxTouchPoints: 5 });
    const first = readClientDevice();
    expect(readClientDevice()).toBe(first);
    expect(first).toEqual({ platform: "android", inApp: null });

    vi.stubGlobal("navigator", { userAgent: IPHONE_MESSENGER, maxTouchPoints: 5 });
    expect(readClientDevice()).not.toBe(first);
  });
});
