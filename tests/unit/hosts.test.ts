import { afterEach, describe, expect, it, vi } from "vitest";
import { homeSurfaceForRole, pathAllowed, roleAllowedOn, surfaceForHost, surfaceUrl } from "@/lib/security/hosts";

const set = () => {
  vi.stubEnv("CUSTOMER_HOST", "abiye.site");
  vi.stubEnv("STAFF_HOST", "ocs.abiye.site");
  vi.stubEnv("SUPER_ADMIN_HOST", "https://operations.abiye.site/");
  vi.stubEnv("COURIER_HOST", "Courier.Abiye.Site");
};

describe("separate addresses", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("not configured (or only partly) → no split: everything allowed", () => {
    expect(surfaceForHost("ocs.abiye.site")).toBeNull();
    vi.stubEnv("STAFF_HOST", "ocs.abiye.site");
    expect(surfaceForHost("ocs.abiye.site")).toBeNull();
    expect(roleAllowedOn(null, "super_admin")).toBe(true);
    expect(surfaceUrl("staff")).toBeNull();
  });

  it("each address serves its own part (ports and letter case ignored; unknown → customer)", () => {
    set();
    expect(surfaceForHost("abiye.site")).toBe("customer");
    expect(surfaceForHost("ocs.abiye.site:443")).toBe("staff");
    expect(surfaceForHost("operations.abiye.site")).toBe("super");
    expect(surfaceForHost("courier.abiye.site")).toBe("courier");
    expect(surfaceForHost("abiye-git-x.vercel.app")).toBe("customer");
    expect(surfaceUrl("super")).toBe("https://operations.abiye.site");
  });

  it("who may sign in where", () => {
    expect(roleAllowedOn("super", "super_admin")).toBe(true);
    expect(roleAllowedOn("super", "manager")).toBe(false);
    expect(roleAllowedOn("staff", "manager")).toBe(true);
    expect(roleAllowedOn("staff", "cashier")).toBe(true); // custom permission sets use the staff address
    expect(roleAllowedOn("staff", "super_admin")).toBe(false);
    expect(roleAllowedOn("staff", "courier")).toBe(false);
    expect(roleAllowedOn("courier", "courier")).toBe(true);
    expect(roleAllowedOn("courier", "manager")).toBe(false);
    expect(roleAllowedOn("customer", "super_admin")).toBe(false);
    expect(homeSurfaceForRole("courier")).toBe("courier");
  });

  it("pages per address", () => {
    expect(pathAllowed("customer", "/admin")).toBe(false);
    expect(pathAllowed("customer", "/courier")).toBe(false);
    expect(pathAllowed("customer", "/shop")).toBe(true);
    expect(pathAllowed("staff", "/admin/orders")).toBe(true);
    expect(pathAllowed("staff", "/")).toBe(false);
    expect(pathAllowed("super", "/account")).toBe(false);
    expect(pathAllowed("courier", "/courier")).toBe(true);
    expect(pathAllowed("courier", "/admin/login")).toBe(true);
    expect(pathAllowed("courier", "/admin/mfa")).toBe(true);
    expect(pathAllowed("courier", "/admin/orders")).toBe(false);
  });
});

describe("HR portal address", () => {
  afterEach(() => vi.unstubAllEnvs());
  const base = { CUSTOMER_HOST: "abiye.site", STAFF_HOST: "ocs.abiye.site", SUPER_ADMIN_HOST: "operations.abiye.site", COURIER_HOST: "courier.abiye.site" };
  const stub = (env: Record<string, string>) => Object.entries(env).forEach(([k, v]) => vi.stubEnv(k, v));

  it("without HR_HOST: /hr opens on the staff and Super Admin addresses", () => {
    stub(base);
    expect(pathAllowed("staff", "/hr")).toBe(true);
    expect(pathAllowed("super", "/hr/employees/x")).toBe(true);
    expect(pathAllowed("customer", "/hr")).toBe(false);
    expect(pathAllowed("courier", "/hr")).toBe(false);
  });

  it("with HR_HOST: only the HR address opens /hr, and it opens nothing else", () => {
    stub({ ...base, HR_HOST: "hr.abiye.site" });
    expect(surfaceForHost("hr.abiye.site")).toBe("hr");
    expect(pathAllowed("hr", "/hr")).toBe(true);
    expect(pathAllowed("hr", "/admin/login")).toBe(true);
    expect(pathAllowed("hr", "/admin/mfa")).toBe(true);
    expect(pathAllowed("hr", "/admin/orders")).toBe(false);
    expect(pathAllowed("hr", "/")).toBe(false);
    expect(pathAllowed("staff", "/hr")).toBe(false);
    expect(roleAllowedOn("hr", "manager")).toBe(true);
    expect(roleAllowedOn("hr", "super_admin")).toBe(true);
    expect(roleAllowedOn("hr", "courier")).toBe(false);
    expect(roleAllowedOn("hr", "partner")).toBe(false);
    expect(surfaceUrl("hr")).toBe("https://hr.abiye.site");
  });
});

describe("Abiye Business address (partner shops)", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("without BUSINESS_HOST: partner shops use the courier address", () => {
    set();
    expect(roleAllowedOn("courier", "partner")).toBe(true);
    expect(pathAllowed("courier", "/business")).toBe(true);
    expect(homeSurfaceForRole("partner")).toBe("courier");
    expect(roleAllowedOn("staff", "partner")).toBe(false);
    expect(pathAllowed("customer", "/business")).toBe(false);
  });
  it("with BUSINESS_HOST: its own address, couriers and partners apart", () => {
    set();
    vi.stubEnv("BUSINESS_HOST", "business.abiye.site");
    expect(surfaceForHost("business.abiye.site")).toBe("business");
    expect(roleAllowedOn("business", "partner")).toBe(true);
    expect(roleAllowedOn("business", "courier")).toBe(false);
    expect(roleAllowedOn("courier", "partner")).toBe(false);
    expect(pathAllowed("courier", "/business")).toBe(false);
    expect(pathAllowed("business", "/business/earnings")).toBe(true);
    expect(pathAllowed("business", "/admin/login")).toBe(true);
    expect(pathAllowed("business", "/courier")).toBe(false);
    expect(homeSurfaceForRole("partner")).toBe("business");
    expect(surfaceUrl("business")).toBe("https://business.abiye.site");
  });
});
