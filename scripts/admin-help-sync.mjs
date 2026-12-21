#!/usr/bin/env node
/**
 * Admin help stays in step with the admin portal.
 *   node scripts/admin-help-sync.mjs           record the articles as reviewed (refuses an article whose code
 *                                              changed while its text did not — update the article first)
 *   node scripts/admin-help-sync.mjs --force <slug>   the code change does not affect what the article says
 *   node scripts/admin-help-sync.mjs --check   exit 1 when any article is out of date (used by the unit test)
 * The fingerprint of an article's code = every .ts/.tsx/.sql file under its `sources` in manifest.json.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = new URL("../", import.meta.url).pathname;
const DIR = join(ROOT, "src/content/admin-help");
const REVIEWED = join(DIR, "reviewed.json");

const walk = (p) => {
  const abs = join(ROOT, p);
  if (!existsSync(abs)) return [];
  if (statSync(abs).isFile()) return [p];
  return readdirSync(abs).sort().flatMap((f) => walk(join(p, f)));
};
const sha = (s) => createHash("sha256").update(s).digest("hex").slice(0, 16);

export function fingerprints() {
  const manifest = JSON.parse(readFileSync(join(DIR, "manifest.json"), "utf8"));
  return Object.fromEntries(manifest.map((a) => {
    const files = [...new Set(a.sources.flatMap(walk))].filter((f) => /\.(tsx?|sql)$/.test(f)).sort();
    const code = sha(files.map((f) => `${relative(ROOT, join(ROOT, f))}\n${readFileSync(join(ROOT, f), "utf8")}`).join("\n"));
    const articleFile = join(DIR, "articles", `${a.slug}.md`);
    const article = sha(JSON.stringify(a) + (existsSync(articleFile) ? readFileSync(articleFile, "utf8") : ""));
    return [a.slug, { code, article, files: files.length }];
  }));
}

export function outdated() {
  const now = fingerprints();
  const saved = existsSync(REVIEWED) ? JSON.parse(readFileSync(REVIEWED, "utf8")) : {};
  return Object.entries(now).filter(([slug, f]) => saved[slug]?.code !== f.code || saved[slug]?.article !== f.article).map(([slug]) => slug);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  if (args[0] === "--check") {
    const out = outdated();
    if (out.length) { console.error(`Admin help out of date: ${out.join(", ")}`); process.exit(1); }
    console.log("Admin help is up to date.");
    process.exit(0);
  }
  const force = new Set(args[0] === "--force" ? args.slice(1) : []);
  const now = fingerprints();
  const saved = existsSync(REVIEWED) ? JSON.parse(readFileSync(REVIEWED, "utf8")) : {};
  const refused = [];
  const next = {};
  for (const [slug, f] of Object.entries(now)) {
    const s = saved[slug];
    if (s && s.code !== f.code && s.article === f.article && !force.has(slug)) { refused.push(slug); next[slug] = s; continue; }
    next[slug] = { code: f.code, article: f.article };
  }
  writeFileSync(REVIEWED, JSON.stringify(next, null, 2) + "\n");
  if (refused.length) {
    console.error(`The admin pages of these help articles changed, but the articles did not: ${refused.join(", ")}.\n`
      + "Update src/content/admin-help/articles/<slug>.md (and its screenshots: npm run help:screens), then run this again.\n"
      + "If the change does not affect the help, run: node scripts/admin-help-sync.mjs --force <slug>");
    process.exit(1);
  }
  console.log(`Admin help: ${Object.keys(next).length} articles recorded as reviewed.`);
}
