import { describe, expect, it } from "vitest";

import { ACTIONS, can, canManageStaff, homeFor, isStaff } from "@/lib/auth/permissions";

describe("can", () => {
  it("lets HR do everything staff can", () => {
    for (const action of ACTIONS) expect(can("HR", action)).toBe(true);
  });

  it("lets IT view and manage accounts, but not review, change setup or see selfies", () => {
    expect(can("IT", "view_hr")).toBe(true);
    expect(can("IT", "manage_accounts")).toBe(true);
    expect(can("IT", "review_corrections")).toBe(false);
    expect(can("IT", "edit_setup")).toBe(false);
    expect(can("IT", "view_photos")).toBe(false);
    expect(can("IT", "edit_internships")).toBe(false);
    expect(can("IT", "review_scan_flags")).toBe(false);
  });

  it("gives interns none of the staff actions", () => {
    for (const action of ACTIONS) expect(can("INTERN", action)).toBe(false);
  });

  it("treats HR and IT as staff with the /hr home", () => {
    expect(isStaff("HR")).toBe(true);
    expect(isStaff("IT")).toBe(true);
    expect(isStaff("INTERN")).toBe(false);
    expect(homeFor("IT")).toBe("/hr");
    expect(homeFor("HR")).toBe("/hr");
    expect(homeFor("INTERN")).toBe("/dashboard");
  });
});

describe("canManageStaff", () => {
  it("lets HR and IT manage HR accounts, and only IT manage IT accounts", () => {
    expect(canManageStaff("HR", "HR")).toBe(true);
    expect(canManageStaff("IT", "HR")).toBe(true);
    expect(canManageStaff("IT", "IT")).toBe(true);
    expect(canManageStaff("HR", "IT")).toBe(false);
    expect(canManageStaff("INTERN", "HR")).toBe(false);
  });
});
