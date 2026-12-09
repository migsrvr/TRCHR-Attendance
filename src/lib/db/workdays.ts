import { prisma } from "@/lib/db";
import { getCachedOfficeMetadata } from "@/lib/db/cache";
import { POLICY_IN_EFFECT_ORDER, policyInEffectWhere, workdaysOfSchedule } from "@/lib/db/policy-in-effect";
import { DEFAULT_WORKDAYS } from "@/lib/ui/dtr";

/**
 * Weekdays (0 = Sunday) of the published policy in effect now, Monday to Friday if there is none.
 * The office HR screens read comes from the cached office data (60 s, cleared on policy publish),
 * so this usually costs no query.
 */
export async function getOfficeWorkdays(officeId?: string): Promise<readonly number[]> {
  const office = await getCachedOfficeMetadata();
  // `workdays` can be missing from an entry cached by an older deploy.
  if (office?.workdays && (!officeId || officeId === office.id)) return office.workdays;
  if (!office && !officeId) return DEFAULT_WORKDAYS;
  const policy = await prisma.attendancePolicyVersion.findFirst({
    where: policyInEffectWhere(new Date(), officeId),
    orderBy: POLICY_IN_EFFECT_ORDER,
    select: { scheduleRules: true },
  });
  return workdaysOfSchedule(policy?.scheduleRules);
}
