import { describe, expect, it, vi } from "vitest";

import { runRetentionCleanup, type RetentionDb } from "@/worker/retention";

describe("worker retention cleanup", () => {
  it("prunes expired intents (>24h), old receipts (>90d), and terminal review jobs (>90d) only", async () => {
    const intentDeleteMany = vi.fn().mockResolvedValue({ count: 14 });
    const receiptDeleteMany = vi.fn().mockResolvedValue({ count: 7 });
    const jobDeleteMany = vi.fn().mockResolvedValue({ count: 5 });

    const fakeDb: RetentionDb = {
      scanIntent: { deleteMany: intentDeleteMany },
      scanReceipt: { deleteMany: receiptDeleteMany },
      reviewJob: { deleteMany: jobDeleteMany },
      $executeRaw: vi.fn().mockResolvedValue(0),
    };

    const now = new Date("2026-11-23T12:00:00Z");
    const result = await runRetentionCleanup({ now }, fakeDb);

    expect(result).toEqual({ deletedIntents: 14, deletedReceipts: 7, deletedReviewJobs: 5, purgedPhotoScans: 0 });

    expect(intentDeleteMany).toHaveBeenCalledWith({
      where: { expiresAtUtc: { lt: new Date("2026-11-22T12:00:00Z") } },
    });
    expect(receiptDeleteMany).toHaveBeenCalledWith({
      where: { receivedAtUtc: { lt: new Date("2026-08-25T12:00:00Z") } },
    });
    expect(jobDeleteMany).toHaveBeenCalledWith({
      where: {
        state: { in: ["SUCCEEDED", "FAILED"] },
        updatedAt: { lt: new Date("2026-08-25T12:00:00Z") },
      },
    });
  });

  it("honors custom retention window overrides", async () => {
    const intentDeleteMany = vi.fn().mockResolvedValue({ count: 1 });
    const receiptDeleteMany = vi.fn().mockResolvedValue({ count: 2 });
    const jobDeleteMany = vi.fn().mockResolvedValue({ count: 3 });

    const fakeDb: RetentionDb = {
      scanIntent: { deleteMany: intentDeleteMany },
      scanReceipt: { deleteMany: receiptDeleteMany },
      reviewJob: { deleteMany: jobDeleteMany },
      $executeRaw: vi.fn().mockResolvedValue(0),
    };

    const now = new Date("2026-11-23T12:00:00Z");
    await runRetentionCleanup(
      { now, intentRetentionHours: 48, receiptRetentionDays: 30, completedJobRetentionDays: 15 },
      fakeDb,
    );

    expect(intentDeleteMany).toHaveBeenCalledWith({
      where: { expiresAtUtc: { lt: new Date("2026-11-21T12:00:00Z") } },
    });
    expect(receiptDeleteMany).toHaveBeenCalledWith({
      where: { receivedAtUtc: { lt: new Date("2026-10-24T12:00:00Z") } },
    });
    expect(jobDeleteMany).toHaveBeenCalledWith({
      where: {
        state: { in: ["SUCCEEDED", "FAILED"] },
        updatedAt: { lt: new Date("2026-11-08T12:00:00Z") },
      },
    });
  });
});

describe("scan photo retention", () => {
  const now = new Date("2026-11-23T12:00:00Z");

  function fakeDbWithPhotos(purged: number) {
    const executeRaw = vi.fn().mockResolvedValue(purged);
    const none = vi.fn().mockResolvedValue({ count: 0 });
    const db: RetentionDb = {
      scanIntent: { deleteMany: none },
      scanReceipt: { deleteMany: none },
      reviewJob: { deleteMany: none },
      $executeRaw: executeRaw,
    };
    return { db, executeRaw };
  }

  it("purges photo data older than 90 days by default", async () => {
    const { db, executeRaw } = fakeDbWithPhotos(4);
    const result = await runRetentionCleanup({ now, env: {} }, db);

    expect(result.purgedPhotoScans).toBe(4);
    const [strings, ...values] = executeRaw.mock.calls[0] as [TemplateStringsArray, ...unknown[]];
    const sql = strings.join("?");
    expect(sql).toContain("attendance_scan");
    expect(sql).toContain("selfieDataUrl");
    expect(sql).toContain("wallPosterDataUrl");
    expect(sql).toContain("photosPurgedAtUtc");
    expect(sql).not.toMatch(/DELETE/i);
    expect(values).toEqual([now.toISOString(), new Date("2026-08-25T12:00:00Z")]);
  });

  it("honors PHOTO_RETENTION_DAYS", async () => {
    const { db, executeRaw } = fakeDbWithPhotos(1);
    await runRetentionCleanup({ now, env: { PHOTO_RETENTION_DAYS: "30" } }, db);
    expect(executeRaw.mock.calls[0]?.[2]).toEqual(new Date("2026-10-24T12:00:00Z"));
  });

  it.each(["0", "-5", "36S", "1.5"])("deletes no photos when PHOTO_RETENTION_DAYS is %s", async (value) => {
    const { db, executeRaw } = fakeDbWithPhotos(9);
    const result = await runRetentionCleanup({ now, env: { PHOTO_RETENTION_DAYS: value } }, db);
    expect(executeRaw).not.toHaveBeenCalled();
    expect(result.purgedPhotoScans).toBe(0);
  });
});
