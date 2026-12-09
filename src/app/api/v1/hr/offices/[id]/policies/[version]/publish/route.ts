import { requireApiCan } from "@/lib/auth/session";
import { errorResponse, jsonResponse } from "@/lib/http/errors";
import { assertSameOrigin, getCorrelationId } from "@/lib/http/guard";
import { requireOfficeParam, requireVersionParam } from "@/lib/http/ids";
import { adminRateLimiter, assertRateLimit } from "@/lib/http/rate-limit";
import { getPrimaryOffice, publishPolicyVersion } from "@/modules/offices";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string; version: string }> },
) {
  const correlationId = getCorrelationId(request);
  try {
    assertSameOrigin(request);
    const actor = await requireApiCan(request, "edit_setup");
    assertRateLimit(adminRateLimiter, `policy-publish:${actor.userId}`);

    const params = await context.params;
    const id = requireOfficeParam(params.id);
    const version = requireVersionParam(params.version);

    const officeId = id === "default" ? (await getPrimaryOffice()).id : id;
    const result = await publishPolicyVersion({
      actorId: actor.userId,
      officeId,
      version,
      correlationId,
    });
    return jsonResponse(result, 200, { "X-Correlation-Id": correlationId });
  } catch (error) {
    return errorResponse(error, correlationId);
  }
}
