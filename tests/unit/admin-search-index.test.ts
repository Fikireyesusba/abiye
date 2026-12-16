import { describe, expect, it } from "vitest";
import { matchPlaces, searchPlaces } from "@/lib/admin/search-index";
import { ADMIN_ROUTES, type Permission } from "@/lib/auth/permissions";

const all = () => true;
const only = (...ps: Permission[]) => (p: Permission) => ps.includes(p);

describe("admin search index", () => {
  it("every menu section can be found by its name", () => {
    const places = searchPlaces(all, true);
    for (const r of ADMIN_ROUTES) expect(matchPlaces(places, r.label, 50).some((p) => p.href === r.href), r.label).toBe(true);
  });
  it("finds features inside sections by other words", () => {
    const places = searchPlaces(all, true);
    expect(matchPlaces(places, "bank account").some((p) => p.href === "/admin/settings?tab=banks")).toBe(true);
    expect(matchPlaces(places, "rider").some((p) => p.href.startsWith("/admin/app-users?tab=couriers"))).toBe(true);
    expect(matchPlaces(places, "queue members").some((p) => p.href === "/admin/queues/members")).toBe(true);
  });
  it("only lists what the person may open", () => {
    const places = searchPlaces(only("products.view"));
    expect(places.some((p) => p.href === "/admin/products")).toBe(true);
    expect(places.some((p) => p.href === "/admin/permissions")).toBe(false);
    expect(places.some((p) => p.href === "/admin/settings?tab=banks")).toBe(false);
    expect(places.some((p) => p.href === "/admin/account")).toBe(true);
  });
  it("Excel exports only for the Super Admin", () => {
    expect(searchPlaces(all, false).some((p) => p.href === "/admin/exports")).toBe(false);
    expect(searchPlaces(all, true).some((p) => p.href === "/admin/exports")).toBe(true);
  });
  it("empty search finds nothing", () => {
    expect(matchPlaces(searchPlaces(all, true), "   ")).toEqual([]);
  });
});
