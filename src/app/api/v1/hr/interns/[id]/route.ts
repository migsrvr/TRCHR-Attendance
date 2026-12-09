import { z } from "zod";

import { requireApiCan } from "@/lib/auth/session";
import { AppError, errorResponse, jsonResponse } from "@/lib/http/errors";
import { assertSameOrigin, getCorrelationId, parseJsonBody } from "@/lib/http/guard";
import { requireIdParam } from "@/lib/http/ids";
import { adminRateLimiter, assertRateLimit } from "@/lib/http/rate-limit";
import { deleteIntern, getInternProfile, updateIntern } from "@/modules/accounts";

export const dynamic = "force-dynamic";

const patchSchema = z
  .object({
    expectedAttendanceVersion: z.number().int().positive().optional(),
    departmentId: z.string().uuid().optional(),
    requiredMinutes: z.number().int().positive().max(200_000).optional(),
    endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    status: z.enum(["ACTIVE", "COMPLETED", "CANCELLED"]).optional(),
    name: z.string().trim().min(2).max(100).optional(),
    email: z.string().trim().email().max(254).optional(),
  })
  .strict();

const deleteSchema = z
  .object({
    /** The intern's full name, typed by HR to confirm. */
    confirmName: z.string().max(200),
  })
  .strict();

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const correlationId = getCorrelationId(request);
  try {
    await requireApiCan(request, "view_hr");
    const id = requireIdParam((await context.params).id);
    const profile = await getInternProfile(id);
    if (!profile) {
      throw new AppError(404, "INTERN_NOT_FOUND", "Intern not found.", false);
    }
    return jsonResponse(profile, 200, { "X-Correlation-Id": correlationId });
  } catch (error) {
    return errorResponse(error, correlationId);
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const correlationId = getCorrelationId(request);
  try {
    assertSameOrigin(request);
    const actor = await requireApiCan(request, "edit_internships");
    assertRateLimit(adminRateLimiter, `update-intern:${actor.userId}`);

    const id = requireIdParam((await context.params).id);
    const body = await parseJsonBody(request, patchSchema);
    const updated = await updateIntern({
      actorId: actor.userId,
      targetUserId: id,
      expectedAttendanceVersion: body.expectedAttendanceVersion,
      departmentId: body.departmentId,
      requiredMinutes: body.requiredMinutes,
      endDate: body.endDate,
      status: body.status,
      name: body.name,
      email: body.email,
      correlationId,
    });
    return jsonResponse(updated, 200, { "X-Correlation-Id": correlationId });
  } catch (error) {
    return errorResponse(error, correlationId);
  }
}

/** Deletes the intern and all their records. HR types the intern's name to confirm. */
export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const correlationId = getCorrelationId(request);
  try {
    assertSameOrigin(request);
    const actor = await requireApiCan(request, "manage_accounts");
    assertRateLimit(adminRateLimiter, `delete-intern:${actor.userId}`);

    const id = requireIdParam((await context.params).id);
    const body = await parseJsonBody(request, deleteSchema);
    const result = await deleteIntern({ actorId: actor.userId, targetUserId: id, confirmName: body.confirmName, correlationId });
    return jsonResponse(result, 200, { "X-Correlation-Id": correlationId });
  } catch (error) {
    return errorResponse(error, correlationId);
  }
}
