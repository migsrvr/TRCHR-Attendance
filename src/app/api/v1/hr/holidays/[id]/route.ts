import { z } from "zod";

import { requireApiCan } from "@/lib/auth/session";
import { errorResponse, jsonResponse } from "@/lib/http/errors";
import { assertSameOrigin, getCorrelationId, parseJsonBody } from "@/lib/http/guard";
import { requireIdParam } from "@/lib/http/ids";
import { adminRateLimiter, assertRateLimit } from "@/lib/http/rate-limit";
import { deleteHoliday, updateHoliday } from "@/modules/holidays";

export const dynamic = "force-dynamic";

const updateBodySchema = z
  .object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    name: z.string().trim().min(1).max(100),
    type: z.enum(["REGULAR", "SPECIAL_NON_WORKING", "OFFICE_CLOSURE"]),
  })
  .strict();

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const correlationId = getCorrelationId(request);
  try {
    assertSameOrigin(request);
    const actor = await requireApiCan(request, "edit_setup");
    assertRateLimit(adminRateLimiter, `holiday-edit:${actor.userId}`);

    const id = requireIdParam((await context.params).id);
    const body = await parseJsonBody(request, updateBodySchema);
    const updated = await updateHoliday({
      actorId: actor.userId,
      id,
      date: body.date,
      name: body.name,
      type: body.type,
      correlationId,
    });
    return jsonResponse(updated, 200, { "X-Correlation-Id": correlationId });
  } catch (error) {
    return errorResponse(error, correlationId);
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const correlationId = getCorrelationId(request);
  try {
    assertSameOrigin(request);
    const actor = await requireApiCan(request, "edit_setup");
    assertRateLimit(adminRateLimiter, `holiday-delete:${actor.userId}`);

    const id = requireIdParam((await context.params).id);
    const deleted = await deleteHoliday({
      actorId: actor.userId,
      id,
      correlationId,
    });
    return jsonResponse(deleted, 200, { "X-Correlation-Id": correlationId });
  } catch (error) {
    return errorResponse(error, correlationId);
  }
}
