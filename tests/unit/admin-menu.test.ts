import { describe, expect, it } from "vitest";
import { ADMIN_GROUPS, ADMIN_ROUTES } from "@/lib/auth/permissions";

describe("admin menu groups", () => {
  it("every section is in a known group and each group's sections sit together, in group order", () => {
    const order = ADMIN_ROUTES.map((r) => ADMIN_GROUPS.indexOf(r.group));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });
  it("no section is listed twice and no group is empty", () => {
    expect(new Set(ADMIN_ROUTES.map((r) => r.href)).size).toBe(ADMIN_ROUTES.length);
    for (const g of ADMIN_GROUPS) expect(ADMIN_ROUTES.some((r) => r.group === g), g).toBe(true);
  });
  it("Users: every account type, payouts and expiring documents in one group (owner document 19.12)", () => {
    const users = ADMIN_ROUTES.filter((r) => r.group === "Users").map((r) => r.href);
    expect(users).toEqual(["/admin/app-users/customers", "/admin/staff", "/admin/app-users/couriers", "/admin/partners", "/admin/app-users/shop-users",
      "/admin/approvals", "/admin/finance", "/admin/documents", "/admin/identity"]);
    expect(ADMIN_ROUTES.find((r) => r.href === "/admin/partners")?.label).toBe("Shops");
  });
  it("no separate Billing, HR, App users or In-store sections; marketplace commission under Shops & marketplace", () => {
    const hrefs = ADMIN_ROUTES.map((r) => r.href);
    for (const gone of ["/admin/billing", "/admin/hr", "/admin/app-users", "/admin/in-store"]) expect(hrefs).not.toContain(gone);
    expect(ADMIN_ROUTES.find((r) => r.href === "/admin/marketplace")?.group).toBe("Shops & marketplace");
    expect(ADMIN_ROUTES.find((r) => r.href === "/admin/vehicles")?.group).toBe("Delivery");
  });
});
