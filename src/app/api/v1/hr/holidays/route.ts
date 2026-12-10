import { z } from "zod";

import { requireApiCan } from "@/lib/auth/session";
import { AppError, errorResponse, jsonResponse } from "@/lib/http/errors";
import { assertSameOrigin, getCorrelationId, parseJsonBody } from "@/lib/http/guard";
import { adminRateLimiter, assertRateLimit } from "@/lib/http/rate-limit";
import { createHoliday, listHolidays } from "@/modules/holidays";

export const dynamic = "force-dynamic";

const createBodySchema = z
  .object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    name: z.string().trim().min(1).max(100),
    type: z.enum(["REGULAR", "SPECIAL_NON_WORKING", "OFFICE_CLOSURE"]).default("REGULAR"),
  })
  .strict();

export async function GET(request: Request) {
  const correlationId = getCorrelationId(request);
  try {
    await requireApiCan(request, "view_hr");
    const yearParam = new URL(request.url).searchParams.get("year");
    let year: number | undefined;
    if (yearParam !== null && yearParam !== "") {
      if (!/^\d{4}$/.test(yearParam)) {
        throw new AppError(400, "INVALID_YEAR", "Choose a valid four-digit year.", false, { field: "year" });
      }
      year = Number(yearParam);
    }
    const result = await listHolidays({ year });
    return jsonResponse(result, 200, { "X-Correlation-Id": correlationId });
  } catch (error) {
    return errorResponse(error, correlationId);
  }
}

export async function POST(request: Request) {
  const correlationId = getCorrelationId(request);
  try {
    assertSameOrigin(request);
    const actor = await requireApiCan(request, "edit_setup");
    assertRateLimit(adminRateLimiter, `holiday-add:${actor.userId}`);

    const body = await parseJsonBody(request, createBodySchema);
    const created = await createHoliday({
      actorId: actor.userId,
      date: body.date,
      name: body.name,
      type: body.type ?? "REGULAR",
      correlationId,
    });
    return jsonResponse(created, 201, { "X-Correlation-Id": correlationId });
  } catch (error) {
    return errorResponse(error, correlationId);
  }
}
