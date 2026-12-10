/**
 * Office Holiday Calendar module.
 *
 * Manages office-scoped full-day holidays (Philippine regular holidays,
 * special non-working days, and office closures), including one-click PH
 * preset loading. Every mutation writes an audit event and clears the
 * cross-request holidays cache immediately.
 */

import { Prisma } from "@prisma/client";

import { prisma } from "@/lib/db";
import { getCachedOfficeMetadata, invalidateHolidaysCache } from "@/lib/db/cache";
import {
  getPhHolidayPresets,
  HOLIDAY_TYPE_LABELS,
  HOLIDAY_TYPES,
  type HolidayTypeValue,
} from "@/lib/holidays/ph-presets";
import { AppError } from "@/lib/http/errors";
import { recordAuditEvent } from "@/modules/audit";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const MIN_YEAR = 2020;
const MAX_YEAR = 2100;
const MAX_NAME_LENGTH = 100;

export interface HolidayRecord {
  readonly id: string;
  readonly officeId: string;
  readonly date: string;
  readonly name: string;
  readonly type: HolidayTypeValue;
}

export interface ListHolidaysResult {
  readonly officeId: string;
  readonly officeName: string;
  readonly timeZone: string;
  readonly holidays: readonly HolidayRecord[];
  readonly availableYears: readonly number[];
}

export interface LoadPhHolidaysResult {
  readonly year: number;
  readonly added: number;
  readonly skipped: number;
  readonly holidays: readonly HolidayRecord[];
}

type OfficeClient = Pick<typeof prisma, "office">;

function isRealIsoDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function isoToUtcDate(iso: string): Date {
  return new Date(`${iso}T00:00:00Z`);
}

function utcDateToIso(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function isUniqueConstraintError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

function mapHolidayRow(row: {
  id: string;
  officeId: string;
  date: Date;
  name: string;
  type: HolidayTypeValue;
}): HolidayRecord {
  return {
    id: row.id,
    officeId: row.officeId,
    date: utcDateToIso(row.date),
    name: row.name,
    type: row.type,
  };
}

function validateHolidayFields(input: { date: string; name: string; type: HolidayTypeValue }): {
  dateIso: string;
  name: string;
  type: HolidayTypeValue;
} {
  const dateIso = input.date.trim();
  if (!isRealIsoDate(dateIso)) {
    throw new AppError(400, "INVALID_DATE", "Choose a valid calendar date (YYYY-MM-DD).", false, { field: "date" });
  }
  const name = input.name.trim();
  if (name.length === 0 || name.length > MAX_NAME_LENGTH) {
    throw new AppError(400, "INVALID_NAME", `Enter a holiday name (1 to ${MAX_NAME_LENGTH} characters).`, false, {
      field: "name",
    });
  }
  if (!HOLIDAY_TYPES.includes(input.type)) {
    throw new AppError(
      400,
      "INVALID_HOLIDAY_TYPE",
      "Choose Regular holiday, Special non-working day, or Office closure.",
      false,
      { field: "type" },
    );
  }
  return { dateIso, name, type: input.type };
}

function validateYear(year: number): void {
  if (!Number.isInteger(year) || year < MIN_YEAR || year > MAX_YEAR) {
    throw new AppError(400, "INVALID_YEAR", `Choose a year between ${MIN_YEAR} and ${MAX_YEAR}.`, false, {
      field: "year",
    });
  }
}

async function resolveOffice(
  client: OfficeClient,
  officeId?: string,
): Promise<{ readonly id: string; readonly name: string; readonly timezone: string }> {
  const office = officeId
    ? await client.office.findUnique({
        where: { id: officeId },
        select: { id: true, name: true, timezone: true },
      })
    : await client.office.findFirst({
        orderBy: { createdAt: "asc" },
        select: { id: true, name: true, timezone: true },
      });

  if (!office) {
    if (officeId) {
      throw new AppError(404, "OFFICE_NOT_FOUND", "Office not found.", false);
    }
    throw new AppError(503, "OFFICE_NOT_CONFIGURED", "No office record has been seeded yet.", false);
  }
  return office;
}

/**
 * Lists holidays for the office (all years or filtered to `year`).
 * Intentionally does NOT swallow schema-behind errors so Setup -> Holidays can
 * render `SchemaBehindNotice` via `loadUnlessSchemaBehind`.
 */
export async function listHolidays(input?: {
  readonly officeId?: string;
  readonly year?: number;
}): Promise<ListHolidaysResult> {
  if (input?.year !== undefined) {
    validateYear(input.year);
  }
  const cachedOffice = input?.officeId ? null : await getCachedOfficeMetadata();
  const office = cachedOffice
    ? { id: cachedOffice.id, name: cachedOffice.name, timezone: cachedOffice.timezone }
    : await resolveOffice(prisma, input?.officeId);
  const rows = await prisma.holiday.findMany({
    where: { officeId: office.id },
    orderBy: { date: "asc" },
    select: { id: true, officeId: true, date: true, name: true, type: true },
  });

  const mapped = rows.map(mapHolidayRow);
  const yearSet = new Set<number>();
  for (const row of mapped) {
    yearSet.add(Number(row.date.slice(0, 4)));
  }
  const availableYears = [...yearSet].sort((a, b) => a - b);
  const holidays =
    input?.year !== undefined
      ? mapped.filter((row) => row.date.startsWith(`${input.year}-`))
      : mapped;

  return {
    officeId: office.id,
    officeName: office.name,
    timeZone: office.timezone,
    holidays,
    availableYears,
  };
}

export async function createHoliday(input: {
  readonly actorId: string;
  readonly officeId?: string;
  readonly date: string;
  readonly name: string;
  readonly type: HolidayTypeValue;
  readonly correlationId: string;
}): Promise<HolidayRecord> {
  const { dateIso, name, type } = validateHolidayFields(input);

  const created = await prisma.$transaction(async (tx) => {
    const office = await resolveOffice(tx, input.officeId);

    let row;
    try {
      row = await tx.holiday.create({
        data: {
          officeId: office.id,
          date: isoToUtcDate(dateIso),
          name,
          type,
          createdById: input.actorId,
        },
        select: { id: true, officeId: true, date: true, name: true, type: true },
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new AppError(409, "DUPLICATE_HOLIDAY", "A holiday is already listed on that date.", false);
      }
      throw error;
    }

    const record = mapHolidayRow(row);
    await recordAuditEvent(tx, {
      actorId: input.actorId,
      action: "holiday.created",
      resourceType: "holiday",
      resourceId: record.id,
      afterValues: {
        date: record.date,
        name: record.name,
        type: record.type,
        summary: `Added ${record.name} (${record.date}, ${HOLIDAY_TYPE_LABELS[record.type]})`,
      },
      correlationId: input.correlationId,
    });

    return record;
  });

  invalidateHolidaysCache();
  return created;
}

export async function updateHoliday(input: {
  readonly actorId: string;
  readonly id: string;
  readonly date: string;
  readonly name: string;
  readonly type: HolidayTypeValue;
  readonly correlationId: string;
}): Promise<HolidayRecord> {
  const { dateIso, name, type } = validateHolidayFields(input);

  const updated = await prisma.$transaction(async (tx) => {
    const existing = await tx.holiday.findUnique({
      where: { id: input.id },
      select: { id: true, officeId: true, date: true, name: true, type: true },
    });
    if (!existing) {
      throw new AppError(404, "HOLIDAY_NOT_FOUND", "Holiday not found.", false);
    }

    let row;
    try {
      row = await tx.holiday.update({
        where: { id: existing.id },
        data: {
          date: isoToUtcDate(dateIso),
          name,
          type,
        },
        select: { id: true, officeId: true, date: true, name: true, type: true },
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new AppError(409, "DUPLICATE_HOLIDAY", "A holiday is already listed on that date.", false);
      }
      throw error;
    }

    const before = mapHolidayRow(existing);
    const after = mapHolidayRow(row);
    await recordAuditEvent(tx, {
      actorId: input.actorId,
      action: "holiday.updated",
      resourceType: "holiday",
      resourceId: after.id,
      beforeValues: {
        date: before.date,
        name: before.name,
        type: before.type,
      },
      afterValues: {
        date: after.date,
        name: after.name,
        type: after.type,
        summary: `Updated ${after.name} (${after.date}, ${HOLIDAY_TYPE_LABELS[after.type]})`,
      },
      correlationId: input.correlationId,
    });

    return after;
  });

  invalidateHolidaysCache();
  return updated;
}

export async function deleteHoliday(input: {
  readonly actorId: string;
  readonly id: string;
  readonly correlationId: string;
}): Promise<{ readonly id: string }> {
  const deleted = await prisma.$transaction(async (tx) => {
    const existing = await tx.holiday.findUnique({
      where: { id: input.id },
      select: { id: true, officeId: true, date: true, name: true, type: true },
    });
    if (!existing) {
      throw new AppError(404, "HOLIDAY_NOT_FOUND", "Holiday not found.", false);
    }

    await tx.holiday.delete({ where: { id: existing.id } });

    const before = mapHolidayRow(existing);
    await recordAuditEvent(tx, {
      actorId: input.actorId,
      action: "holiday.deleted",
      resourceType: "holiday",
      resourceId: before.id,
      beforeValues: {
        date: before.date,
        name: before.name,
        type: before.type,
      },
      afterValues: {
        summary: `Deleted ${before.name} (${before.date})`,
      },
      correlationId: input.correlationId,
    });

    return { id: before.id };
  });

  invalidateHolidaysCache();
  return deleted;
}

export async function loadPhHolidaysForYear(input: {
  readonly actorId: string;
  readonly officeId?: string;
  readonly year: number;
  readonly correlationId: string;
}): Promise<LoadPhHolidaysResult> {
  validateYear(input.year);
  const presets = getPhHolidayPresets(input.year);
  const yearStart = isoToUtcDate(`${input.year}-01-01`);
  const yearEnd = isoToUtcDate(`${input.year}-12-31`);

  const result = await prisma.$transaction(async (tx) => {
    const office = await resolveOffice(tx, input.officeId);

    const existingRows = await tx.holiday.findMany({
      where: {
        officeId: office.id,
        date: { gte: yearStart, lte: yearEnd },
      },
      select: { date: true },
    });
    const existingDates = new Set(existingRows.map((row) => utcDateToIso(row.date)));
    const missing = presets.filter((preset) => !existingDates.has(preset.date));

    let added = 0;
    if (missing.length > 0) {
      const created = await tx.holiday.createMany({
        data: missing.map((preset) => ({
          officeId: office.id,
          date: isoToUtcDate(preset.date),
          name: preset.name,
          type: preset.type,
          createdById: input.actorId,
        })),
        skipDuplicates: true,
      });
      added = created.count;
    }
    const skipped = presets.length - added;

    const yearRows = await tx.holiday.findMany({
      where: {
        officeId: office.id,
        date: { gte: yearStart, lte: yearEnd },
      },
      orderBy: { date: "asc" },
      select: { id: true, officeId: true, date: true, name: true, type: true },
    });

    await recordAuditEvent(tx, {
      actorId: input.actorId,
      action: "holiday.presets_loaded",
      resourceType: "holiday",
      resourceId: office.id,
      afterValues: {
        year: input.year,
        added,
        skipped,
        summary: `Loaded ${input.year} PH holidays (${added} added, ${skipped} skipped)`,
      },
      correlationId: input.correlationId,
    });

    return {
      year: input.year,
      added,
      skipped,
      holidays: yearRows.map(mapHolidayRow),
    };
  });

  invalidateHolidaysCache();
  return result;
}
