import { afterEach, describe, expect, it, vi } from "vitest";

import { createHttpAttendanceApi } from "@/lib/attendance/api";

afterEach(() => vi.unstubAllGlobals());

function replyWith(status: number, body: unknown) {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status })));
}

describe("attendance API over HTTP", () => {
  it("keeps its own messages for a failed email and an already checked scan", async () => {
    replyWith(502, { error: { code: "MAIL_DELIVERY_FAILED" } });
    await expect(createHttpAttendanceApi().askForCorrection("s1")).resolves.toEqual({
      ok: false,
      message: "The email couldn't be sent. Check the company mail settings, then try again.",
    });
    replyWith(409, { error: { code: "ALREADY_CHECKED" } });
    await expect(createHttpAttendanceApi().markScanChecked("scan-1")).resolves.toEqual({
      ok: false,
      message: "Already checked. Reload to see who checked it.",
    });
  });

  it("reports other errors as the server's, with a reference", async () => {
    replyWith(500, { error: { code: "INTERNAL_ERROR", correlationId: "abcdef1234" } });
    await expect(createHttpAttendanceApi().askForCorrection("s1")).resolves.toEqual({
      ok: false,
      message: "Something went wrong on our side. Reference abcdef12.",
    });
    await expect(createHttpAttendanceApi().markScanChecked("scan-1")).resolves.toEqual({
      ok: false,
      message: "Something went wrong on our side. Reference abcdef12.",
    });
  });

  it("sends no body", async () => {
    replyWith(200, { ok: true });
    await createHttpAttendanceApi().markScanChecked("scan-1");
    const init = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0]![1] as RequestInit;
    expect(init.body).toBeUndefined();
  });
});
