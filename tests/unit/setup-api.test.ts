import { afterEach, describe, expect, it, vi } from "vitest";

import { createHttpSetupApi, createMockSetupApi, setupErrorMessage } from "@/lib/setup/api";

describe("setup API", () => {
  it("refuses a duplicate department name, ignoring case and spaces", async () => {
    const api = createMockSetupApi({ delayMs: 0, existingNames: ["Marketing"] });
    expect(await api.addDepartment(" marketing ")).toEqual({ ok: false, message: setupErrorMessage(409, { error: { code: "NAME_TAKEN" } }) });
    expect(await api.addDepartment("Property Management")).toEqual({ ok: true, value: { id: "dept-property-management" } });
    expect((await api.addDepartment("Property Management")).ok).toBe(false);
  });

  it("maps locked versions, revoked checkpoints, and permissions to plain messages", () => {
    expect(setupErrorMessage(409, { error: { code: "VERSION_LOCKED" } })).toMatch(/locked/);
    expect(setupErrorMessage(409, { error: { code: "ALREADY_REVOKED" } })).toMatch(/revoked/i);
    expect(setupErrorMessage(403, null)).toMatch(/Only HR/);
    expect(setupErrorMessage(500, null)).toBe("Something went wrong on our side.");
    // A bad office network names the entry, as the server says.
    const bad = '"03.0.113.7" is not an internet address or a range of at least /16 (IPv4) or /48 (IPv6).';
    expect(setupErrorMessage(400, { error: { code: "INVALID_NETWORK", message: bad } })).toBe(bad);
    expect(setupErrorMessage(400, { error: { code: "INVALID_NETWORK" } })).toMatch(/office Wi-Fi/);
  });

  it("creates, bulk-rotates, and revokes checkpoints in mock mode", async () => {
    const api = createMockSetupApi({ delayMs: 0 });
    const created = await api.createCheckpoint({ name: "3rd floor reception", action: "TIME_IN", expiresInDays: 30 });
    expect(created.ok).toBe(true);
    if (created.ok) {
      expect(created.value.action).toBe("IN");
      expect(created.value.codeVersion).toBe(1);
      const revoked = await api.revokeCheckpoint(created.value.id);
      expect(revoked.ok).toBe(true);
    }
    const rotatedAll = await api.rotateAllCheckpoints({ expiresInDays: 30 });
    expect(rotatedAll.ok).toBe(true);
    if (rotatedAll.ok) {
      expect(rotatedAll.value.rotatedCount).toBe(2);
    }
    expect(setupErrorMessage(404, { error: { code: "NO_ACTIVE_CHECKPOINTS" } })).toMatch(/no active QR/i);
  });

  it("creates, edits, deletes holidays and loads PH presets idempotently in mock mode", async () => {
    const api = createMockSetupApi({
      delayMs: 0,
      existingHolidays: [{ id: "h1", date: "2026-01-01", name: "New Year's Day", type: "REGULAR" }],
    });
    expect(setupErrorMessage(409, { error: { code: "DUPLICATE_HOLIDAY" } })).toBe(
      "A holiday is already listed on that date.",
    );

    const dup = await api.createHoliday({ date: "2026-01-01", name: "Another", type: "OFFICE_CLOSURE" });
    expect(dup).toEqual({ ok: false, message: "A holiday is already listed on that date." });

    const created = await api.createHoliday({ date: "2026-07-15", name: "Typhoon suspension", type: "OFFICE_CLOSURE" });
    expect(created.ok).toBe(true);
    if (created.ok) {
      const updated = await api.updateHoliday(created.value.id, {
        date: "2026-07-16",
        name: "Weather closure",
        type: "OFFICE_CLOSURE",
      });
      expect(updated.ok).toBe(true);
      const deleted = await api.deleteHoliday(created.value.id);
      expect(deleted).toEqual({ ok: true, value: { id: created.value.id } });
    }

    const presets = await api.loadPhHolidays(2026);
    expect(presets.ok).toBe(true);
    if (presets.ok) {
      expect(presets.value.added).toBe(16);
      expect(presets.value.skipped).toBe(1);
    }
  });
});

describe("setup API over HTTP", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("reports a 400 validation error as a server reply with its reference", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: { code: "VALIDATION_ERROR", retryable: false } }), {
          status: 400,
          headers: { "X-Correlation-Id": "9a8b7c6d5e4f" },
        }),
      ),
    );
    await expect(createHttpSetupApi().addDepartment("Leasing")).resolves.toEqual({
      ok: false,
      message: "Something went wrong on our side. Reference 9a8b7c6d.",
    });
  });

  it("names the field a 400 refused, and passes on policy and setup problems", () => {
    const issues = (path: string) => ({ error: { code: "VALIDATION_ERROR", details: { issues: [{ path, message: "Invalid" }] } } });
    expect(setupErrorMessage(400, issues("rules.breakWindow.end"))).toBe("Check the break window end.");
    expect(setupErrorMessage(400, issues("fromIso"))).toBe("Check the date it applies from.");
    expect(setupErrorMessage(400, issues("somethingNew"))).toBe("Check the somethingNew field.");
    expect(
      setupErrorMessage(400, { error: { code: "INVALID_POLICY", message: "The schedule must end after it starts." } }),
    ).toBe("The schedule must end after it starts.");
    expect(setupErrorMessage(503, { error: { code: "QR_KEYS_NOT_SET" } })).toBe("QR signing keys are not set up. Tell IT.");
    expect(setupErrorMessage(503, { error: { code: "SCHEMA_BEHIND" } })).toBe("The database needs an update. Tell IT.");
  });

  it("shows the server's wording for a bad office network", async () => {
    const bad = '"10.0.0.0/8" is not a range of at least /16.';
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: { code: "INVALID_NETWORK", message: bad } }), { status: 400 })),
    );
    await expect(createHttpSetupApi().saveOffice({ radiusM: 60, maxAccuracyM: 50 })).resolves.toEqual({ ok: false, message: bad });
  });
});
