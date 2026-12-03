/**
 * Client-side attendance actions for HR (harmonized under /api/v1/hr/sessions/*).
 */

export type ApiResult<T> = { ok: true; value: T } | { ok: false; message: string };

export interface AttendanceApi {
  askForCorrection(sessionId: string): Promise<ApiResult<{ notified: true }>>;
}

const GENERIC = "Couldn't send. Check your connection and try again.";

export function createHttpAttendanceApi(base = "/api/v1/hr"): AttendanceApi {
  return {
    async askForCorrection(sessionId) {
      try {
        const response = await fetch(`${base}/sessions/${encodeURIComponent(sessionId)}/correction-request`, {
          method: "POST",
          credentials: "same-origin",
          cache: "no-store",
        });
        if (response.ok) return { ok: true, value: { notified: true } };
        return { ok: false, message: response.status === 502 ? "The email couldn't be sent. Check the company mail settings, then try again." : GENERIC };
      } catch {
        return { ok: false, message: GENERIC };
      }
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
  };
}
