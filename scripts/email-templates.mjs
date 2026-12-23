/**
 * Writes the Supabase Auth email templates (supabase/templates/*.html) from the branded design in
 * src/lib/email/branded.ts, so they look like the code emails the website sends.
 *   node --experimental-strip-types scripts/email-templates.mjs
 * Then paste each file into Supabase → Authentication → Emails → Templates (tests/unit/email-templates.test.ts checks
 * the files are up to date).
 */
import { writeFileSync } from "node:fs";
import { authTemplates } from "../src/lib/email/branded.ts";

for (const t of authTemplates()) {
  writeFileSync(new URL(`../supabase/templates/${t.file}`, import.meta.url), t.html);
  console.log(`✓ supabase/templates/${t.file}  (subject: ${t.subject})`);
}
