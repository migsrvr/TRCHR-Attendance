/**
 * Client-side corrections API (Technical Design sections 8 and 10).
 *
 * Proposed times are sent as office-local "HH:MM" with the office-local
 * date; the server converts them to UTC with the office time zone and checks
 * them against the intern's recorded attendance. `clientRequestId` makes a
 * resend after a dropped connection return the same request.
 */

import { CLIENT_MESSAGES, sendJson, serverErrorMessage, type ApiResult } from "@/lib/http/client-fetch";
import type { CorrectionReason } from "@/lib/ui/correction-form";
import { newId } from "@/lib/ui/id";

export interface CreateCorrectionRequest {
  clientRequestId: string;
  attendanceDate: string;
  reason: CorrectionReason;
  explanation: string;
  proposedTimeIn?: string;
  proposedTimeOut?: string;
  sessionId?: string;
  replaceRequestId?: string;
}

export interface CreatedCorrection {
  id: string;
  status: "PENDING";
}

export interface PostedComment {
  id: string;
  createdAtUtc: string;
}

export type { ApiResult };

export interface CorrectionsApi {
  create(request: CreateCorrectionRequest, signal?: AbortSignal): Promise<ApiResult<CreatedCorrection>>;
  reply(correctionId: string, message: string, signal?: AbortSignal): Promise<ApiResult<PostedComment>>;
}

const MESSAGES: Record<string, string> = {
  OPEN_REQUEST_EXISTS: "You already have an open request for this day. Add details to it instead.",
  REQUEST_FINALIZED: "HR has already decided this request, so it can't take replies.",
  INTERVAL_INVALID: "Those times don't work for that day. Check Time in and Time out.",
  DATE_OUT_OF_RANGE: "Pick a day within your internship.",
  SESSION_MISMATCH: "That record has changed. Reload this page and try again.",
  TIME_IN_FUTURE: "Those times haven't happened yet. Use the times you actually came in and left.",
  UNAUTHENTICATED: "You've been signed out. Sign in again, then send it again.",
};

function knownCorrectionError(status: number, body: unknown): string | undefined {
  const error =
    typeof body === "object" && body !== null ? (body as { error?: { code?: unknown } }).error : undefined;
  const code = typeof error?.code === "string" ? error.code : undefined;
  if (code && MESSAGES[code]) return MESSAGES[code];
  if (status === 401) return MESSAGES.UNAUTHENTICATED!;
  return undefined;
}

export function correctionErrorMessage(status: number, body: unknown): string {
  return knownCorrectionError(status, body) ?? serverErrorMessage(status, body);
}

function send<T>(url: string, body: unknown, signal?: AbortSignal): Promise<ApiResult<T>> {
  return sendJson<T>(url, { method: "POST", body, signal, known: knownCorrectionError });
}

export function createHttpCorrectionsApi(base = "/api/v1"): CorrectionsApi {
  return {
    create: (request, signal) => send<CreatedCorrection>(`${base}/corrections`, request, signal),
    reply: (correctionId, message, signal) =>
      send<PostedComment>(`${base}/corrections/${encodeURIComponent(correctionId)}/comments`, { message }, signal),
  };
}

/** Development stand-in when USE_MOCK_APIS=1. */
export function createMockCorrectionsApi(options: { delayMs?: number; fail?: boolean } = {}): CorrectionsApi {
  const { delayMs = 700, fail = false } = options;
  const created = new Map<string, CreatedCorrection>();
  const wait = () => new Promise((resolve) => setTimeout(resolve, delayMs));

  return {
    async create(request) {
      await wait();
      if (fail) return { ok: false, message: CLIENT_MESSAGES.network };
      const existing = created.get(request.clientRequestId);
      if (existing) return { ok: true, value: existing };
      const value: CreatedCorrection = { id: newId(), status: "PENDING" };
      created.set(request.clientRequestId, value);
      return { ok: true, value };
    },
    async reply() {
      await wait();
      if (fail) return { ok: false, message: CLIENT_MESSAGES.network };
      return { ok: true, value: { id: newId(), createdAtUtc: new Date().toISOString() } };
    },
  };
}
