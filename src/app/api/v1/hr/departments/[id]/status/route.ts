import { z } from "zod";

import { requireApiCan } from "@/lib/auth/session";
import { errorResponse, jsonResponse } from "@/lib/http/errors";
import { assertSameOrigin, getCorrelationId, parseJsonBody } from "@/lib/http/guard";
import { requireIdParam } from "@/lib/http/ids";
import { adminRateLimiter, assertRateLimit } from "@/lib/http/rate-limit";
import { setDepartmentActive } from "@/modules/accounts";

export const dynamic = "force-dynamic";

const bodySchema = z
  .object({
    active: z.boolean(),
  })
  .strict();

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const correlationId = getCorrelationId(request);
  try {
    assertSameOrigin(request);
    const actor = await requireApiCan(request, "edit_setup");
    assertRateLimit(adminRateLimiter, `dept-status:${actor.userId}`);

    const id = requireIdParam((await context.params).id);
    const body = await parseJsonBody(request, bodySchema);
    const result = await setDepartmentActive({
      actorId: actor.userId,
      id,
      active: body.active,
      correlationId,
    });
    return jsonResponse(result, 200, { "X-Correlation-Id": correlationId });
  } catch (error) {
    return errorResponse(error, correlationId);
  }
}
