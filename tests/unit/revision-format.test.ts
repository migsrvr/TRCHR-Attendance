import { describe, expect, it } from "vitest";

import { formatSessionRevision } from "@/lib/ui/revision-format";

describe("formatSessionRevision", () => {
  it("formats a single Time out addition cleanly in the office time zone", () => {
    expect(
      formatSessionRevision(
        {
          effectiveTimeInUtc: "2026-10-15T01:04:00.000Z",
          effectiveTimeOutUtc: null,
          status: "OPEN",
          version: 1,
        },
        {
          effectiveTimeInUtc: "2026-10-15T01:04:00.000Z",
          effectiveTimeOutUtc: "2026-10-15T10:05:00.000Z",
          status: "COMPLETE",
        },
        "Asia/Manila",
      ),
    ).toEqual({
      before: "Time out: Not recorded",
      after: "18:05",
    });
  });

  it("formats a single Time in adjustment cleanly", () => {
    expect(
      formatSessionRevision(
        {
          effectiveTimeInUtc: "2026-10-16T01:22:00.000Z",
          effectiveTimeOutUtc: "2026-10-16T10:01:00.000Z",
          status: "COMPLETE",
          version: 1,
        },
        {
          effectiveTimeInUtc: "2026-10-16T00:40:00.000Z",
          effectiveTimeOutUtc: "2026-10-16T10:01:00.000Z",
          status: "COMPLETE",
        },
        "Asia/Manila",
      ),
    ).toEqual({
      before: "Time in: 09:22",
      after: "08:40",
    });
  });

  it("formats a missing-day revision where both Time in and Time out were added", () => {
    expect(
      formatSessionRevision(
        {
          effectiveTimeInUtc: null,
          effectiveTimeOutUtc: null,
          status: null,
          version: 0,
        },
        {
          effectiveTimeInUtc: "2026-10-14T01:00:00.000Z",
          effectiveTimeOutUtc: "2026-10-14T10:00:00.000Z",
          status: "COMPLETE",
        },
        "Asia/Manila",
      ),
    ).toEqual({
      before: "Not recorded",
      after: "09:00 – 18:00",
    });
  });

  it("formats a revision where both existing times changed", () => {
    expect(
      formatSessionRevision(
        {
          effectiveTimeInUtc: "2026-10-16T08:10:00.000Z",
          effectiveTimeOutUtc: "2026-10-16T16:40:00.000Z",
          status: "REVIEW",
          version: 1,
        },
        {
          effectiveTimeInUtc: "2026-10-16T01:00:00.000Z",
          effectiveTimeOutUtc: "2026-10-16T10:00:00.000Z",
          status: "COMPLETE",
        },
        "Asia/Manila",
      ),
    ).toEqual({
      before: "16:10 – 00:40",
      after: "09:00 – 18:00",
    });
  });

  it("falls back to status change when times did not change", () => {
    expect(
      formatSessionRevision(
        {
          effectiveTimeInUtc: "2026-10-15T01:04:00.000Z",
          effectiveTimeOutUtc: "2026-10-15T10:05:00.000Z",
          status: "REVIEW",
          version: 1,
        },
        {
          effectiveTimeInUtc: "2026-10-15T01:04:00.000Z",
          effectiveTimeOutUtc: "2026-10-15T10:05:00.000Z",
          status: "COMPLETE",
        },
        "Asia/Manila",
      ),
    ).toEqual({
      before: "Status: Held for review",
      after: "Complete",
    });
  });
});
