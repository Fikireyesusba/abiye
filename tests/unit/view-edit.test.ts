import { describe, expect, it } from "vitest";
import { isReadOnlyPermission, parseAdminContext, sectionOf, viewOnlyRoutes } from "@/lib/auth/permissions";

const base = { user_id: "u1", role: "manager", full_name: "M", user_id_display: null };

describe("View / Edit permissions (0142)", () => {
  it("edit_permissions is the Edit set; old databases (no edit_permissions) mean all Edit", () => {
    const ctx = parseAdminContext({ ...base, permissions: ["orders.view_all", "orders.manage", "staff.manage"], edit_permissions: ["orders.view_all", "orders.manage"] })!;
    expect(ctx.permissions.has("staff.manage")).toBe(true);
    expect(ctx.editable.has("staff.manage")).toBe(false);
    expect(ctx.editable.has("orders.manage")).toBe(true);
    const old = parseAdminContext({ ...base, permissions: ["staff.manage"] })!;
    expect(old.editable.has("staff.manage")).toBe(true);
  });

  it("view-only sections: seen but not changeable", () => {
    const ctx = parseAdminContext({ ...base, permissions: ["orders.view_all", "orders.manage", "staff.manage"], edit_permissions: ["orders.view_all", "orders.manage"] })!;
    const routes = viewOnlyRoutes(ctx);
    expect(routes.some((r) => r.startsWith("/admin/orders"))).toBe(false);
    expect(routes.length).toBeGreaterThan(0);
    const all = parseAdminContext({ ...base, permissions: ["orders.view_all", "orders.manage", "staff.manage"], edit_permissions: ["orders.view_all", "orders.manage", "staff.manage"] })!;
    expect(viewOnlyRoutes(all)).toEqual([]);
  });

  it("read-only keys and sections", () => {
    expect(isReadOnlyPermission("dashboard.view")).toBe(true);
    expect(isReadOnlyPermission("orders.view_all")).toBe(true);
    expect(isReadOnlyPermission("orders.manage")).toBe(false);
    expect(sectionOf("/admin")).toBe("/admin");
    expect(sectionOf("/admin/orders/123")).toBe("/admin/orders");
  });
});
