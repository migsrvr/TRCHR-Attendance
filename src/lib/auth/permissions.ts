/**
 * Who can do what. The one place that maps roles to actions: server guards
 * (`requireApiCan`, `requirePageStaff`) and screens both read it. Check an
 * action here instead of comparing `role === "HR"`.
 *
 * HR runs attendance. IT watches over it: IT sees every HR page and manages
 * accounts, but cannot review corrections, change offices, policies,
 * departments or QR posters, edit internships, or see selfies.
 */

import type { UserRole } from "@prisma/client";

export const ACTIONS = [
  /** Read every HR page, report and export, and the audit log. */
  "view_hr",
  /** Invite, disable, sign out and send links to interns and staff; delete interns. */
  "manage_accounts",
  /** Decide, ask about and comment on correction requests. */
  "review_corrections",
  /** Offices, QR posters, policies and departments. */
  "edit_setup",
  /** An intern's department, required hours, end date and internship status. */
  "edit_internships",
  /** Scan selfies and wall photos. */
  "view_photos",
  /** Mark a flagged scan (off office Wi-Fi, refused tries first) as checked. */
  "review_scan_flags",
] as const;

export type Action = (typeof ACTIONS)[number];

const ALLOWED: Record<UserRole, readonly Action[]> = {
  HR: ACTIONS,
  IT: ["view_hr", "manage_accounts"],
  INTERN: [],
};

export function can(role: UserRole, action: Action): boolean {
  return ALLOWED[role].includes(action);
}

/** HR and IT: people who use the /hr pages. */
export function isStaff(role: UserRole): boolean {
  return can(role, "view_hr");
}

/** Where a signed-in person lands. */
export function homeFor(role: UserRole): "/hr" | "/dashboard" {
  return isStaff(role) ? "/hr" : "/dashboard";
}

/**
 * Whether `actor` may invite, disable, sign out or send links to a staff
 * account with role `target`. Only IT manages IT, so HR cannot switch off the
 * people who watch over HR.
 */
export function canManageStaff(actor: UserRole, target: UserRole): boolean {
  if (!can(actor, "manage_accounts")) return false;
  return target === "IT" ? actor === "IT" : true;
}

/** Every action with whether `role` may do it, for screens to hide what they can't use. */
export type Allowed = Record<Action, boolean>;

export function allowedFor(role: UserRole): Allowed {
  return Object.fromEntries(ACTIONS.map((action) => [action, can(role, action)])) as Allowed;
}

/** Everything allowed: the default for screens rendered for HR (and in sample-data mode). */
export const HR_ALLOWED: Allowed = allowedFor("HR");

export const ROLE_LABEL: Record<UserRole, string> = { HR: "HR", IT: "IT", INTERN: "Intern" };
