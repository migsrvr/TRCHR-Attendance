import { prisma } from "@/lib/db";
import { DEFAULT_WORKDAYS } from "@/lib/ui/dtr";

/** Weekdays (0 = Sunday) of the published policy in effect now, Monday to Friday if there is none. */
export async function getOfficeWorkdays(officeId?: string): Promise<readonly number[]> {
  const policy = await prisma.attendancePolicyVersion.findFirst({
    where: { ...(officeId ? { officeId } : {}), status: "PUBLISHED", effectiveFromUtc: { lte: new Date() } },
    orderBy: { version: "desc" },
    select: { scheduleRules: true },
  });
  const workdays = (policy?.scheduleRules as { workdays?: unknown } | null | undefined)?.workdays;
  return Array.isArray(workdays) && workdays.length > 0 ? (workdays as number[]) : DEFAULT_WORKDAYS;
}
