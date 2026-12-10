/**
 * Client-side Setup actions for HR (harmonized under /api/v1/hr/*).
 * Every change is written to the audit log server-side.
 */

import { getPhHolidayPresets, type HolidayTypeValue } from "@/lib/holidays/ph-presets";
import { sendJson, serverErrorMessage, type ApiResult } from "@/lib/http/client-fetch";
import type { PolicyRules } from "@/lib/ui/policy";
import { QR_KEYS_NOT_SET_MESSAGE, SCHEMA_BEHIND_MESSAGE } from "@/lib/ui/setup-messages";
import type { HolidayVM } from "@/lib/ui/view-models";

export type { ApiResult };

export interface SaveOfficeInput {
  officeId?: string;
  expectedConfigVersion?: number;
  radiusM: number;
  maxAccuracyM: number;
  latitude?: number;
  longitude?: number;
  timezone?: string;
  /** Office public addresses or ranges; sent only when changed. */
  allowedNetworks?: string[];
}

export interface CreateCheckpointInput {
  officeId?: string;
  name: string;
  action: "TIME_IN" | "TIME_OUT";
  expiresInDays?: number;
}

export interface CreatedCheckpoint {
  id: string;
  name: string;
  action: "IN" | "OUT";
  codeVersion: number;
  expiresIso: string;
}

export interface SaveHolidayInput {
  date: string;
  name: string;
  type: HolidayTypeValue;
}

export interface LoadPhHolidaysResponse {
  year: number;
  added: number;
  skipped: number;
  holidays: HolidayVM[];
}

export interface SetupApi {
  saveOffice(input: SaveOfficeInput): Promise<ApiResult<{ settingsVersion: number }>>;
  createCheckpoint(input: CreateCheckpointInput): Promise<ApiResult<CreatedCheckpoint>>;
  rotateCheckpoint(checkpointId: string, options?: { expiresInDays?: number }): Promise<ApiResult<{ codeVersion: number }>>;
  rotateAllCheckpoints(options?: { officeId?: string; expiresInDays?: number }): Promise<ApiResult<{ rotatedCount: number; expiresIso: string }>>;
  revokeCheckpoint(checkpointId: string): Promise<ApiResult<{ id: string; revokedIso: string }>>;
  createPolicyDraft(officeId?: string, fromVersion?: number): Promise<ApiResult<{ version: number }>>;
  savePolicyDraft(input: {
    officeId?: string;
    version: number;
    fromIso: string;
    rules: PolicyRules;
  }): Promise<ApiResult<{ savedAt: string }>>;
  publishPolicy(version: number, officeId?: string): Promise<ApiResult<{ version: number }>>;
  addDepartment(name: string): Promise<ApiResult<{ id: string }>>;
  renameDepartment(id: string, name: string): Promise<ApiResult<{ id: string }>>;
  setDepartmentActive(id: string, active: boolean): Promise<ApiResult<{ active: boolean }>>;
  createHoliday(input: SaveHolidayInput): Promise<ApiResult<HolidayVM>>;
  updateHoliday(id: string, input: SaveHolidayInput): Promise<ApiResult<HolidayVM>>;
  deleteHoliday(id: string): Promise<ApiResult<{ id: string }>>;
  loadPhHolidays(year: number): Promise<ApiResult<LoadPhHolidaysResponse>>;
}

const MESSAGES: Record<string, string> = {
  NAME_TAKEN: "A department already has that name. Names must be unique.",
  VERSION_LOCKED: "That version is in use, so it's locked. Start a new draft instead.",
  START_IN_PAST: "A new version can't start before tomorrow. Pick a later date.",
  STALE_VERSION: "Settings were updated by someone else. Refresh the page and try again.",
  ALREADY_REVOKED: "That checkpoint is already revoked.",
  CHECKPOINT_REVOKED: "That checkpoint is revoked and can't be rotated.",
  NO_ACTIVE_CHECKPOINTS: "There are no active QR checkpoints to rotate.",
  FORBIDDEN: "Only HR can change setup. Sign in with an HR account.",
  INVALID_NETWORK: "Check the office Wi-Fi addresses: one internet address or range per line.",
  INVALID_POLICY: "Check the policy fields.",
  INVALID_DATE: "Check the date it applies from.",
  DUPLICATE_HOLIDAY: "A holiday is already listed on that date.",
  HOLIDAY_NOT_FOUND: "That holiday could not be found. Refresh the page and try again.",
  INVALID_NAME: "Enter a holiday name (1 to 100 characters).",
  INVALID_HOLIDAY_TYPE: "Choose Regular holiday, Special non-working day, or Office closure.",
  INVALID_YEAR: "Choose a valid year.",
  QR_KEYS_NOT_SET: QR_KEYS_NOT_SET_MESSAGE,
  SCHEMA_BEHIND: SCHEMA_BEHIND_MESSAGE,
};

/** Errors whose server message names what to fix, shown as the server wrote it. */
const SERVER_WORDED = new Set(["INVALID_NETWORK", "INVALID_POLICY"]);

/** Plain names for the request fields a 400 can point at. */
const FIELD_NAMES: Record<string, string> = {
  fromIso: "the date it applies from",
  "rules.workdays": "the workdays",
  "rules.start": "the start time",
  "rules.end": "the end time",
  "rules.breakMinutes": "the break minutes",
  "rules.breakWindow.start": "the break window start",
  "rules.breakWindow.end": "the break window end",
  "rules.gapCountsTowardBreak": "the break gap setting",
  "rules.capMinutes": "the daily cap",
  "rules.rounding": "the rounding",
  radiusM: "the radius",
  maxAccuracyM: "the max accuracy",
  latitude: "the latitude",
  longitude: "the longitude",
  timezone: "the time zone",
  allowedNetworks: "the office Wi-Fi addresses",
  name: "the name",
  date: "the date",
  type: "the holiday type",
  year: "the year",
  action: "Time in or Time out",
  expiresInDays: "the days the code is valid",
};

/** "Check the start time." for the first field a 400 VALIDATION_ERROR names. */
function fieldMessage(error: { code?: unknown; details?: unknown }): string | undefined {
  if (error.code !== "VALIDATION_ERROR") return undefined;
  const issues = (error.details as { issues?: unknown } | undefined)?.issues;
  const path = Array.isArray(issues) ? (issues[0] as { path?: unknown } | undefined)?.path : undefined;
  if (typeof path !== "string" || !path) return undefined;
  const key = path.replace(/\.\d+$/, "");
  return `Check ${FIELD_NAMES[key] ?? `the ${key} field`}.`;
}

function knownSetupError(status: number, body: unknown): string | undefined {
  const error = (body as { error?: { code?: unknown; message?: unknown; details?: unknown } } | null)?.error;
  const code = error?.code;
  if (typeof code === "string" && SERVER_WORDED.has(code) && typeof error?.message === "string" && error.message) {
    return error.message;
  }
  const field = error ? fieldMessage(error) : undefined;
  if (field) return field;
  if (typeof code === "string" && MESSAGES[code]) return MESSAGES[code];
  if (status === 403) return MESSAGES.FORBIDDEN!;
  return undefined;
}

export function setupErrorMessage(status: number, body: unknown): string {
  return knownSetupError(status, body) ?? serverErrorMessage(status, body);
}

function send<T>(url: string, body: unknown, method: "POST" | "PATCH" | "DELETE" = "POST"): Promise<ApiResult<T>> {
  return sendJson<T>(url, { method, ...(body !== undefined ? { body } : {}), known: knownSetupError });
}

export function createHttpSetupApi(base = "/api/v1/hr"): SetupApi {
  return {
    saveOffice: ({ officeId = "default", ...payload }) =>
      send(`${base}/offices/${encodeURIComponent(officeId)}`, payload, "PATCH"),
    createCheckpoint: (input) => send(`${base}/checkpoints`, input, "POST"),
    rotateCheckpoint: (id, options = {}) =>
      send(`${base}/checkpoints/${encodeURIComponent(id)}/rotate`, options, "POST"),
    rotateAllCheckpoints: (options = {}) => send(`${base}/checkpoints/rotate-all`, options, "POST"),
    revokeCheckpoint: (id) =>
      send(`${base}/checkpoints/${encodeURIComponent(id)}/revoke`, {}, "POST"),
    createPolicyDraft: (officeId = "default", fromVersion) =>
      send(`${base}/offices/${encodeURIComponent(officeId)}/policies`, fromVersion ? { fromVersion } : {}, "POST"),
    savePolicyDraft: ({ officeId = "default", version, fromIso, rules }) =>
      send(`${base}/offices/${encodeURIComponent(officeId)}/policies/${version}`, { fromIso, rules }, "PATCH"),
    publishPolicy: (version, officeId = "default") =>
      send(`${base}/offices/${encodeURIComponent(officeId)}/policies/${version}/publish`, {}, "POST"),
    addDepartment: (name) => send(`${base}/departments`, { name }, "POST"),
    renameDepartment: (id, name) => send(`${base}/departments/${encodeURIComponent(id)}`, { name }, "PATCH"),
    setDepartmentActive: (id, active) =>
      send(`${base}/departments/${encodeURIComponent(id)}/status`, { active }, "POST"),
    createHoliday: (input) => send(`${base}/holidays`, input, "POST"),
    updateHoliday: (id, input) => send(`${base}/holidays/${encodeURIComponent(id)}`, input, "PATCH"),
    deleteHoliday: (id) => send(`${base}/holidays/${encodeURIComponent(id)}`, undefined, "DELETE"),
    loadPhHolidays: (year) => send(`${base}/holidays/presets`, { year }, "POST"),
  };
}

/** Development stand-in when USE_MOCK_APIS=1. */
export function createMockSetupApi(
  options: { delayMs?: number; existingNames?: string[]; existingHolidays?: readonly HolidayVM[] } = {},
): SetupApi {
  const { delayMs = 600 } = options;
  const names = new Set((options.existingNames ?? []).map((name) => name.toLowerCase()));
  const holidays: HolidayVM[] = [...(options.existingHolidays ?? [])];
  let holidaySeq = 1;
  const wait = () => new Promise((resolve) => setTimeout(resolve, delayMs));
  const taken = (name: string) => names.has(name.trim().toLowerCase());
  return {
    async saveOffice() {
      await wait();
      return { ok: true, value: { settingsVersion: 4 } };
    },
    async createCheckpoint(input) {
      await wait();
      const days = input.expiresInDays ?? 30;
      const expiresIso = new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      const slug = input.name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-");
      const action = input.action === "TIME_IN" ? "IN" : "OUT";
      return {
        ok: true,
        value: {
          id: `chk-${slug}-${action.toLowerCase()}-v1`,
          name: input.name.trim(),
          action,
          codeVersion: 1,
          expiresIso,
        },
      };
    },
    async rotateCheckpoint() {
      await wait();
      return { ok: true, value: { codeVersion: 3 } };
    },
    async rotateAllCheckpoints(options = {}) {
      await wait();
      const days = options.expiresInDays ?? 30;
      const expiresIso = new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      return { ok: true, value: { rotatedCount: 2, expiresIso } };
    },
    async revokeCheckpoint(id) {
      await wait();
      return { ok: true, value: { id, revokedIso: new Date().toISOString().slice(0, 10) } };
    },
    async createPolicyDraft(_officeId, fromVersion) {
      await wait();
      return { ok: true, value: { version: (fromVersion ?? 2) + 1 } };
    },
    async savePolicyDraft() {
      await wait();
      return { ok: true, value: { savedAt: new Date().toISOString() } };
    },
    async publishPolicy(version) {
      await wait();
      return { ok: true, value: { version } };
    },
    async addDepartment(name) {
      await wait();
      if (taken(name)) return { ok: false, message: MESSAGES.NAME_TAKEN! };
      names.add(name.trim().toLowerCase());
      return { ok: true, value: { id: `dept-${name.trim().toLowerCase().replace(/\s+/g, "-")}` } };
    },
    async renameDepartment(id, name) {
      await wait();
      if (taken(name)) return { ok: false, message: MESSAGES.NAME_TAKEN! };
      names.add(name.trim().toLowerCase());
      return { ok: true, value: { id } };
    },
    async setDepartmentActive(_id, active) {
      await wait();
      return { ok: true, value: { active } };
    },
    async createHoliday(input) {
      await wait();
      if (holidays.some((row) => row.date === input.date)) {
        return { ok: false, message: MESSAGES.DUPLICATE_HOLIDAY! };
      }
      const created: HolidayVM = {
        id: `hol-${input.date}-${holidaySeq++}`,
        date: input.date,
        name: input.name.trim(),
        type: input.type,
      };
      holidays.push(created);
      return { ok: true, value: created };
    },
    async updateHoliday(id, input) {
      await wait();
      const index = holidays.findIndex((row) => row.id === id);
      if (index === -1) return { ok: false, message: MESSAGES.HOLIDAY_NOT_FOUND! };
      if (holidays.some((row) => row.id !== id && row.date === input.date)) {
        return { ok: false, message: MESSAGES.DUPLICATE_HOLIDAY! };
      }
      const updated: HolidayVM = { id, date: input.date, name: input.name.trim(), type: input.type };
      holidays[index] = updated;
      return { ok: true, value: updated };
    },
    async deleteHoliday(id) {
      await wait();
      const index = holidays.findIndex((row) => row.id === id);
      if (index !== -1) holidays.splice(index, 1);
      return { ok: true, value: { id } };
    },
    async loadPhHolidays(year) {
      await wait();
      const presets = getPhHolidayPresets(year);
      const existingDates = new Set(holidays.filter((h) => h.date.startsWith(`${year}-`)).map((h) => h.date));
      let added = 0;
      for (const preset of presets) {
        if (existingDates.has(preset.date)) continue;
        holidays.push({
          id: `hol-${preset.date}-${holidaySeq++}`,
          date: preset.date,
          name: preset.name,
          type: preset.type,
        });
        existingDates.add(preset.date);
        added++;
      }
      const yearHolidays = holidays
        .filter((h) => h.date.startsWith(`${year}-`))
        .sort((a, b) => a.date.localeCompare(b.date));
      return {
        ok: true,
        value: { year, added, skipped: presets.length - added, holidays: yearHolidays },
      };
    },
  };
}
