// Collects every English text of the courier app and the Business app that must have an Amharic entry in
// src/lib/i18n/app-am.ts. Used by app-lang.test.ts; `node tests/unit/app-lang-keys.mjs` prints the missing ones.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL("../../", import.meta.url).pathname;
const walk = (dir) => readdirSync(join(ROOT, dir)).flatMap((f) => {
  const p = join(dir, f);
  return statSync(join(ROOT, p)).isDirectory() ? walk(p) : /\.tsx?$/.test(f) ? [p] : [];
});

/** Screens and components of the two apps (everything visible goes through t(), tr(), submitLabel or confirm). */
export const UI_FILES = [
  ...walk("src/app/courier"), ...walk("src/app/business"),
  ...walk("src/components/business"), ...walk("src/components/courier"),
  "src/components/requests/partner-requests.tsx", "src/components/payments/payment-history.tsx",
  "src/components/pwa/courier-install.tsx", "src/components/pwa/business-install.tsx",
  "src/components/billing/billing-view.tsx", "src/components/terms/terms-page.tsx",
  "src/components/admin/action-form.tsx", "src/lib/identity/app-text.ts",
];
/** Server actions of the two apps: their messages are shown translated (ActionForm / chat). */
export const ACTION_FILES = [
  "src/lib/courier/actions.ts", "src/lib/courier/push-actions.ts", ...walk("src/lib/business"),
  "src/lib/requests/actions.ts", "src/lib/tickets/images.ts",
];

const STR = /"((?:[^"\\]|\\.)*)"/g;
const unescape = (s) => s.replace(/\\(.)/g, "$1");

/** The text inside t( … ) up to its closing parenthesis. */
function calls(src, re) {
  const out = [];
  for (const m of src.matchAll(re)) {
    let depth = 1, i = m.index + m[0].length, inStr = null;
    const start = i;
    for (; i < src.length && depth > 0; i++) {
      const c = src[i];
      if (inStr) { if (c === "\\") i++; else if (c === inStr) inStr = null; continue; }
      if (c === '"' || c === "'" || c === "`") inStr = c;
      else if (c === "(") depth++;
      else if (c === ")") depth--;
    }
    out.push(src.slice(start, i - 1));
  }
  return out;
}

function literals(code) {
  const out = [];
  for (const m of code.matchAll(STR)) {
    const before = code.slice(Math.max(0, m.index - 5), m.index);
    if (/[=!]==\s*$/.test(before)) continue; // a comparison, not a text
    // Stop at the vars object: { n: … } holds no texts.
    if (code.slice(0, m.index).includes("{ ") && /,\s*\{[^}]*$/.test(code.slice(0, m.index))) continue;
    const s = unescape(m[1]);
    if (s.trim()) out.push(s);
  }
  return out;
}

export function uiKeys() {
  const keys = new Set();
  for (const f of UI_FILES) {
    const src = readFileSync(join(ROOT, f), "utf8");
    for (const c of calls(src, /\b(?:t|tr)\(/g)) literals(c).forEach((k) => keys.add(k));
    for (const m of src.matchAll(/\b(?:submitLabel|confirm)=(?:"((?:[^"\\]|\\.)*)"|\{([^}]*)\})/g)) {
      if (m[1]) keys.add(unescape(m[1]));
      else literals(m[2]).forEach((k) => keys.add(k));
    }
    for (const m of src.matchAll(/\blabel: "((?:[^"\\]|\\.)*)"/g)) if (f.includes("-nav")) keys.add(unescape(m[1]));
    for (const m of src.matchAll(/\bfield\("[^"]*"(?: as [^,]+)?, "((?:[^"\\]|\\.)*)"/g)) keys.add(unescape(m[1]));
  }
  return keys;
}

/** Sentences in the actions: start with a capital letter, contain a space, end with . ! or ? (or a short label). */
export function actionKeys() {
  const keys = new Set();
  for (const f of ACTION_FILES) {
    const src = readFileSync(join(ROOT, f), "utf8");
    for (const m of src.matchAll(STR)) {
      const s = unescape(m[1]);
      if (/^[A-Z“]/.test(s) && / /.test(s) && /[.!?)]$/.test(s) && !/^(use |Bearer )/.test(s)) keys.add(s);
    }
    // Texts translated on the server: getAppT())("…", { … })
    for (const c of calls(src, /getAppT\(\)\)\(/g)) literals(c).forEach((k) => keys.add(k));
  }
  return keys;
}

/** Texts held in label maps (topics, statuses, impact, priority, chat). */
export async function mapKeys() {
  const keys = new Set();
  const topics = await import(join(ROOT, "src/lib/requests/topics.ts"));
  for (const v of Object.values(topics.TOPIC_LABEL)) keys.add(v);
  for (const v of Object.values(topics.REQUEST_LABEL)) keys.add(v);
  for (const v of Object.values(topics.TICKET_STATUS)) keys.add(v.label);
  for (const v of Object.values(topics.REQUEST_STATUS)) keys.add(v.label);
  const prio = readFileSync(join(ROOT, "src/lib/tickets/priority.ts"), "utf8");
  for (const m of prio.slice(prio.indexOf("IMPACT_LABEL")).matchAll(/: "([^"]+)"/g)) keys.add(m[1]);
  const badge = readFileSync(join(ROOT, "src/components/tickets/priority-badge.tsx"), "utf8");
  for (const m of badge.matchAll(/\d: "(P\d[^"]+)"/g)) keys.add(m[1]);
  const chat = readFileSync(join(ROOT, "src/components/tickets/ticket-chat.tsx"), "utf8");
  const defaults = chat.slice(chat.indexOf("DEFAULT_LABELS"), chat.indexOf("};", chat.indexOf("DEFAULT_LABELS")));
  for (const m of defaults.matchAll(/: "((?:[^"\\]|\\.)*)"/g)) keys.add(unescape(m[1]));
  const vehicles = readFileSync(join(ROOT, "src/app/courier/profile/page.tsx"), "utf8").match(/VEHICLE[^{]*\{([^}]*)\}/)[1];
  for (const m of vehicles.matchAll(/: "([^"]+)"/g)) keys.add(m[1]);
  return keys;
}

export async function allKeys() {
  return new Set([...uiKeys(), ...actionKeys(), ...(await mapKeys())]);
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop())) {
  const am = readFileSync(join(ROOT, "src/lib/i18n/app-am.ts"), "utf8");
  const have = new Set([...am.matchAll(/^\s*"((?:[^"\\]|\\.)*)":/gm)].map((m) => unescape(m[1])));
  const keys = [...(await allKeys())].sort();
  const missing = keys.filter((k) => !have.has(k));
  console.log(JSON.stringify(process.argv.includes("--all") ? keys : missing, null, 1));
  console.error(`${keys.length} texts, ${missing.length} missing`);
}
