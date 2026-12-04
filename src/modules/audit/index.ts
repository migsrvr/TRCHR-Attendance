/**
 * Append-only Audit module (Technical Design v1.0 sections 3, 10, 12, 13).
 *
 * Strips sensitive values (coordinates, passwords, tokens, raw correction prose)
 * before storing audit before/after snapshots. Never modifies or deletes rows.
 */

import type { Prisma, PrismaClient } from "@prisma/client";

import { officeLocalToUtc } from "@/domain/calculation/engine";

import { prisma } from "@/lib/db";
import { AppError } from "@/lib/http/errors";
import { addDays } from "@/lib/ui/dtr";
import { formatClock, officeDateIso } from "@/lib/ui/format";
import type { AuditCategory, AuditEntryVM, AuditLogVM } from "@/lib/ui/view-models";

export type DbClient = PrismaClient | Prisma.TransactionClient;

const AUDIT_STRIP_KEY =
  /password|secret|token|cookie|authorization|latitude|longitude|coords|coordinates|locationevidence|explanation|reason|apikey|api_key/i;

export function redactAuditValues(value: unknown, depth = 0): Prisma.InputJsonValue | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value === "boolean" || typeof value === "number" || typeof value === "string") {
    return value;
  }
  if (value instanceof Date) return value.toISOString();
  if (depth > 6) return "[DEPTH_LIMIT]";
  if (Array.isArray(value)) {
    return value
      .map((item) => (item === null ? null : redactAuditValues(item, depth + 1)))
      .filter((item): item is Prisma.InputJsonValue | null => item !== undefined);
  }
  if (typeof value === "object") {
    const out: Record<string, Prisma.InputJsonValue | null> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (AUDIT_STRIP_KEY.test(key)) continue;
      if (entry === null) {
        out[key] = null;
        continue;
      }
      const cleaned = redactAuditValues(entry, depth + 1);
      if (cleaned !== undefined) {
        out[key] = cleaned;
      }
    }
    return out;
  }
  return String(value);
}

export interface RecordAuditEventInput {
  readonly actorId?: string | null;
  readonly action: string;
  readonly resourceType: string;
  readonly resourceId?: string | null;
  readonly beforeValues?: unknown;
  readonly afterValues?: unknown;
  readonly correlationId: string;
}

export async function recordAuditEvent(db: DbClient, input: RecordAuditEventInput): Promise<void> {
  const beforeValues = redactAuditValues(input.beforeValues);
  const afterValues = redactAuditValues(input.afterValues);
  await db.auditEvent.create({
    data: {
      actorId: input.actorId ?? null,
      action: input.action,
      resourceType: input.resourceType,
      resourceId: input.resourceId ?? null,
      ...(beforeValues !== undefined ? { beforeValues } : {}),
      ...(afterValues !== undefined ? { afterValues } : {}),
      correlationId: input.correlationId,
    },
  });
}

export const MAX_AUDIT_EXPORT_ROWS = 10_000;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

const VALID_CATEGORIES: readonly AuditCategory[] = [
  "office",
  "qr",
  "policy",
  "accounts",
  "corrections",
  "attendance",
];

function categoryForResource(resourceType: string, action: string): AuditCategory {
  if (resourceType === "office" || action.startsWith("office.")) return "office";
  if (resourceType === "qr_checkpoint" || action.startsWith("checkpoint.")) return "qr";
  if (resourceType === "policy" || resourceType === "attendance_policy_version" || action.startsWith("policy.")) {
    return "policy";
  }
  if (
    resourceType === "correction_request" ||
    resourceType === "hr_review" ||
    action.startsWith("correction.") ||
    action.startsWith("review.")
  ) {
    return "corrections";
  }
  if (
    resourceType === "attendance_session" ||
    resourceType === "attendance_scan" ||
    resourceType === "report" ||
    action.startsWith("attendance.") ||
    action.startsWith("dtr.")
  ) {
    return "attendance";
  }
  return "accounts";
}

function recordHref(resourceType: string, resourceId: string | null): string | undefined {
  if (!resourceId) return undefined;
  switch (resourceType) {
    case "user":
    case "internship":
      return `/hr/interns/${resourceId}`;
    case "correction_request":
      return `/hr/reviews/${resourceId}`;
    case "attendance_session":
      return `/hr/attendance?session=${encodeURIComponent(resourceId)}`;
    case "office":
    case "qr_checkpoint":
      return "/hr/setup";
    case "attendance_policy_version":
    case "policy":
      return "/hr/setup/policies";
    case "department":
      return "/hr/setup/departments";
    default:
      return undefined;
  }
}

function summarizeChange(beforeValues: unknown, afterValues: unknown, action: string): string {
  const after = typeof afterValues === "object" && afterValues !== null ? (afterValues as Record<string, unknown>) : null;
  if (after && typeof after.summary === "string") return after.summary;
  if (after) {
    const pairs = Object.entries(after)
      .filter(([, v]) => v !== null && v !== undefined && typeof v !== "object")
      .slice(0, 3)
      .map(([k, v]) => `${k}: ${String(v)}`);
    if (pairs.length > 0) return pairs.join(" · ");
  }
  const before = typeof beforeValues === "object" && beforeValues !== null ? (beforeValues as Record<string, unknown>) : null;
  if (before) {
    return `Updated from ${Object.keys(before).slice(0, 3).join(", ")}`;
  }
  return action;
}

function buildDetail(
  beforeValues: unknown,
  afterValues: unknown,
  correlationId: string,
): AuditEntryVM["detail"] | undefined {
  const before = typeof beforeValues === "object" && beforeValues !== null ? (beforeValues as Record<string, unknown>) : null;
  const after = typeof afterValues === "object" && afterValues !== null ? (afterValues as Record<string, unknown>) : null;
  if (!before && !after) return undefined;
  const keys = Array.from(new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})]));
  const rows = keys
    .filter((key) => key !== "summary")
    .map((key) => ({
      label: key,
      before: before && key in before ? String(before[key] ?? "—") : "—",
      after: after && key in after ? String(after[key] ?? "—") : "—",
    }))
    .filter((row) => row.before !== row.after);

  if (rows.length === 0) return undefined;
  return {
    rows,
    facts: [{ label: "Correlation ID", value: correlationId }],
  };
}

/** Set by `deleteIntern` on the rows a deleted intern wrote, whose actor link is gone. */
function actorLabelOf(afterValues: unknown): string | null {
  const label = (afterValues as Record<string, unknown> | null)?.actorLabel;
  return typeof label === "string" ? label : null;
}

function withoutActorLabel(afterValues: unknown): unknown {
  if (typeof afterValues !== "object" || afterValues === null || !("actorLabel" in afterValues)) return afterValues;
  const { actorLabel: _actorLabel, ...rest } = afterValues as Record<string, unknown>;
  return Object.keys(rest).length > 0 ? rest : null;
}

/** "type:id" of linked records that no longer exist (a deleted intern), so they get no dead link. */
async function missingRecords(rows: readonly { resourceType: string; resourceId: string | null }[]): Promise<Set<string>> {
  const idsOf = (...types: string[]) => [
    ...new Set(rows.filter((row) => types.includes(row.resourceType) && row.resourceId).map((row) => row.resourceId!)),
  ];
  const userIds = idsOf("user");
  const internshipIds = idsOf("internship");
  const requestIds = idsOf("correction_request");
  const sessionIds = idsOf("attendance_session");
  const uuids = (ids: string[]) => ids.filter((id) => UUID.test(id));
  const [users, internships, requests, sessions] = await Promise.all([
    userIds.length ? prisma.user.findMany({ where: { id: { in: uuids(userIds) } }, select: { id: true } }) : [],
    internshipIds.length ? prisma.internship.findMany({ where: { id: { in: uuids(internshipIds) } }, select: { id: true } }) : [],
    requestIds.length ? prisma.correctionRequest.findMany({ where: { id: { in: uuids(requestIds) } }, select: { id: true } }) : [],
    sessionIds.length ? prisma.attendanceSession.findMany({ where: { id: { in: uuids(sessionIds) } }, select: { id: true } }) : [],
  ]);
  const missing = new Set<string>();
  const mark = (type: string, ids: string[], found: { id: string }[]) => {
    const present = new Set(found.map((row) => row.id));
    for (const id of ids) if (!present.has(id)) missing.add(`${type}:${id}`);
  };
  mark("user", userIds, users);
  mark("internship", internshipIds, internships);
  mark("correction_request", requestIds, requests);
  mark("attendance_session", sessionIds, sessions);
  return missing;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function listAuditEntries(filters: {
  readonly query?: string;
  readonly who?: string;
  readonly category?: string;
  readonly from?: string;
  readonly to?: string;
  readonly cursor?: string;
  readonly limit?: number;
  /** Every matching row for the CSV export, or an error if there are too many. */
  readonly exportAll?: boolean;
}): Promise<AuditLogVM & { readonly nextCursor: string | null; readonly timeZone: string }> {
  const office = await prisma.office.findFirst({ select: { timezone: true } });
  const timeZone = office?.timezone ?? "Asia/Manila";

  const query = (filters.query ?? "").trim();
  const who = filters.who === "hr" || filters.who === "system" ? filters.who : "anyone";
  const category: AuditCategory | "all" = VALID_CATEGORIES.includes(filters.category as AuditCategory)
    ? (filters.category as AuditCategory)
    : "all";
  const limit = Math.min(Math.max(filters.limit ?? 100, 1), 500);

  const where: Prisma.AuditEventWhereInput = {};
  if (who === "system") where.actorId = null;
  if (who === "hr") where.actor = { role: { in: ["HR", "IT"] } };
  // The dates are office days, not UTC days.
  const from = ISO_DATE.test(filters.from ?? "") ? filters.from : undefined;
  const to = ISO_DATE.test(filters.to ?? "") ? filters.to : undefined;
  if (from || to) {
    where.occurredAtUtc = {
      ...(from ? { gte: officeLocalToUtc(from, "00:00", timeZone) } : {}),
      ...(to ? { lt: officeLocalToUtc(addDays(to, 1), "00:00", timeZone) } : {}),
    };
  }

  const needle = query.toLowerCase();
  // Category and search text are derived from each row, so they are applied here, before paging.
  const filtered = Boolean(needle) || category !== "all";
  const readAll = filtered || Boolean(filters.exportAll);

  const [count, rows] = await Promise.all([
    prisma.auditEvent.count({ where }),
    prisma.auditEvent.findMany({
      where,
      include: { actor: { select: { name: true, role: true } } },
      orderBy: [{ occurredAtUtc: "desc" }, { id: "desc" }],
      take: readAll ? MAX_AUDIT_EXPORT_ROWS : limit + 1,
      ...(filters.cursor && !readAll ? { cursor: { id: filters.cursor }, skip: 1 } : {}),
    }),
  ]);

  if (filters.exportAll && count > MAX_AUDIT_EXPORT_ROWS) {
    throw new AppError(
      422,
      "EXPORT_TOO_LARGE",
      `The export is over ${MAX_AUDIT_EXPORT_ROWS} rows. Narrow the dates and try again.`,
      false,
    );
  }

  const missing = await missingRecords(rows);
  const matches = rows
    .map((row): AuditEntryVM => {
      const after = withoutActorLabel(row.afterValues);
      const cat = categoryForResource(row.resourceType, row.action);
      const datePart = officeDateIso(row.occurredAtUtc, timeZone);
      const timePart = formatClock(row.occurredAtUtc, timeZone);
      const label = row.resourceId ? `${row.resourceType} · ${row.resourceId.slice(0, 8)}` : row.resourceType;
      return {
        id: row.id,
        at: `${datePart} ${timePart}`,
        actor: row.actor
          ? { kind: "hr", name: row.actor.role === "IT" ? `${row.actor.name} (IT)` : row.actor.name }
          : { kind: "system", name: actorLabelOf(row.afterValues) ?? "System" },
        action: row.action,
        category: cat,
        record: {
          label,
          href: missing.has(`${row.resourceType}:${row.resourceId}`) ? undefined : recordHref(row.resourceType, row.resourceId),
        },
        change: summarizeChange(row.beforeValues, after, row.action),
        detail: buildDetail(row.beforeValues, after, row.correlationId),
      };
    })
    .filter((entry) => {
      if (category !== "all" && entry.category !== category) return false;
      if (!needle) return true;
      return `${entry.record.label} ${entry.action} ${entry.change} ${entry.actor.name}`
        .toLowerCase()
        .includes(needle);
    });

  const offset = readAll && filters.cursor ? matches.findIndex((entry) => entry.id === filters.cursor) + 1 : 0;
  const entries = filters.exportAll ? matches : matches.slice(offset, offset + limit);
  const hasMore = !filters.exportAll && (readAll ? matches.length > offset + limit : rows.length > limit);
  const nextCursor = hasMore ? (entries.at(-1)?.id ?? null) : null;

  const search = new URLSearchParams();
  if (query) search.set("q", query);
  if (who !== "anyone") search.set("who", who);
  if (category !== "all") search.set("category", category);
  if (filters.from) search.set("from", filters.from);
  if (filters.to) search.set("to", filters.to);

  return {
    query,
    who,
    category,
    entries,
    total: filtered ? matches.length : count,
    exportHref: `/hr/audit/export${search.size ? `?${search}` : ""}`,
    nextCursor,
    timeZone,
  };
}
