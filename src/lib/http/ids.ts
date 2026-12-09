/**
 * Checks for ids and versions taken from the URL path, before they reach the
 * database. Ids are UUID columns: Prisma throws on a malformed one, which used
 * to answer 500. A value that can't name a record is simply "not found".
 *
 * Call these after the sign-in check, so a signed-out caller still gets 401.
 */

import { AppError } from "@/lib/http/errors";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Largest value of a PostgreSQL `integer` column (policy versions). */
const INT4_MAX = 2_147_483_647;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value);
}

function notFound(): AppError {
  return new AppError(404, "NOT_FOUND", "Not found.", false);
}

/** A record id from the path, or a 404. */
export function requireIdParam(value: string): string {
  if (!isUuid(value)) throw notFound();
  return value;
}

/** An office id from the path: a UUID or the word `default` (the main office). */
export function requireOfficeParam(value: string): string {
  if (value === "default") return value;
  return requireIdParam(value);
}

/** A policy version from the path: a positive whole number the column can hold, or a 404. */
export function requireVersionParam(value: string): number {
  if (!/^[1-9]\d{0,9}$/.test(value)) throw notFound();
  const version = Number(value);
  if (version > INT4_MAX) throw notFound();
  return version;
}
