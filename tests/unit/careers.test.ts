import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/supabase/public", () => ({ getSupabasePublic: () => ({}) }));
const { applyHref, distinct, filterJobs } = await import("@/lib/careers/careers");

const job = (over: Partial<Parameters<typeof filterJobs>[0][number]>) => ({
  id: "1", slug: "a", title: "Delivery courier", department: "Operations", location: "Addis Ababa (Bole)", employment_type: "full_time",
  description: "Bring orders to the pick-up points on a motorbike.", closes_on: null, published_at: "2026-12-01T00:00:00Z", ...over,
});

describe("careers", () => {
  const jobs = [job({ id: "1" }), job({ id: "2", title: "Frontend developer", department: "Engineering", location: "Remote", employment_type: "contract", description: "Next.js and TypeScript." })];
  it("searches every word in title, department, location, type and description", () => {
    expect(filterJobs(jobs, { q: "courier" }).map((j) => j.id)).toEqual(["1"]);
    expect(filterJobs(jobs, { q: "TYPESCRIPT remote" }).map((j) => j.id)).toEqual(["2"]);
    expect(filterJobs(jobs, { q: "contract" }).map((j) => j.id)).toEqual(["2"]);
    expect(filterJobs(jobs, { q: "courier remote" })).toEqual([]);
    expect(filterJobs(jobs, {}).length).toBe(2);
  });
  it("filters by department, location and job type", () => {
    expect(filterJobs(jobs, { department: "Engineering" }).map((j) => j.id)).toEqual(["2"]);
    expect(filterJobs(jobs, { location: "Addis Ababa (Bole)", type: "full_time" }).map((j) => j.id)).toEqual(["1"]);
    expect(filterJobs(jobs, { type: "internship" })).toEqual([]);
  });
  it("lists each value once, sorted", () => expect(distinct(["b", "a", "b"])).toEqual(["a", "b"]));
  it("Apply: the job's link, else its email, else the shop's email", () => {
    expect(applyHref({ apply_url: "https://forms.gle/x", apply_email: "a@b.co", title: "T" }, "shop@x.co")).toBe("https://forms.gle/x");
    expect(applyHref({ apply_url: null, apply_email: "jobs@x.co", title: "Delivery courier" }, "shop@x.co")).toBe("mailto:jobs@x.co?subject=Application%3A%20Delivery%20courier");
    expect(applyHref({ apply_url: null, apply_email: null, title: "T" }, "shop@x.co")).toMatch(/^mailto:shop@x\.co\?/);
    expect(applyHref({ apply_url: "javascript:alert(1)", apply_email: null, title: "T" }, null)).toBeNull();
  });
});
