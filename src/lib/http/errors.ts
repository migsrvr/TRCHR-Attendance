/**
 * Structured HTTP error envelope and private no-store JSON responses
 * (Technical Design v1.0 sections 10 and 11).
 */

import { NextResponse } from "next/server";

import { isSchemaBehindError } from "@/lib/db/schema-errors";
import { logError } from "@/lib/http/logger";
import { QR_KEYS_NOT_SET_MESSAGE, SCHEMA_BEHIND_MESSAGE } from "@/lib/ui/setup-messages";

export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly retryable = false,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "AppError";
  }
}

export function isAppErrorCode(error: unknown, code: string): error is AppError {
  return error instanceof AppError && error.code === code;
}

/** The database is behind the code (a migration was not applied). */
export function schemaBehindError(): AppError {
  return new AppError(503, "SCHEMA_BEHIND", SCHEMA_BEHIND_MESSAGE, false);
}

/** The QR signing keys are missing or unusable, so no poster can be signed. */
export function qrKeysNotSetError(): AppError {
  return new AppError(503, "QR_KEYS_NOT_SET", QR_KEYS_NOT_SET_MESSAGE, false);
}

export interface ErrorEnvelope {
  readonly error: {
    readonly code: string;
    readonly message: string;
    readonly retryable: boolean;
    readonly correlationId: string;
    readonly details?: Record<string, unknown>;
  };
}

export function jsonResponse<T>(
  data: T,
  status = 200,
  extraHeaders: Record<string, string> = {},
): NextResponse<T> {
  return NextResponse.json(data, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
      ...extraHeaders,
    },
  });
}

export function errorResponse(error: unknown, correlationId: string): NextResponse<ErrorEnvelope> {
  if (isSchemaBehindError(error)) {
    // A migration was not applied before this code deployed; say so instead of a bare 500.
    logError("http.schema_behind", {
      correlationId,
      error: error instanceof Error ? error.message : String(error),
    });
    return errorResponse(schemaBehindError(), correlationId);
  }
  if (error instanceof AppError) {
    const body: ErrorEnvelope = {
      error: {
        code: error.code,
        message: error.message,
        retryable: error.retryable,
        correlationId,
        ...(error.details ? { details: error.details } : {}),
      },
    };
    const retryAfter = error.status === 429 ? error.details?.retryAfterSeconds : undefined;
    return NextResponse.json(body, {
      status: error.status,
      headers: {
        "Cache-Control": "private, no-store",
        "X-Correlation-Id": correlationId,
        // Same wait as the body, in whole seconds, for clients and proxies that read the header.
        ...(typeof retryAfter === "number" ? { "Retry-After": String(Math.max(1, Math.ceil(retryAfter))) } : {}),
      },
    });
  }

  logError("http.unhandled_error", {
    correlationId,
    error: error instanceof Error ? error.message : String(error),
  });

  return NextResponse.json(
    {
      error: {
        code: "INTERNAL_ERROR",
        message: "An unexpected server error occurred.",
        retryable: true,
        correlationId,
      },
    },
    {
      status: 500,
      headers: {
        "Cache-Control": "private, no-store",
        "X-Correlation-Id": correlationId,
      },
    },
  );
}
