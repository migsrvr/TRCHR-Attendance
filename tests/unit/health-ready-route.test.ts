import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const prisma = { $queryRaw: vi.fn() };
const checkSchema = vi.fn();

vi.mock("@/lib/db", () => ({ prisma }));
vi.mock("@/lib/db/schema-check", () => ({ checkSchema }));

const { GET } = await import("@/app/api/v1/health/ready/route");

const SECRET = "a-real-looking-qr-secret-0123456789";
const saved = { ...process.env };

beforeEach(() => {
  vi.clearAllMocks();
  prisma.$queryRaw.mockResolvedValue([{ "?column?": 1 }]);
  checkSchema.mockResolvedValue({ ok: true });
  process.env.BETTER_AUTH_SECRET = "x".repeat(32);
  process.env.QR_SIGNING_KEYS_JSON = JSON.stringify({ k1: SECRET });
  process.env.QR_SIGNING_KEY_SECRET = "";
  process.env.QR_ACTIVE_KID = "k1";
});

afterEach(() => {
  process.env = { ...saved };
});

describe("GET /api/v1/health/ready", () => {
  it("is ready when the database, schema and QR keys are all fine", async () => {
    const response = await GET();
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.status).toBe("ready");
    expect(body.checks).toEqual({ database: true, schema: true, authSecret: true, qrKeys: true });
    expect(body.problems).toEqual({});
  });

  it("checks the QR keys properly, not only that the variable is set", async () => {
    process.env.QR_SIGNING_KEYS_JSON = JSON.stringify({ k2: SECRET });
    const response = await GET();
    expect(response.status).toBe(503);
    const body = await response.json();
    expect(body.checks.qrKeys).toBe(false);
    expect(body.problems.qrKeys).toMatch(/active key id "k1"/);
    expect(JSON.stringify(body)).not.toContain(SECRET);
  });

  it("reports a database that is behind the code", async () => {
    checkSchema.mockResolvedValue({ ok: false, reason: "Missing migrations: 0003_office_networks." });
    const response = await GET();
    expect(response.status).toBe(503);
    const body = await response.json();
    expect(body.checks.schema).toBe(false);
    expect(body.problems.schema).toBe("Missing migrations: 0003_office_networks.");
  });

  it("skips the schema check when the database cannot be reached", async () => {
    prisma.$queryRaw.mockRejectedValue(new Error("connection refused to secret-host"));
    const response = await GET();
    const body = await response.json();
    expect(body.checks).toMatchObject({ database: false, schema: false });
    expect(checkSchema).not.toHaveBeenCalled();
    expect(JSON.stringify(body)).not.toContain("secret-host");
  });
});
