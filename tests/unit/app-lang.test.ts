import { describe, expect, it } from "vitest";
import { AM } from "@/lib/i18n/app-am";
import { makeT } from "@/lib/i18n/app-text";
import { allKeys } from "./app-lang-keys.mjs";

describe("courier + Business app language (English / Amharic)", () => {
  it("every English text of the two apps has an Amharic entry", async () => {
    const keys = [...((await allKeys()) as Set<string>)];
    expect(keys.length).toBeGreaterThan(400);
    expect(keys.filter((k) => !AM[k])).toEqual([]);
  });

  it("Amharic entries keep the same {placeholders}", () => {
    const ph = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");
    const wrong = Object.entries(AM).filter(([en, am]) => !am.trim() || ph(en) !== ph(am)).map(([en]) => en);
    expect(wrong).toEqual([]);
  });

  it("t() translates, fills placeholders and falls back to English", () => {
    const am = makeT("am");
    const en = makeT("en");
    expect(am("Jobs")).toBe(AM.Jobs);
    expect(en("Jobs")).toBe("Jobs");
    expect(am("{n} deliveries", { n: 3 })).toBe(AM["{n} deliveries"].replace("{n}", "3"));
    expect(en("{n} deliveries", { n: 3 })).toBe("3 deliveries");
    expect(am("A text nobody translated")).toBe("A text nobody translated");
  });
});
