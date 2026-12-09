/**
 * Client-side attendance actions for HR (harmonized under /api/v1/hr/sessions/*).
 */

import { sendJson, type ApiResult } from "@/lib/http/client-fetch";

export type { ApiResult };

export interface AttendanceApi {
  askForCorrection(sessionId: string): Promise<ApiResult<{ notified: true }>>;
  markScanChecked(scanId: string): Promise<ApiResult<{ checked: true }>>;
}

const MAIL_FAILED = "The email couldn't be sent. Check the company mail settings, then try again.";
const ALREADY_CHECKED = "Already checked. Reload to see who checked it.";

export function createHttpAttendanceApi(base = "/api/v1/hr"): AttendanceApi {
  return {
    async askForCorrection(sessionId) {
      const result = await sendJson(`${base}/sessions/${encodeURIComponent(sessionId)}/correction-request`, {
        method: "POST",
        known: (status) => (status === 502 ? MAIL_FAILED : undefined),
      });
      return result.ok ? { ok: true, value: { notified: true } } : result;
    },
    async markScanChecked(scanId) {
      const result = await sendJson(`${base}/scans/${encodeURIComponent(scanId)}/checked`, {
        method: "POST",
        known: (status) => (status === 409 ? ALREADY_CHECKED : undefined),
      });
      return result.ok ? { ok: true, value: { checked: true } } : result;
    },
  };
}

/** Development stand-in. */
export function createMockAttendanceApi(options: { delayMs?: number } = {}): AttendanceApi {
  const { delayMs = 600 } = options;
  return {
    async askForCorrection() {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      return { ok: true, value: { notified: true } };
    },
    async markScanChecked() {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      return { ok: true, value: { checked: true } };
    },
  };
}
