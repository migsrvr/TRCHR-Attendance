/**
 * Client-side Setup actions for HR (harmonized under /api/v1/hr/*).
 * Every change is written to the audit log server-side.
 */

import { sendJson, serverErrorMessage, type ApiResult } from "@/lib/http/client-fetch";
import type { PolicyRules } from "@/lib/ui/policy";
import { QR_KEYS_NOT_SET_MESSAGE, SCHEMA_BEHIND_MESSAGE } from "@/lib/ui/setup-messages";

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

function send<T>(url: string, body: unknown, method: "POST" | "PATCH" = "POST"): Promise<ApiResult<T>> {
  return sendJson<T>(url, { method, body, known: knownSetupError });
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
  };
}

/** Development stand-in when USE_MOCK_APIS=1. */
export function createMockSetupApi(options: { delayMs?: number; existingNames?: string[] } = {}): SetupApi {
  const { delayMs = 600 } = options;
  const names = new Set((options.existingNames ?? []).map((name) => name.toLowerCase()));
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
  };
}
