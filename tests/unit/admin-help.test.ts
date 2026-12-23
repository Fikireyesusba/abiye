import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import manifest from "../../src/content/admin-help/manifest.json";
import { ADMIN_ROUTES, SERVICE_ROUTES } from "../../src/lib/auth/permissions";
import type { HelpArticleMeta } from "../../src/lib/admin/help/types";
import { parseHelp } from "../../src/components/admin/help-body";
// plain JS module (typed via allowJs)
import { outdated } from "../../scripts/admin-help-sync.mjs";

const DIR = join(__dirname, "../../src/content/admin-help");
const list = manifest as HelpArticleMeta[];

describe("admin help", () => {
  it("every admin menu section has a help article", () => {
    const covered = new Set(list.map((a) => a.route).filter(Boolean));
    expect(ADMIN_ROUTES.map((r) => r.href).filter((h) => !covered.has(h))).toEqual([]);
  });

  it("articles, slugs and screenshots are consistent", () => {
    const slugs = list.map((a) => a.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    const files = readdirSync(join(DIR, "articles")).filter((f) => f.endsWith(".md")).map((f) => f.slice(0, -3)).sort();
    expect(files).toEqual([...slugs].sort());
    const shots = list.flatMap((a) => a.shots.map((s) => s.name));
    expect(new Set(shots).size).toBe(shots.length);
    for (const a of list) {
      expect(a.route === undefined || [...ADMIN_ROUTES, ...SERVICE_ROUTES].some((r) => r.href === a.route), `${a.slug}: unknown route ${a.route}`).toBe(true);
      expect(a.sources.length, `${a.slug}: no sources`).toBeGreaterThan(0);
      for (const s of a.sources) expect(existsSync(join(__dirname, "../..", s)), `${a.slug}: missing source ${s}`).toBe(true);
      const body = readFileSync(join(DIR, "articles", `${a.slug}.md`), "utf8");
      const used = parseHelp(body).flatMap((b) => (b.kind === "img" ? [b.name] : []));
      for (const n of used) expect(a.shots.some((s) => s.name === n), `${a.slug}: picture ${n} is not in its shots`).toBe(true);
      for (const s of a.shots) {
        expect(used, `${a.slug}: screenshot ${s.name} is never shown`).toContain(s.name);
        expect(existsSync(join(DIR, "screens", `${s.name}.jpg`)), `${a.slug}: screenshot ${s.name}.jpg missing (npm run help:screens)`).toBe(true);
      }
    }
  });

  it("parses nested lists, pictures and tips", () => {
    const b = parseHelp("## A\n- one\n  - one.a\n- two\n\n![Cap](shot-x)\n> tip");
    expect(b).toEqual([{ kind: "h2", text: "A" }, { kind: "ul", items: ["one", "two"], sub: { 0: ["one.a"] } },
      { kind: "img", caption: "Cap", name: "shot-x" }, { kind: "tip", text: "tip" }]);
  });

  it("help is reviewed after every admin change (npm run help:sync)", () => {
    // An admin page changed: update its article (and screenshots), then run `npm run help:sync`.
    expect(outdated()).toEqual([]);
  });
});
