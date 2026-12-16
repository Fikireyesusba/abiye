import { describe, expect, it } from "vitest";
import { fillPlaceholders, parseKbBody } from "@/lib/fikir/body";
import { buildIndex, respond, searchArticles, type FikirConfig, type FikirIntent, type FikirSynonym, type KbArticle } from "@/lib/fikir/engine";
import { kbVisible } from "@/lib/fikir/links";
import { editDistance, normalize, terms, wordMatch } from "@/lib/fikir/text";

const art = (slug: string, title: string, body: string, extra: Partial<KbArticle> = {}): KbArticle => ({
  id: `00000000-0000-0000-0000-${String(slug.length).padStart(4, "0")}${slug.replace(/[^a-f0-9]/g, "").padEnd(8, "0").slice(0, 8)}`,
  app: "customer", slug, category: "Help", tags: [], sort_order: 0, title_en: title, title_am: "", summary_en: "", summary_am: "",
  body_en: body, body_am: "", ...extra,
});
const ARTICLES: KbArticle[] = [
  art("paying", "How to pay for your order", "## Bank transfer\nSend the money by bank transfer within {minutes} minutes.\n- Use the order number as reference\n## Upload the receipt\nUpload a photo of the receipt.", { tags: ["payment", "bank"] }),
  art("tracking", "Track your order", "## Where is my order\nOpen My orders to see the status and the courier.", { tags: ["status", "where"] }),
  art("delivery", "Delivery to your door", "## Delivery fee\nThe courier brings the parcel; the fee depends on your city.", { tags: ["courier", "city"] }),
  art("wallet", "Your wallet balance", "## Top up\nAdd money to your wallet by bank transfer. Refunds go to the wallet.", { tags: ["balance", "refund"] }),
  art("returns", "Cancellations and returns", "## Cancel\nYou can cancel until the payment is approved. Refund rules follow the terms.", { tags: ["cancel", "refund"] }),
];
// Give each article a unique id (the helper above is only a readable fixture).
ARTICLES.forEach((a, i) => { a.id = `00000000-0000-4000-8000-00000000000${i}`; });
const CFG: FikirConfig = { min_score: 0.45, related_score: 0.2, clarify_gap: 0.12, templates: {} };
const SYN: FikirSynonym[] = [{ app: null, term: "money back", synonyms: ["refund"] }];
const INTENTS: FikirIntent[] = [{ id: "i1", app: "customer", name: "Pay", phrases: ["how do i pay"], article_id: ARTICLES[0].id, reply_en: "", reply_am: "", is_active: true }];
const index = buildIndex(ARTICLES);
const ask = (query: string, extra: object = {}) => respond({ query, lang: "en", ...extra }, index, CFG, SYN, INTENTS, { minutes: "30" });

describe("Fikir text helpers", () => {
  it("normalises, removes stop words and stems", () => {
    expect(normalize("What's   the STATUS?")).toBe("what the status");
    expect(terms("How do I pay for my orders?")).toEqual(["pay", "order"]);
  });
  it("tolerates small typos but not unrelated words", () => {
    expect(editDistance("order", "ordre", 2)).toBe(1);
    expect(wordMatch("paymnet", "payment")).toBeGreaterThan(0.7);
    expect(wordMatch("addis", "add")).toBe(0);
    expect(wordMatch("weather", "wallet")).toBe(0);
  });
});

describe("knowledge base body", () => {
  it("splits headings, bullets and steps — plain text only", () => {
    const s = parseKbBody("Intro\n## Steps\n1. One\n2. Two\n- a <b>bullet</b>");
    expect(s[0]).toEqual({ heading: null, blocks: [{ kind: "p", text: "Intro" }] });
    expect(s[1].heading).toBe("Steps");
    expect(s[1].blocks).toEqual([{ kind: "ol", items: ["One", "Two"] }, { kind: "ul", items: ["a <b>bullet</b>"] }]);
  });
  it("fills known placeholders and leaves unknown ones", () => {
    expect(fillPlaceholders("{minutes} min, {x}", { minutes: "30" })).toBe("30 min, {x}");
  });
  it("hides articles of a switched-off service (customer only)", () => {
    expect(kbVisible("customer", "wallet", { wallet: false })).toBe(false);
    expect(kbVisible("customer", "wallet", { wallet: true })).toBe(true);
    expect(kbVisible("courier", "wallet", { wallet: false })).toBe(true);
  });
});

describe("Fikir answers only from the articles", () => {
  it("answers with the best section, quoting the article text", () => {
    const r = ask("I uploaded the receipt photo");
    expect(r.outcome).toBe("answer");
    expect(r.answer?.slug).toBe("paying");
    expect(r.answer?.heading).toBe("Upload the receipt");
    expect(r.answer?.excerpt).toContain("Upload a photo of the receipt.");
  });
  it("uses intents first and fills placeholders", () => {
    const r = ask("How do I pay?");
    expect(r.outcome).toBe("intent");
    expect(r.answer?.slug).toBe("paying");
    expect(r.answer?.excerpt).toContain("30 minutes");
  });
  it("handles typos", () => {
    expect(ask("how much is the delivry fee for my cty").answer?.slug).toBe("delivery");
  });
  it("asks which topic when two articles fit equally (synonyms count)", () => {
    const r = ask("money back");
    expect(r.outcome).toBe("clarify");
    expect(r.options?.map((o) => o.slug)).toEqual(expect.arrayContaining(["returns", "wallet"]));
    const picked = ask("", { choose: r.options![0].articleId });
    expect(picked.outcome).toBe("answer");
  });
  it("never makes up an answer: unrelated questions offer a ticket", () => {
    const r = ask("what is the weather in Paris tomorrow");
    expect(r.outcome).toBe("no_answer");
    expect(r.answer).toBeUndefined();
    expect(r.offerTicket).toBe(true);
  });
  it("greets and asks for a person", () => {
    expect(ask("hello").outcome).toBe("greeting");
    expect(ask("I want to talk to a human").offerTicket).toBe(true);
  });
  it("search returns ranked articles above the related threshold", () => {
    const hits = searchArticles("track order status", index, SYN, CFG, "en");
    expect(hits[0] && index.articles.get(hits[0].articleId)?.slug).toBe("tracking");
  });
});
