import { describe, expect, it } from "vitest";
import { formatDate, formatDateTime, formatDatesIn, formatDay, formatMonth } from "@/lib/datetime";
import { toIsoValue, toShown } from "@/components/ui/date-input";

describe("dates are dd.mm.yyyy everywhere", () => {
  it("formats in Warsaw time, same in both languages", () => {
    expect(formatDateTime("2026-09-22T12:05:00Z", "en")).toBe("22.09.2026, 14:05");
    expect(formatDateTime("2026-09-22T12:05:00Z", "am")).toBe("22.09.2026, 14:05");
    expect(formatDate("2026-12-31T23:30:00Z", "en")).toBe("01.01.2027");
    expect(formatDay("2026-09-22")).toBe("22.09.2026");
    expect(formatMonth("2026-09")).toBe("09.2026");
  });
  it("rewrites dates inside text but not inside names", () => {
    expect(formatDatesIn("expires_on: 2027-01-01, at 2026-09-22T12:05:00+00:00")).toBe("expires_on: 01.01.2027, at 22.09.2026, 14:05");
    expect(formatDatesIn("promotions-2026-11-01_to_2026-11-23.xlsx")).toBe("promotions-2026-11-01_to_2026-11-23.xlsx");
  });
  it("date fields accept 22.09.2026, 22/9/2026 or 2026-09-22 and send 2026-09-22", () => {
    expect(toIsoValue("date", "22.09.2026")).toBe("2026-09-22");
    expect(toIsoValue("date", "22/9/2026")).toBe("2026-09-22");
    expect(toIsoValue("date", "2026-09-22")).toBe("2026-09-22");
    expect(toIsoValue("date", "31.02.2026")).toBeNull();
    expect(toIsoValue("date", "")).toBe("");
    expect(toIsoValue("datetime", "22.09.2026 14:05")).toBe("2026-09-22T14:05");
    expect(toIsoValue("datetime", "22.09.2026 25:00")).toBeNull();
    expect(toIsoValue("month", "09.2026")).toBe("2026-09");
    expect(toShown("date", "2026-09-22")).toBe("22.09.2026");
    expect(toShown("datetime", "2026-09-22T14:05")).toBe("22.09.2026 14:05");
    expect(toShown("month", "2026-09")).toBe("09.2026");
  });
});
