import { describe, expect, it } from "vitest";
import { pickLang, slugify, youTubeId } from "@/lib/news/news";

describe("news helpers", () => {
  it("reads YouTube links (watch, youtu.be, shorts) and nothing else", () => {
    expect(youTubeId("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
    expect(youTubeId("https://youtu.be/dQw4w9WgXcQ?t=10")).toBe("dQw4w9WgXcQ");
    expect(youTubeId("https://youtube.com/shorts/dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
    expect(youTubeId("https://evil.example.com/watch?v=dQw4w9WgXcQ")).toBeNull();
    expect(youTubeId("javascript:alert(1)")).toBeNull();
    expect(youTubeId(null)).toBeNull();
  });
  it("makes web addresses from titles", () => {
    expect(slugify("Grand Opening in Bole!")).toBe("grand-opening-in-bole");
    expect(slugify("  --  ")).toBe("news");
    expect(slugify("ዜና")).toBe("news");
    expect(slugify("x".repeat(200)).length).toBeLessThanOrEqual(80);
  });
  it("uses the Amharic text when it was written, else English", () => {
    const row = { title_en: "Hello", title_am: "ሰላም", summary_en: "Sum", summary_am: null, body_en: "Body", body_am: "  " };
    expect(pickLang(row, "title", "am")).toBe("ሰላም");
    expect(pickLang(row, "title", "en")).toBe("Hello");
    expect(pickLang(row, "summary", "am")).toBe("Sum");
    expect(pickLang(row, "body", "am")).toBe("Body");
  });
});
