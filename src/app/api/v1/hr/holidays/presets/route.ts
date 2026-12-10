import { z } from "zod";

import { requireApiCan } from "@/lib/auth/session";
import { errorResponse, jsonResponse } from "@/lib/http/errors";
import { assertSameOrigin, getCorrelationId, parseJsonBody } from "@/lib/http/guard";
import { adminRateLimiter, assertRateLimit } from "@/lib/http/rate-limit";
import { loadPhHolidaysForYear } from "@/modules/holidays";

export const dynamic = "force-dynamic";

const presetsBodySchema = z
  .object({
    year: z.number().int().min(2020).max(2100),
  })
  .strict();

export async function POST(request: Request) {
  const correlationId = getCorrelationId(request);
  try {
    assertSameOrigin(request);
    const actor = await requireApiCan(request, "edit_setup");
    assertRateLimit(adminRateLimiter, `holiday-presets:${actor.userId}`);

    const body = await parseJsonBody(request, presetsBodySchema);
    const result = await loadPhHolidaysForYear({
      actorId: actor.userId,
      year: body.year,
      correlationId,
    });
    return jsonResponse(result, 200, { "X-Correlation-Id": correlationId });
  } catch (error) {
    return errorResponse(error, correlationId);
  }
}
