import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { EXPORT_GROUPS, FEATURE_EXPORTS } from "@/lib/admin/feature-exports";
import { jsonSheet, sheetName } from "@/lib/admin/xlsx";
import { ADMIN_GROUPS, ADMIN_ROUTES, EXPORTS_ANY_OF, PERMISSIONS } from "@/lib/auth/permissions";

describe("Excel exports for every feature (owner document 19.12, part 4)", () => {
  const sql = readFileSync("supabase/migrations/20261231000149_feature_exports.sql", "utf8");

  it("every feature export has a kind the database knows and records", () => {
    const kinds = FEATURE_EXPORTS.map((f) => f.kind);
    expect(new Set(kinds).size).toBe(kinds.length);
    for (const k of kinds) expect(sql, k).toContain(`'${k}'`);
    const logged = /elsif p_kind = any \(array\[([^\]]+)\]\)/.exec(sql)?.[1] ?? "";
    for (const k of [...kinds, "account"]) expect(logged, k).toContain(`'${k}'`);
  });

  it("every export's permission shows the Excel exports page, and groups follow the admin menu", () => {
    const route = ADMIN_ROUTES.find((r) => r.href === "/admin/exports")!;
    for (const f of FEATURE_EXPORTS) {
      for (const p of f.perms) {
        expect(PERMISSIONS).toContain(p);
        expect(route.anyOf, `${f.kind}: ${p}`).toContain(p);
      }
    }
    expect(route.anyOf).toBe(EXPORTS_ANY_OF);
    for (const g of EXPORT_GROUPS) expect(ADMIN_GROUPS).toContain(g);
  });

  it("builds sheets from rows in the database's column order", () => {
    const sh = jsonSheet("Order feedback", [{ Sent: "2026-12-01T10:00:00Z", "User ID": "553326", Stars: 5, Comment: null, Paid: true }]);
    expect(sh.columns.map((c) => c.header)).toEqual(["Sent", "User ID", "Stars", "Comment", "Paid"]);
    expect(sh.rows[0][1]).toBe("553326");
    expect(sh.rows[0][2]).toBe(5);
    expect(sh.rows[0][3]).toBe("");
    expect(sh.rows[0][4]).toBe("yes");
    expect(sh.rows[0][0]).toBeInstanceOf(Date);
    expect(jsonSheet("Empty", []).columns[0].header).toBe("Nothing to export");
    expect(sheetName("Deliveries & earnings: a very long name [x]")).toHaveLength(31);
    expect(sheetName("a/b?c")).toBe("a b c");
  });
});
