import { z } from "zod";

import { requireApiCan } from "@/lib/auth/session";
import { errorResponse, jsonResponse } from "@/lib/http/errors";
import { assertSameOrigin, getCorrelationId, parseJsonBody } from "@/lib/http/guard";
import { requireOfficeParam } from "@/lib/http/ids";
import { adminRateLimiter, assertRateLimit } from "@/lib/http/rate-limit";
import { OFFICE_ACCURACY_LIMITS, OFFICE_RADIUS_LIMITS } from "@/lib/ui/office-limits";
import { MAX_OFFICE_NETWORKS, updateOfficeSettings } from "@/modules/offices";

export const dynamic = "force-dynamic";

const bodySchema = z
  .object({
    expectedConfigVersion: z.number().int().positive().optional(),
    radiusM: z.number().int().min(OFFICE_RADIUS_LIMITS.min).max(OFFICE_RADIUS_LIMITS.max),
    maxAccuracyM: z.number().int().min(OFFICE_ACCURACY_LIMITS.min).max(OFFICE_ACCURACY_LIMITS.max),
    latitude: z.number().finite().min(-90).max(90).optional(),
    longitude: z.number().finite().min(-180).max(180).optional(),
    timezone: z.string().min(3).max(80).optional(),
    allowedNetworks: z.array(z.string().max(64)).max(MAX_OFFICE_NETWORKS).optional(),
    name: z.string().min(2).max(120).optional(),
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
    assertRateLimit(adminRateLimiter, `office-update:${actor.userId}`);

    const id = requireOfficeParam((await context.params).id);
    const body = await parseJsonBody(request, bodySchema);
    const result = await updateOfficeSettings({
      actorId: actor.userId,
      officeId: id === "default" ? undefined : id,
      expectedConfigVersion: body.expectedConfigVersion,
      radiusM: body.radiusM,
      maxAccuracyM: body.maxAccuracyM,
      latitude: body.latitude,
      longitude: body.longitude,
      timezone: body.timezone,
      name: body.name,
      allowedNetworks: body.allowedNetworks,
      correlationId,
    });
    return jsonResponse(result, 200, { "X-Correlation-Id": correlationId });
  } catch (error) {
    return errorResponse(error, correlationId);
  }
}
