import { beforeEach, describe, expect, it, vi } from "vitest";

const findFirst = vi.fn();
vi.mock("@/lib/db", () => ({ prisma: { internship: { findFirst } } }));
vi.mock("@/lib/auth", () => ({ auth: {} }));

const { loadActiveInternActor, loadReadableInternActor } = await import("@/lib/auth/session");

const actor = { userId: "u", email: "e", name: "n", role: "INTERN", status: "ACTIVE", sessionId: "s" } as const;
const completed = {
  id: "n",
  status: "COMPLETED",
  department: { name: "Sales" },
  office: { name: "Main", timezone: "Asia/Manila" },
};

beforeEach(() => {
  findFirst.mockReset();
  findFirst.mockImplementation(async ({ where }) => (where.status === "COMPLETED" ? completed : null));
});

describe("completed internships", () => {
  it("can still be read", async () => {
    await expect(loadReadableInternActor(actor)).resolves.toMatchObject({ internship: { status: "COMPLETED" } });
  });

  it("cannot be used to scan or file corrections", async () => {
    await expect(loadActiveInternActor(actor)).rejects.toMatchObject({ code: "NO_ACTIVE_INTERNSHIP" });
  });
});
