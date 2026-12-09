import { prisma } from "@/lib/db";
import { POLICY_IN_EFFECT_ORDER, policyInEffectWhere } from "@/lib/db/policy-in-effect";
import { DEFAULT_WORKDAYS } from "@/lib/ui/dtr";

/** Weekdays (0 = Sunday) of the published policy in effect now, Monday to Friday if there is none. */
export async function getOfficeWorkdays(officeId?: string): Promise<readonly number[]> {
  const policy = await prisma.attendancePolicyVersion.findFirst({
    where: policyInEffectWhere(new Date(), officeId),
    orderBy: POLICY_IN_EFFECT_ORDER,
    select: { scheduleRules: true },
  });
  const workdays = (policy?.scheduleRules as { workdays?: unknown } | null | undefined)?.workdays;
  return Array.isArray(workdays) && workdays.length > 0 ? (workdays as number[]) : DEFAULT_WORKDAYS;
}
