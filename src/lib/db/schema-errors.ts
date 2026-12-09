/**
 * Recognises a database that is behind the code: a column or table the code
 * reads does not exist yet because a migration was not applied.
 */

import { Prisma } from "@prisma/client";

/** PostgreSQL: undefined_column, undefined_table. */
const PG_MISSING = new Set(["42703", "42P01"]);

/**
 * For pages: the loaded data, or `{ schemaBehind: true }` when the database is
 * behind the code, so the page can say so instead of showing a bare error.
 */
export async function loadUnlessSchemaBehind<T>(load: Promise<T>): Promise<{ data: T } | { schemaBehind: true }> {
  try {
    return { data: await load };
  } catch (error) {
    if (isSchemaBehindError(error)) return { schemaBehind: true };
    throw error;
  }
}

export function isSchemaBehindError(error: unknown): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return false;
  // P2022: column missing, P2021: table missing.
  if (error.code === "P2022" || error.code === "P2021") return true;
  // Raw queries report the PostgreSQL code.
  const pgCode = (error.meta as { code?: unknown } | undefined)?.code;
  return error.code === "P2010" && typeof pgCode === "string" && PG_MISSING.has(pgCode);
}
