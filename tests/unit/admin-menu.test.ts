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
  it("people-related sections are next to each other", () => {
    const hrefs = ADMIN_ROUTES.map((r) => r.href);
    const people = ["/admin/app-users", "/admin/approvals", "/admin/users", "/admin/staff", "/admin/hr", "/admin/permissions", "/admin/duty", "/admin/performance"].map((h) => hrefs.indexOf(h));
    expect(Math.max(...people) - Math.min(...people)).toBe(people.length - 1);
  });
  it("shop-related sections share one group", () => {
    const shops = ADMIN_ROUTES.filter((r) => ["/admin/partners", "/admin/product-approvals", "/admin/billing"].includes(r.href));
    expect(new Set(shops.map((r) => r.group))).toEqual(new Set(["Shops & marketplace"]));
  });
});
