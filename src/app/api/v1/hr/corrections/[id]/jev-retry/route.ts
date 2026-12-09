import { requireApiCan } from "@/lib/auth/session";
import { processReviewJobSoon } from "@/lib/http/background";
import { errorResponse, jsonResponse } from "@/lib/http/errors";
import { assertSameOrigin, getCorrelationId } from "@/lib/http/guard";
import { requireIdParam } from "@/lib/http/ids";
import { assertRateLimit, reviewRateLimiter } from "@/lib/http/rate-limit";
import { retryReviewJob } from "@/modules/corrections";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const correlationId = getCorrelationId(request);
  try {
    assertSameOrigin(request);
    const actor = await requireApiCan(request, "review_corrections");
    assertRateLimit(reviewRateLimiter, `jev-retry:${actor.userId}`);

    const id = requireIdParam((await context.params).id);
    const result = await retryReviewJob({
      actorId: actor.userId,
      correctionRequestId: id,
      correlationId,
    });
    processReviewJobSoon();
    return jsonResponse(result, 202, { "X-Correlation-Id": correlationId });
  } catch (error) {
    return errorResponse(error, correlationId);
  }
}
