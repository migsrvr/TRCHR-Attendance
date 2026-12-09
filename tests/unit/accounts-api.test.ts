import { afterEach, describe, expect, it, vi } from "vitest";

import { accountErrorMessage, createHttpAccountsApi, createMockAccountsApi } from "@/lib/accounts/api";

const input = {
  clientRequestId: "req-1",
  name: "Rina Mendoza",
  email: "rina.mendoza@school.edu.ph",
  department: "Leasing",
  requiredMinutes: 29160,
  startDate: "2026-10-26",
  endDate: null,
};

describe("accounts API", () => {
  it("creates an intern once per client request id", async () => {
    const api = createMockAccountsApi({ delayMs: 0 });
    const first = await api.createIntern(input);
    const again = await api.createIntern(input);
    expect(first.ok && again.ok && first.value.id === again.value.id).toBe(true);
  });

  it("refuses an email that already has an account", async () => {
    const api = createMockAccountsApi({ delayMs: 0 });
    const result = await api.createIntern({ ...input, clientRequestId: "req-2", email: "taken@example.com" });
    expect(result).toEqual({ ok: false, message: accountErrorMessage(409, { error: { code: "EMAIL_TAKEN" } }) });
  });

  it("maps codes to plain messages and falls back to a generic one", () => {
    expect(accountErrorMessage(409, { error: { code: "EMAIL_TAKEN" } })).toMatch(/already has an account/);
    expect(accountErrorMessage(403, null)).toMatch(/HR/);
    expect(accountErrorMessage(500, null)).toBe("Something went wrong on our side.");
  });

  it("resends a link, signs out devices and toggles an account", async () => {
    const api = createMockAccountsApi({ delayMs: 0 });
    expect((await api.resendSetupLink("rina-mendoza")).ok).toBe(true);
    expect((await api.signOutEverywhere("ana-reyes")).ok).toBe(true);
    expect(await api.setDisabled("ana-reyes", true)).toEqual({ ok: true, value: { status: "DISABLED" } });
    expect(await api.setDisabled("ana-reyes", false)).toEqual({ ok: true, value: { status: "ACTIVE" } });
  });
});

describe("accounts API over HTTP", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("shows a server error with its reference, not the connection", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: { code: "INTERNAL_ERROR", retryable: true, correlationId: "c0ffee12-3456" } }), { status: 500 }),
      ),
    );
    await expect(createHttpAccountsApi().resendSetupLink("rina")).resolves.toEqual({
      ok: false,
      message: "Something went wrong on our side. Reference c0ffee12. Try again in a moment.",
    });
  });

  it("keeps its own message for a known code", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: { code: "INTERN_BUSY", correlationId: "x" } }), { status: 409 })),
    );
    await expect(createHttpAccountsApi().deleteIntern("rina", "Rina Mendoza")).resolves.toEqual({
      ok: false,
      message: "The intern was using the app just now. Try deleting again.",
    });
  });
});
