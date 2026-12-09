import { requireApiCan } from "@/lib/auth/session";
import { errorResponse, jsonResponse } from "@/lib/http/errors";
import { assertSameOrigin, getCorrelationId } from "@/lib/http/guard";
import { requireIdParam } from "@/lib/http/ids";
import { adminRateLimiter, assertRateLimit } from "@/lib/http/rate-limit";
import { askForCorrection } from "@/modules/attendance";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const correlationId = getCorrelationId(request);
  try {
    assertSameOrigin(request);
    const actor = await requireApiCan(request, "review_corrections");
    assertRateLimit(adminRateLimiter, `ask-corr:${actor.userId}`);

    const id = requireIdParam((await context.params).id);
    const result = await askForCorrection({
      actorId: actor.userId,
      sessionId: id,
      correlationId,
    });
    return jsonResponse(result, 200, { "X-Correlation-Id": correlationId });
  } catch (error) {
    return errorResponse(error, correlationId);
  }
}
