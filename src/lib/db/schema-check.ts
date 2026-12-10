/**
 * Is the database schema as new as the code? Used by /api/v1/health/ready, the
 * check to run after every deploy. Migrations are applied by hand
 * (`npm run prisma:deploy`), so code can reach production before its migration.
 */

import { Prisma, type PrismaClient } from "@prisma/client";

import { isSchemaBehindError } from "@/lib/db/schema-errors";

/**
 * Every folder in prisma/migrations, in order. A unit test keeps this list in
 * step with the folders, so a new migration must be added here.
 */
export const EXPECTED_MIGRATIONS = [
  "0000_init_schema",
  "0001_init_constraints",
  "0002_it_role",
  "0003_office_networks",
  "0004_query_indexes",
  "0005_policy_session_index",
  "0006_office_holidays",
] as const;

export type SchemaCheck = { readonly ok: true } | { readonly ok: false; readonly reason: string };

/** "table.column" for every column the Prisma schema maps, by database name. */
export function expectedColumns(): string[] {
  return Prisma.dmmf.datamodel.models.flatMap((model) => {
    const table = model.dbName ?? model.name;
    return model.fields
      .filter((field) => field.kind === "scalar" || field.kind === "enum")
      .map((field) => `${table}.${field.dbName ?? field.name}`);
  });
}

/** Missing migrations or columns; extra ones (a database ahead of the code) are fine. */
export function compareSchema(found: { applied: readonly string[]; columns: readonly string[] }): SchemaCheck {
  const applied = new Set(found.applied);
  const columns = new Set(found.columns);
  const missingMigrations = EXPECTED_MIGRATIONS.filter((name) => !applied.has(name));
  const missingColumns = expectedColumns().filter((name) => !columns.has(name));
  const parts: string[] = [];
  if (missingMigrations.length) parts.push(`Missing migrations: ${missingMigrations.join(", ")}.`);
  if (missingColumns.length) parts.push(`Missing columns: ${missingColumns.join(", ")}.`);
  return parts.length ? { ok: false, reason: parts.join(" ") } : { ok: true };
}

export async function checkSchema(client: Pick<PrismaClient, "$queryRaw">): Promise<SchemaCheck> {
  try {
    const [applied, columns] = await Promise.all([
      client.$queryRaw<{ migration_name: string }[]>`
        SELECT migration_name FROM "_prisma_migrations"
        WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`,
      client.$queryRaw<{ table_name: string; column_name: string }[]>`
        SELECT table_name, column_name FROM information_schema.columns
        WHERE table_schema = current_schema()`,
    ]);
    return compareSchema({
      applied: applied.map((row) => row.migration_name),
      columns: columns.map((row) => `${row.table_name}.${row.column_name}`),
    });
  } catch (error) {
    return {
      ok: false,
      reason: isSchemaBehindError(error) ? "No migration history: run the migrations." : "Could not read the schema.",
    };
  }
}
