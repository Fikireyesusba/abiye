/**
 * Text handling for Fikir's search: normalising, tokenising (English + Amharic), light English stemming,
 * stop words and typo-tolerant word matching. Pure functions (unit tested in tests/unit/fikir.test.ts).
 */

// Ethiopic punctuation (። ፣ ፤ ፥ ፦ ፧ ፨) and common ASCII / Unicode punctuation become spaces.
const PUNCT = /[፡-፨\p{P}\p{S}]+/gu;

export function normalize(s: string): string {
  return s.normalize("NFC").toLowerCase().replace(/[’']s\b/g, "").replace(/[’']/g, "").replace(PUNCT, " ").replace(/\s+/g, " ").trim();
}

const STOP_EN = new Set(("a an the and or but if then so of to in on at for from by with about as into over after before is are was were be been being am "
  + "do does did done doing have has had i me my mine we us our you your yours he she it its they them their this that these those there here "
  + "what which who whom whose when where why how can could would should will shall may might must please pls hi hey hello thanks thank "
  + "want need like know tell show get got let im ive dont cant isnt any some much many more most very just also too not no yes ok okay").split(" "));
// Frequent Amharic function words (question words stay: they carry little meaning for matching).
const STOP_AM = new Set(["እና", "ወይም", "ነው", "ናቸው", "ነበር", "እንዴት", "ምን", "ምንድን", "ምንድነው", "የት", "መቼ", "ለምን", "ማን", "እባክዎ", "እባክህ", "እባክሽ",
  "ይህ", "ያ", "እዚህ", "እዚያ", "ላይ", "ውስጥ", "ጋር", "ስለ", "ግን", "እኔ", "እኛ", "እርስዎ", "አንተ", "አንቺ", "ሰላም", "አመሰግናለሁ"]);

export const isEthiopic = (w: string) => /[ሀ-፿]/.test(w);
const unprefix = (w: string) => (w.length > 3 ? w.replace(/^(እንደ|የ|በ|ለ|ከ)/, "") : w);

/** Very light English stemmer: enough to match payment/payments, delivering/delivered/delivery-ish forms. */
export function stem(w: string): string {
  if (isEthiopic(w) || w.length <= 3 || /\d/.test(w)) return w;
  let s = w;
  if (s.endsWith("ies") && s.length > 4) s = `${s.slice(0, -3)}y`;
  else if (s.endsWith("sses")) s = s.slice(0, -2);
  else if (s.endsWith("es") && /(ch|sh|x|ss|z)es$/.test(s)) s = s.slice(0, -2);
  else if (s.endsWith("s") && !s.endsWith("ss") && !s.endsWith("us") && !s.endsWith("is")) s = s.slice(0, -1);
  if (s.endsWith("ing") && s.length > 5) s = s.slice(0, -3);
  else if (s.endsWith("ed") && s.length > 4) s = s.slice(0, -2);
  else if (s.endsWith("ly") && s.length > 4) s = s.slice(0, -2);
  if (/(.)\1$/.test(s) && !/(ll|ss|zz)$/.test(s) && s.length > 3) s = s.slice(0, -1);
  if (s.endsWith("e") && s.length > 4) s = s.slice(0, -1);
  return s;
}

/** All words (normalised), stop words included. */
export const words = (s: string): string[] => normalize(s).split(" ").filter(Boolean);

/** Search terms: words without stop words, stemmed. */
export function terms(s: string): string[] {
  return words(s).filter((w) => !STOP_EN.has(w) && !STOP_AM.has(w)).map(stem).filter((w) => (w.length > 1 || isEthiopic(w)) && !STOP_EN.has(w));
}

/** Damerau–Levenshtein distance, stops early once it exceeds `max`. */
export function editDistance(a: string, b: string, max: number): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const prev2 = new Array<number>(b.length + 1).fill(0);
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = new Array<number>(b.length + 1);
    cur[0] = i;
    let rowMin = cur[0];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
      cur[j] = v;
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    for (let j = 0; j <= b.length; j++) prev2[j] = prev[j];
    prev = cur;
  }
  return prev[b.length];
}

/**
 * How well a query word matches an indexed word: 1 exact, 0.85 one typo (words of 4+ letters) or two typos (8+),
 * 0.7 when one is the start of the other (Amharic words carry prefixes/suffixes; also "deliver" vs "delivery"), else 0.
 */
export function wordMatch(q: string, t: string): number {
  if (q === t) return 1;
  const short = Math.min(q.length, t.length);
  if (short >= (isEthiopic(q) ? 2 : 4) && (t.startsWith(q) || q.startsWith(t)) && Math.max(q.length, t.length) - short <= 4) return isEthiopic(q) ? 0.8 : 0.7;
  // Amharic prefixes (የ, በ, ለ, ከ, እንደ): "የህትመት" is "ህትመት".
  if (isEthiopic(q) && unprefix(q) === unprefix(t)) return 0.95;
  if (isEthiopic(q) && short >= 2 && (t.includes(q) || q.includes(t)) && Math.max(q.length, t.length) - short <= 3) return 0.65;
  // Three-letter words: only swapped letters ("pya" → "pay").
  if (short === 3 && q.length === 3 && t.length === 3) return editDistance(q, t, 1) === 1 && [...q].sort().join("") === [...t].sort().join("") ? 0.8 : 0;
  const max = short >= 8 ? 2 : short >= 4 ? 1 : 0;
  if (max === 0) return 0;
  const d = editDistance(q, t, max);
  return d <= max ? (d === 1 && short >= 5 ? 0.85 : 0.75) : 0;
}
