/**
 * The one way screens call the app's JSON API from the browser.
 *
 * - "network" means no reply arrived (fetch threw). A reply with an error status is the
 *   server's, never the connection's.
 * - Requests give up after REQUEST_TIMEOUT_MS, so a stalled phone connection doesn't spin forever.
 * - A module's own messages (known codes) win; otherwise the reply gets a plain server message
 *   with a reference the person can give to IT.
 *
 * Scanning has its own timeout and receipt check (src/lib/scan/api.ts) and does not use this.
 */

export type ApiResult<T> = { ok: true; value: T } | { ok: false; message: string };

export const REQUEST_TIMEOUT_MS = 15_000;

export const CLIENT_MESSAGES = {
  timeout: "This is taking too long. Check your connection and try again.",
  network: "Couldn't reach the server. Check your connection and try again.",
  cancelled: "Cancelled.",
} as const;

export type RequestOutcome<T> =
  | { kind: "ok"; status: number; value: T }
  | { kind: "error"; status: number; body: unknown; headers: Headers }
  | { kind: "timeout" }
  | { kind: "network" }
  | { kind: "cancelled" };

export type FailedOutcome = Exclude<RequestOutcome<unknown>, { kind: "ok" }>;

/** A module's own message for a reply, or undefined to use the generic wording. */
export type KnownMessage = (status: number, body: unknown) => string | undefined;

export interface RequestOptions {
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  /** Sent as JSON. Leave out to send no body. */
  body?: unknown;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export async function requestJson<T>(url: string, options: RequestOptions = {}): Promise<RequestOutcome<T>> {
  const { method = "POST", body, signal, timeoutMs = REQUEST_TIMEOUT_MS } = options;
  if (signal?.aborted) return { kind: "cancelled" };

  // A plain controller and timer, not AbortSignal.timeout/any, so older phone browsers work.
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const forwardAbort = () => controller.abort();
  signal?.addEventListener("abort", forwardAbort, { once: true });

  try {
    let response: Response;
    try {
      response = await fetch(url, {
        method,
        ...(body !== undefined ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
        credentials: "same-origin",
        cache: "no-store",
        signal: controller.signal,
      });
    } catch {
      if (timedOut) return { kind: "timeout" };
      if (signal?.aborted) return { kind: "cancelled" };
      return { kind: "network" };
    }
    const json: unknown = await response.json().catch(() => null);
    // The time limit covers reading the reply too.
    if (timedOut) return { kind: "timeout" };
    if (signal?.aborted) return { kind: "cancelled" };
    return response.ok
      ? { kind: "ok", status: response.status, value: json as T }
      : { kind: "error", status: response.status, body: json, headers: response.headers };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", forwardAbort);
  }
}

interface ErrorFields {
  correlationId?: unknown;
  retryable?: unknown;
  details?: unknown;
}

function errorFields(body: unknown): ErrorFields {
  const error = typeof body === "object" && body !== null ? (body as { error?: unknown }).error : undefined;
  return typeof error === "object" && error !== null ? (error as ErrorFields) : {};
}

function waitSeconds(body: unknown, headers?: Headers): number | undefined {
  const header = headers?.get("Retry-After")?.trim();
  if (header && /^\d+$/.test(header)) return Math.max(1, Number(header));
  const details = errorFields(body).details;
  const fromDetails =
    typeof details === "object" && details !== null ? (details as { retryAfterSeconds?: unknown }).retryAfterSeconds : undefined;
  return typeof fromDetails === "number" && Number.isFinite(fromDetails) && fromDetails > 0 ? Math.ceil(fromDetails) : undefined;
}

/** Plain wording for an error reply that no module message covers. */
export function serverErrorMessage(status: number, body: unknown, headers?: Headers): string {
  if (status === 429) {
    const seconds = waitSeconds(body, headers);
    return seconds === undefined
      ? "Too many tries. Wait a minute and try again."
      : `Too many tries. Wait ${seconds} ${seconds === 1 ? "second" : "seconds"} and try again.`;
  }
  const fields = errorFields(body);
  const id =
    typeof fields.correlationId === "string" && fields.correlationId.trim()
      ? fields.correlationId.trim()
      : headers?.get("X-Correlation-Id")?.trim();
  let message = "Something went wrong on our side.";
  if (id) message += ` Reference ${id.slice(0, 8)}.`;
  if (fields.retryable === true) message += " Try again in a moment.";
  return message;
}

export function failureMessage(outcome: FailedOutcome, known?: KnownMessage): string {
  switch (outcome.kind) {
    case "timeout":
      return CLIENT_MESSAGES.timeout;
    case "network":
      return CLIENT_MESSAGES.network;
    case "cancelled":
      return CLIENT_MESSAGES.cancelled;
    case "error":
      return known?.(outcome.status, outcome.body) ?? serverErrorMessage(outcome.status, outcome.body, outcome.headers);
  }
}

/** Sends a request and returns the reply, or a message to show. */
export async function sendJson<T>(url: string, options: RequestOptions & { known?: KnownMessage } = {}): Promise<ApiResult<T>> {
  const { known, ...request } = options;
  const outcome = await requestJson<T>(url, request);
  return outcome.kind === "ok" ? { ok: true, value: outcome.value } : { ok: false, message: failureMessage(outcome, known) };
}
