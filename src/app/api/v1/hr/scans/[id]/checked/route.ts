import { requireApiCan } from "@/lib/auth/session";
import { errorResponse, jsonResponse } from "@/lib/http/errors";
import { assertSameOrigin, getCorrelationId } from "@/lib/http/guard";
import { requireIdParam } from "@/lib/http/ids";
import { adminRateLimiter, assertRateLimit } from "@/lib/http/rate-limit";
import { markScanChecked } from "@/modules/attendance/scan-checks";

export const dynamic = "force-dynamic";

/** HR has looked at a flagged scan; it leaves Needs you. */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const correlationId = getCorrelationId(request);
  try {
    assertSameOrigin(request);
    const actor = await requireApiCan(request, "review_scan_flags");
    assertRateLimit(adminRateLimiter, `scan-checked:${actor.userId}`);

    const id = requireIdParam((await context.params).id);
    const result = await markScanChecked({ actorId: actor.userId, scanId: id, correlationId });
    return jsonResponse(result, 200, { "X-Correlation-Id": correlationId });
  } catch (error) {
    return errorResponse(error, correlationId);
  }
}
