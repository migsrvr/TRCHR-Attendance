import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";

import { compareSchema, EXPECTED_MIGRATIONS, expectedColumns } from "@/lib/db/schema-check";
import { isSchemaBehindError } from "@/lib/db/schema-errors";

const MIGRATIONS_DIR = fileURLToPath(new URL("../../prisma/migrations", import.meta.url));

describe("database schema check", () => {
  it("knows every migration folder, in order", () => {
    const folders = readdirSync(MIGRATIONS_DIR, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
    expect([...EXPECTED_MIGRATIONS]).toEqual(folders);
  });

  it("expects the columns the code reads, by their database names", () => {
    expect(expectedColumns()).toContain("office.allowed_networks");
    expect(expectedColumns()).toContain("office.timezone");
  });

  it("is ok when every migration is applied and every column exists", () => {
    const columns = expectedColumns();
    expect(compareSchema({ applied: [...EXPECTED_MIGRATIONS, "9999_later"], columns })).toEqual({ ok: true });
  });

  it("names missing migrations and columns, nothing else", () => {
    const applied = EXPECTED_MIGRATIONS.filter((name) => name !== "0003_office_networks");
    const columns = expectedColumns().filter((name) => name !== "office.allowed_networks");
    expect(compareSchema({ applied, columns })).toEqual({
      ok: false,
      reason: "Missing migrations: 0003_office_networks. Missing columns: office.allowed_networks.",
    });
  });

  it("recognises a missing column or table from Prisma and from raw SQL", () => {
    const known = (code: string, meta?: Record<string, unknown>) =>
      new Prisma.PrismaClientKnownRequestError("x", { code, clientVersion: "6", meta });
    expect(isSchemaBehindError(known("P2022", { column: "office.allowed_networks" }))).toBe(true);
    expect(isSchemaBehindError(known("P2021"))).toBe(true);
    expect(isSchemaBehindError(known("P2010", { code: "42703" }))).toBe(true);
    expect(isSchemaBehindError(known("P2002"))).toBe(false);
    expect(isSchemaBehindError(new Error("column \"x\" does not exist"))).toBe(false);
    expect(isSchemaBehindError(null)).toBe(false);
  });
});
