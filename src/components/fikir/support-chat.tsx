"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowUpRight, BookOpen, Check, ChevronRight, ExternalLink, FileText, Loader2, RotateCcw, Search, Send, ShieldCheck, Sparkles, X } from "lucide-react";
import { fikirFeedback, fikirSend, fikirTicket, fikirVisitorSend, visitorTechnicalTicket, type FikirError, type FikirSearched } from "@/lib/fikir/actions";
import type { ArticleRef, FikirReply } from "@/lib/fikir/engine";
import type { Impact } from "@/lib/tickets/priority";
import type { SupportLabels } from "@/lib/fikir/support-labels";
import { KB_BASE } from "@/lib/fikir/links";
import { cn } from "@/lib/utils";

/** After this many questions, the next one goes to the team as a ticket instead. */
const MAX_QUESTIONS = 3;
const ORDER_RE = /^[A-Z]{2,4}-?\d{3,8}$/;
/** "No" typed instead of pressing the button. */
const NO_RE = /^(no|nope|no thanks?|nothing|that'?s all|አይ|የለም|አይደለም|በቃ)[.!\s]*$/i;

type BotReply = FikirReply & { messageId: number };
/** How the answer was found: shown under it ("Checked 42 articles in 7 s"). */
type Found = FikirSearched & { seconds: number };
type Msg =
  | { role: "user"; text: string }
  | { role: "bot"; reply: BotReply; hrefs: Record<string, string>; found?: Found }
  | { role: "say"; text: string; href?: string; linkLabel?: string };
type Stage = "chat" | "followup" | "noanswer" | "ticket" | "report" | "closed" | "done";
type Step = "topic" | "order" | "title" | "impact" | "details" | "confirm";
type Option<K extends string = string> = { key: K; label: string };
/** The search in progress (the card with steps while Fiki looks through the help center). */
interface Research { started: number; ms: number; open: boolean; searched?: FikirSearched; titles: string[] }

/** A search starting now. */
const newResearch = (open: boolean): Research => ({ started: Date.now(), ms: researchTime(open), open, titles: [] });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, Math.max(0, ms)));
/**
 * How long Fiki takes to look through the help center: 5–10 s for a question (2–3.5 s to open an article picked from
 * a list), so the steps can be followed. Browsers driven by tests (navigator.webdriver) do not wait.
 */
function researchTime(open: boolean): number {
  if (typeof navigator !== "undefined" && navigator.webdriver) return 0;
  return open ? 2000 + Math.random() * 1500 : 5000 + Math.random() * 5000;
}
interface Draft { topic?: string; orderNumber?: string; subject?: string; impact?: Impact; details?: string }

/**
 * Help & support: Fiki answers from the help articles first. After an answer it asks "anything else?":
 * "No" closes the chat; asking on and on (or no answer found) leads to a ticket, Fiki asking each detail in turn
 * (topic → order when needed → title → how bad → details → check and send). The chat is attached to the ticket.
 */
export function SupportChat({ app, name, avatar, orders = [], labels, topics, impacts, orderRequired = [], orderOptional = [], form, visitor, floating, helpHome, suggestions = [] }: {
  /** Common questions (Admin → Knowledge base → Fiki → Suggested questions), already in the app's language. */
  suggestions?: string[];
  /** A small button fixed in the bottom-right corner (stays while scrolling); the chat opens as a panel above it. */
  floating?: boolean;
  /**
   * Visitors who are not signed in (customer website): Fiki answers only from the public help articles; instead of
   * a ticket it offers "Sign in to ask our team", "Contact us" and "Report a technical issue" (the only ticket a
   * visitor can send: name, email or phone and what happened). Nothing else is stored.
   */
  visitor?: { signInHref: string; contactHref: string };
  /** The plain ticket form: shown under the chat only once Fiki could not help (no answer, or the ticket steps started). */
  form?: React.ReactNode;
  app: "customer" | "courier" | "shop"; name: string; avatar: string; orders?: string[];
  /** Full address of the help center (opens in the browser, outside the app). */
  helpHome?: string;
  /** Texts in the app's language (messages → fikirSupport). */
  labels: SupportLabels;
  /** Ticket topics and "how bad" choices of this app, already in its language. */
  topics: Option[]; impacts: Option<Impact>[];
  /** Topics that need an order number / may have one (customer website). */
  orderRequired?: readonly string[]; orderOptional?: readonly string[];
}) {
  const t = (key: string, vars: Record<string, string | number> = {}) => {
    const raw = key.startsWith("errors.") ? labels.errors[key.slice(7) as keyof SupportLabels["errors"]] : labels[key as Exclude<keyof SupportLabels, "errors">];
    return String(raw ?? key).replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
  };
  const kbHome = helpHome ?? KB_BASE[app];
  const topicLabel = (k: string) => topics.find((x) => x.key === k)?.label ?? k;
  const impactLabel = (k: string) => impacts.find((x) => x.key === k)?.label ?? k;
  const router = useRouter();
  // Closed until the user taps "Ask {name}"; closing keeps the conversation.
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [stage, setStage] = useState<Stage>("chat");
  const [step, setStep] = useState<Step>("topic");
  const [draft, setDraft] = useState<Draft>({});
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [asked, setAsked] = useState(0);
  // Visitors: the last question and the articles of the last answer, for follow-ups (nothing is stored on the server).
  const [visitorCtx, setVisitorCtx] = useState<{ prevQuery?: string; prevArticleIds?: string[] }>({});
  const [text, setText] = useState("");
  const [hint, setHint] = useState<string | null>(null);
  // Visitors: the "technical issue" form.
  const [report, setReport] = useState({ name: "", contact: "", details: "" });
  const [pending, start] = useTransition();
  const [research, setResearch] = useState<Research | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    // A new answer: show it from its start (it can be longer than the window); otherwise follow the newest line.
    const bots = list.querySelectorAll<HTMLElement>("[data-testid=support-chat-bot]");
    const last = bots[bots.length - 1];
    const newAnswer = !pending && last && msgs.map((m) => m.role).lastIndexOf("bot") >= msgs.length - 2 && last.offsetHeight > list.clientHeight * 0.6;
    list.scrollTo({ top: newAnswer ? last.offsetTop - 12 : list.scrollHeight, behavior: "smooth" });
  }, [msgs, pending, stage, step, research?.titles.length, research?.searched]);

  const say = (...lines: (string | Omit<Extract<Msg, { role: "say" }>, "role">)[]) =>
    setMsgs((m) => [...m, ...lines.map((l) => (typeof l === "string" ? { role: "say" as const, text: l } : { role: "say" as const, ...l }))]);
  const errorText = (e: FikirError | "ticket" | "order") => t(`errors.${e}`, { name });
  const focus = () => setTimeout(() => inputRef.current?.focus(), 50);
  const firstQuestion = () => (msgs.find((m) => m.role === "user") as { text: string } | undefined)?.text ?? "";
  const lastAnswer = () => [...msgs].reverse().find((m): m is Extract<Msg, { role: "bot" }> => m.role === "bot" && Boolean(m.reply.answer));

  function startTicket(intro: string) {
    // Visitors cannot open a ticket: they sign in (or contact us) instead.
    if (visitor) { setStage("noanswer"); say(intro); return; }
    setStage("ticket");
    setStep("topic");
    setDraft({});
    say(intro, t("askTopic"));
  }

  function ask(message: string, choose?: ArticleRef) {
    const q = message.trim();
    if ((!q && !choose) || pending) return;
    setText("");
    setMsgs((m) => [...m, { role: "user", text: choose ? choose.title : q }]);
    // "No" after an answer: close the chat.
    if (!choose && stage === "followup" && NO_RE.test(q)) return close();
    // Still asking after several answers: our team takes over.
    if (!choose && asked >= MAX_QUESTIONS) return startTicket(t(visitor ? "visitorKeepAsking" : "keepAsking"));
    // Fiki looks through the help center step by step (see ResearchCard); the answer comes when the search is done.
    // Set outside the transition so the search card shows at once.
    const job = newResearch(Boolean(choose));
    const { started, ms } = job;
    setResearch(job);
    start(async () => {
      const failed = { ok: false as const, error: "invalid" as const };
      const r = visitor
        ? await fikirVisitorSend({ message: choose ? "" : q, choose: choose?.articleId, ...visitorCtx }).catch(() => failed)
        : await fikirSend({ app, conversationId, message: choose ? "" : q, choose: choose?.articleId }).catch(() => failed);
      if (r.ok) {
        const rep = r.reply;
        const titles = [rep.answer?.title, ...(rep.options ?? []).map((o) => o.title), ...(rep.related ?? []).map((o) => o.title)].filter((x): x is string => Boolean(x));
        setResearch((x) => (x && x.started === started ? { ...x, searched: r.searched, titles: [...new Set(titles)].slice(0, 4) } : x));
      }
      // A greeting, a thank-you or an error needs no search.
      const quick = !r.ok || r.reply.outcome === "greeting" || r.reply.outcome === "thanks" || (r.reply.offerTicket && !r.reply.answer);
      await sleep((quick ? Math.min(ms, 1200) : ms) - (Date.now() - started));
      setResearch(null);
      const found: Found | undefined = r.ok && !quick ? { ...r.searched, seconds: Math.max(1, Math.round((Date.now() - started) / 1000)) } : undefined;
      if (!r.ok) {
        if (visitor && r.error === "daily") { setStage("noanswer"); say(t("visitorDaily")); return; }
        say(errorText(r.error));
        // Fiki off or the daily limit: go straight to the ticket.
        if (r.error === "off" || r.error === "daily") startTicket(t(visitor ? "visitorNotFound" : "startTicket"));
        return;
      }
      if ("conversationId" in r && typeof r.conversationId === "string") setConversationId(r.conversationId);
      else setVisitorCtx({ prevQuery: choose ? undefined : q, prevArticleIds: r.reply.articleIds.slice(0, 5) });
      const o = r.reply.outcome;
      // "I want to talk to a person / a ticket": Fiki first tries to help, so the question comes first
      // (its "send a ticket?" reply is not shown then).
      if (o === "intent" && r.reply.offerTicket && !r.reply.answer && asked === 0) { setStage("chat"); say(t(visitor ? "visitorTellFirst" : "tellFirst")); focus(); return; }
      // Visitors: Fiki's "shall I send a ticket?" line is not shown (they sign in for that).
      if (!(visitor && r.reply.offerTicket && !r.reply.answer)) setMsgs((m) => [...m, { role: "bot", reply: r.reply, hrefs: r.hrefs, found }]);
      if (o === "intent" && r.reply.offerTicket && !r.reply.answer) return startTicket(t(visitor ? "visitorNotFound" : "startTicket"));
      if (o === "answer" || o === "intent") { setAsked((n) => n + 1); setStage("followup"); say(t("anythingElse")); return; }
      if (o === "no_answer") { setAsked((n) => n + 1); setStage("noanswer"); say(t(visitor ? "visitorNotFound" : "notFound")); return; }
      if (o === "thanks") { setStage("followup"); say(t("anythingElse")); return; }
      setStage("chat"); // greeting, or a choice between articles
    });
  }

  function close() {
    const a = lastAnswer();
    if (a && a.reply.messageId) void fikirFeedback({ app, messageId: a.reply.messageId, value: 1 });
    setStage("closed");
    say(t("closed"));
  }

  /** The answer did not solve it: count it as not helpful, then our team takes over (ticket). */
  function notHelped() {
    setMsgs((m) => [...m, { role: "user", text: t("didntHelp") }]);
    const a = lastAnswer();
    if (a && a.reply.messageId) void fikirFeedback({ app, messageId: a.reply.messageId, value: -1 });
    startTicket(t(visitor ? "visitorSorry" : "sorryTicket"));
  }

  function more() {
    setMsgs((m) => [...m, { role: "user", text: t("yesMore") }]);
    if (asked >= MAX_QUESTIONS) return startTicket(t(visitor ? "visitorKeepAsking" : "keepAsking"));
    setStage("chat");
    say(t("askNext"));
    focus();
  }

  // ---- ticket steps
  const orderStep = (topic: string) => orderRequired.includes(topic) || orderOptional.includes(topic);
  function pickTopic(topic: string) {
    setMsgs((m) => [...m, { role: "user", text: topicLabel(topic) }]);
    setDraft((d) => ({ ...d, topic }));
    if (orderStep(topic)) { setStep("order"); say(orderRequired.includes(topic) ? t("askOrder") : t("askOrderOptional")); focus(); }
    else { setStep("title"); say(t("askTitle")); focus(); }
  }
  function giveOrder(value: string | null) {
    const v = value?.trim().toUpperCase() ?? "";
    if (value !== null && !ORDER_RE.test(v)) return setHint(t("orderFormat"));
    setHint(null);
    setText("");
    setMsgs((m) => [...m, { role: "user", text: value === null ? t("skip") : v }]);
    setDraft((d) => ({ ...d, orderNumber: value === null ? undefined : v }));
    setStep("title");
    say(t("askTitle"));
    focus();
  }
  function giveTitle(value: string) {
    const v = value.trim().slice(0, 120);
    if (v.length < 3) return setHint(t("titleShort"));
    setHint(null);
    setText("");
    setMsgs((m) => [...m, { role: "user", text: v }]);
    setDraft((d) => ({ ...d, subject: v }));
    setStep("impact");
    say(t("askImpact"));
  }
  function pickImpact(impact: Impact) {
    setMsgs((m) => [...m, { role: "user", text: impactLabel(impact) }]);
    setDraft((d) => ({ ...d, impact }));
    setStep("details");
    say(t("askDetails"));
    focus();
  }
  function giveDetails(value: string) {
    const v = value.trim().slice(0, 2000);
    if (v.length < 10) return setHint(t("detailsShort"));
    setHint(null);
    setText("");
    setMsgs((m) => [...m, { role: "user", text: v }]);
    setDraft((d) => ({ ...d, details: v }));
    setStep("confirm");
    say(t("summary"));
  }

  function sendTicket() {
    if (pending || !draft.topic || !draft.subject || !draft.details) return;
    // The chat goes with the ticket so the team sees what was already tried.
    const lines = msgs.flatMap((m) => (m.role === "user" ? [`${t("you")}: ${m.text}`] : m.role === "bot" ? [`${name}: ${m.reply.answer ? `${m.reply.text.split("\n")[0]} [${m.reply.answer.title}]` : m.reply.text}`] : []));
    let details = draft.details;
    if (lines.length && conversationId) details += `\n\n${t("transcript", { name })}\n${lines.join("\n")}`;
    if (details.length > 3000) details = `${details.slice(0, 2999)}…`;
    start(async () => {
      const r = await fikirTicket({ app, conversationId, subject: draft.subject!, details, topic: draft.topic, orderNumber: draft.orderNumber, impact: draft.impact })
        .catch(() => ({ ok: false as const, error: "ticket" as const }));
      if (!r.ok) {
        say(errorText(r.error));
        if (r.error === "order") { setStep("order"); say(orderRequired.includes(draft.topic!) ? t("askOrder") : t("askOrderOptional")); focus(); }
        return;
      }
      setStage("done");
      say({ text: t("sent", { number: r.ticketNumber }), href: r.href, linkLabel: t("openTicket") });
      router.refresh(); // "My tickets" below
    });
  }

  /** Visitors: the website does not work → a "Technical issue" ticket (the only one they can send). */
  function startReport() {
    setMsgs((m) => [...m, { role: "user", text: t("visitorReport") }]);
    setHint(null);
    setStage("report");
    say(t("visitorReportIntro"));
  }
  function sendReport() {
    if (pending) return;
    start(async () => {
      const page = typeof window !== "undefined" ? window.location.pathname : "";
      const r = await visitorTechnicalTicket({ ...report, page }).catch(() => ({ ok: false as const, error: "ticket" as const }));
      if (!r.ok) { setHint(t(`visitorReportError_${r.error}`)); return; }
      setHint(null);
      setReport({ name: "", contact: "", details: "" });
      setStage("done");
      say(t("visitorReportSent", { number: r.ticketNumber }));
    });
  }

  function restart() {
    setMsgs([]); setStage("chat"); setStep("topic"); setDraft({}); setConversationId(null); setAsked(0); setText(""); setHint(null); setVisitorCtx({});
    focus();
  }

  // What the text box does now.
  const typing = stage === "chat" || stage === "followup" || stage === "noanswer" || (stage === "ticket" && (step === "order" || step === "title" || step === "details"));
  function submit() {
    if (!text.trim() || pending) return;
    if (stage !== "ticket") return ask(text);
    if (step === "order") return giveOrder(text);
    if (step === "title") return giveTitle(text);
    if (step === "details") return giveDetails(text);
  }

  const chip = "rounded-full border bg-background px-3.5 py-1.5 text-left text-sm font-medium shadow-xs transition-colors hover:border-primary hover:bg-primary/5 hover:text-primary disabled:opacity-50";
  const primaryChip = "rounded-full bg-primary px-3.5 py-1.5 text-sm font-semibold text-primary-foreground shadow-sm transition-opacity hover:opacity-90 disabled:opacity-50";
  const openChat = () => { setOpen(true); focus(); };

  if (!open && floating) return (
    <button type="button" onClick={openChat} aria-expanded={false}
      className="fiki-bounce group fixed right-4 bottom-4 z-40 inline-flex items-center gap-2.5 rounded-full bg-primary py-2 pr-5 pl-2 text-sm font-semibold text-primary-foreground shadow-xl ring-1 ring-black/5 transition-shadow hover:shadow-2xl sm:right-6 sm:bottom-6"
      data-testid="support-chat-open" data-floating="true">
      <Avatar avatar={avatar} online className="size-9 bg-primary-foreground/15 text-lg" ring="ring-primary" />
      {t("askButton", { name })}
    </button>
  );
  if (!open) return (
    <section aria-label={name} className="flex flex-wrap items-center gap-3 rounded-2xl border bg-card p-4 shadow-sm" data-testid="support-chat-closed">
      <Avatar avatar={avatar} online className="size-12 bg-primary/10 text-2xl" ring="ring-card" />
      <div className="min-w-0 flex-1">
        <p className="font-semibold">{name}</p>
        <p className="text-xs text-muted-foreground">{t("role")} · <span className="text-emerald-600 dark:text-emerald-400">{t("online")}</span></p>
      </div>
      <button type="button" onClick={openChat} className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground shadow-sm hover:opacity-90 sm:w-auto"
        data-testid="support-chat-open" aria-expanded={false}>
        <Sparkles className="size-4" aria-hidden /> {t("askButton", { name })}
      </button>
    </section>
  );

  // Fiki could not help: the plain form becomes available too.
  const formOpen = Boolean(form) && (stage === "noanswer" || stage === "ticket");
  // Before the first question: the welcome screen with the common questions.
  const welcome = msgs.length === 0 && stage === "chat" && !pending;
  return (
    <>
    <section aria-label={name} className={cn("flex flex-col overflow-hidden rounded-2xl border bg-card shadow-sm",
      floating ? "fixed inset-x-2 bottom-2 z-50 h-[min(38rem,85dvh)] shadow-2xl sm:inset-x-auto sm:right-6 sm:bottom-6 sm:w-[26rem]" : "h-[min(38rem,80dvh)]")} data-testid="support-chat" data-stage={stage} data-step={stage === "ticket" ? step : undefined}>
      <header className="relative flex items-center gap-3 bg-gradient-to-br from-primary to-primary/85 px-4 py-3 text-primary-foreground">
        <Avatar avatar={avatar} online className="size-10 bg-primary-foreground/15 text-xl" ring="ring-primary" />
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold leading-tight">{name}</p>
          <p className="flex items-center gap-1.5 text-xs text-primary-foreground/80" data-testid="support-chat-status">
            {pending ? <><Search className="size-3 animate-pulse" aria-hidden /> {t(research?.open ? "researchOpen" : "researchSearch")}</> : <>{t("role")} · {t("online")}</>}
          </p>
        </div>
        {msgs.length > 0 && (
          <button type="button" onClick={restart} className="rounded-full p-2 transition-colors hover:bg-primary-foreground/15" aria-label={t("newChat")} title={t("newChat")} data-testid="support-chat-restart"><RotateCcw className="size-4" /></button>
        )}
        <button type="button" onClick={() => setOpen(false)} className="rounded-full p-2 transition-colors hover:bg-primary-foreground/15" aria-label={t("closeChat")} title={t("closeChat")} data-testid="support-chat-close"><X className="size-4" /></button>
      </header>

      <div ref={listRef} className="relative flex-1 space-y-4 overflow-y-auto bg-muted/30 p-4 text-sm" aria-live="polite" data-testid="support-chat-messages">
        {welcome && (
          <div className="flex flex-col items-center pt-2 pb-1 text-center" data-testid="support-chat-welcome">
            <Avatar avatar={avatar} online className="size-16 bg-primary/10 text-3xl shadow-sm" ring="ring-card" />
            <p className="mt-3 text-base font-semibold">{name}</p>
            <p className="text-xs text-muted-foreground">{t("role")}</p>
          </div>
        )}
        <Bubble avatar={avatar}><p>{t(visitor ? "visitorGreeting" : "greeting", { name })}</p></Bubble>
        {welcome && suggestions.length > 0 && (
          <div className="space-y-2" data-testid="support-chat-common">
            <p className="px-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">{t("commonQuestions")}</p>
            <ul className="overflow-hidden rounded-xl border bg-card shadow-xs">
              {suggestions.slice(0, 8).map((q) => (
                <li key={q} className="border-b last:border-b-0">
                  <button type="button" onClick={() => ask(q)} className="group flex w-full items-center gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-primary/5" data-testid="support-chat-suggestion">
                    <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary"><BookOpen className="size-3.5" aria-hidden /></span>
                    <span className="min-w-0 flex-1 font-medium">{q}</span>
                    <ChevronRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {welcome && (
          <a href={kbHome} target="_blank" rel="noopener" className="flex items-center justify-center gap-1.5 text-xs font-medium text-primary hover:underline" data-testid="support-chat-browse">
            {t("browseHelp")} <ArrowUpRight className="size-3.5" aria-hidden />
          </a>
        )}
        {msgs.map((m, i) => {
          if (m.role === "user") return <div key={i} className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-md bg-primary px-3.5 py-2 whitespace-pre-line text-primary-foreground shadow-sm" data-testid="support-chat-user">{m.text}</div>;
          if (m.role === "say") return (
            <Bubble key={i} avatar={avatar} testid="support-chat-say">
              <p className="whitespace-pre-line">{m.text}</p>
              {m.href && <Link href={m.href} className="mt-1 inline-block font-medium text-primary underline" data-testid="support-chat-ticket-link">{m.linkLabel}</Link>}
            </Bubble>
          );
          const r = m.reply;
          return (
            <Bubble key={i} avatar={avatar} testid="support-chat-bot" outcome={r.outcome}>
              {/* No answer: only the related articles here; Fiki's own "not found" line follows. */}
              {r.outcome !== "no_answer" && <p className="whitespace-pre-line">{r.text.split("\n")[0]}</p>}
              {r.answer && (
                <div className="mt-2.5 overflow-hidden rounded-xl border bg-background" data-testid="support-chat-answer">
                  <div className="flex items-center gap-2 border-b bg-primary/5 px-3 py-2">
                    <span className="grid size-6 shrink-0 place-items-center rounded-md bg-primary/10 text-primary"><FileText className="size-3.5" aria-hidden /></span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[10px] font-semibold tracking-wide text-muted-foreground uppercase">{t("source")}</p>
                      <a target="_blank" rel="noopener" href={m.hrefs[r.answer.articleId] ?? kbHome} className="line-clamp-2 text-sm font-semibold text-primary hover:underline">{r.answer.title}</a>
                    </div>
                  </div>
                  <div className="px-3 py-2.5">
                    {r.answer.heading && <p className="font-semibold">{r.answer.heading}</p>}
                    <p className="mt-1 leading-relaxed whitespace-pre-line text-foreground/90">{r.answer.excerpt}</p>
                    <a target="_blank" rel="noopener" href={m.hrefs[r.answer.articleId] ?? kbHome} className="mt-2.5 inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline">{t("readMore")} <ExternalLink className="size-3" aria-hidden /></a>
                  </div>
                </div>
              )}
              {r.options && r.options.length > 0 && (
                <div className="mt-2.5 flex flex-col gap-1.5">
                  {r.options.map((o) => (
                    <button key={o.articleId} type="button" onClick={() => ask("", o)} disabled={pending || i !== lastBotIndex(msgs)}
                      className="flex items-center gap-2 rounded-xl border bg-background px-3 py-2 text-left font-medium transition-colors hover:border-primary hover:text-primary disabled:opacity-60" data-testid="support-chat-option">
                      <FileText className="size-3.5 shrink-0 text-muted-foreground" aria-hidden /><span className="min-w-0 flex-1">{o.title}</span><ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                    </button>
                  ))}
                </div>
              )}
              {r.related && r.related.length > 0 && (
                <div className="mt-2.5">
                  <p className="text-[10px] font-semibold tracking-wide text-muted-foreground uppercase">{t("related")}</p>
                  <ul className="mt-1.5 flex flex-wrap gap-1.5">{r.related.map((o) => (
                    <li key={o.articleId}><a target="_blank" rel="noopener" href={m.hrefs[o.articleId] ?? kbHome}
                      className="inline-flex items-center gap-1 rounded-full border bg-background px-2.5 py-1 text-xs font-medium text-primary transition-colors hover:border-primary">{o.title} <ArrowUpRight className="size-3" aria-hidden /></a></li>
                  ))}</ul>
                </div>
              )}
              {m.found && (
                <p className="mt-2 flex items-center gap-1 text-[11px] text-muted-foreground" data-testid="support-chat-found">
                  <ShieldCheck className="size-3" aria-hidden /> {t("researched", { articles: m.found.articles, seconds: m.found.seconds })}
                </p>
              )}
            </Bubble>
          );
        })}
        {pending && (research
          ? <ResearchCard avatar={avatar} research={research} t={t} />
          : <Bubble avatar={avatar}><TypingDots label={t("thinking", { name })} /></Bubble>)}
        {stage === "report" && (
          <form className="ml-10 space-y-2 rounded-lg border bg-background p-3" data-testid="visitor-report-form" onSubmit={(e) => { e.preventDefault(); sendReport(); }}>
            <label className="block text-xs text-muted-foreground">{t("visitorReportName")}
              <input value={report.name} onChange={(e) => setReport((r) => ({ ...r, name: e.target.value }))} maxLength={80} required autoComplete="name"
                className="mt-1 w-full rounded-md border bg-background px-2 py-1.5 text-sm text-foreground" data-testid="visitor-report-name" /></label>
            <label className="block text-xs text-muted-foreground">{t("visitorReportContact")}
              <input value={report.contact} onChange={(e) => setReport((r) => ({ ...r, contact: e.target.value }))} maxLength={254} required autoComplete="email"
                className="mt-1 w-full rounded-md border bg-background px-2 py-1.5 text-sm text-foreground" data-testid="visitor-report-contact" /></label>
            <label className="block text-xs text-muted-foreground">{t("visitorReportDetails")}
              <textarea value={report.details} onChange={(e) => setReport((r) => ({ ...r, details: e.target.value }))} maxLength={3000} required rows={3}
                className="mt-1 w-full resize-none rounded-md border bg-background px-2 py-1.5 text-sm text-foreground" data-testid="visitor-report-details" /></label>
            {hint && <p className="text-xs text-destructive" role="alert" data-testid="visitor-report-error">{hint}</p>}
            <div className="flex flex-wrap gap-2">
              <button type="submit" className={primaryChip} disabled={pending} data-testid="visitor-report-send">{t("visitorReportSend")}</button>
              <button type="button" className={chip} onClick={() => { setHint(null); setStage("noanswer"); }} data-testid="visitor-report-cancel">{t("visitorReportCancel")}</button>
            </div>
          </form>
        )}

        {stage === "ticket" && step === "confirm" && (
          <dl className="ml-10 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-lg border bg-background p-3" data-testid="support-chat-summary">
            <dt className="text-muted-foreground">{t("fTopic")}</dt><dd>{draft.topic ? topicLabel(draft.topic) : t("none")}</dd>
            <dt className="text-muted-foreground">{t("fOrder")}</dt><dd>{draft.orderNumber ?? t("none")}</dd>
            <dt className="text-muted-foreground">{t("fTitle")}</dt><dd className="break-words">{draft.subject}</dd>
            <dt className="text-muted-foreground">{t("fImpact")}</dt><dd>{draft.impact ? impactLabel(draft.impact) : t("none")}</dd>
            <dt className="text-muted-foreground">{t("fDetails")}</dt><dd className="break-words whitespace-pre-line">{draft.details}</dd>
          </dl>
        )}
      </div>

      {/* Answers to press (what Fiki is waiting for). */}
      {!pending && (
        <div className="flex flex-wrap gap-2 border-t bg-card px-3 py-2.5 empty:hidden" data-testid="support-chat-choices">
          {stage === "followup" && (<>
            <button type="button" className={chip} onClick={more} data-testid="chat-yes">{t("yesMore")}</button>
            <button type="button" className={chip} onClick={() => { setMsgs((m) => [...m, { role: "user", text: t("noThanks") }]); close(); }} data-testid="chat-no">{t("noThanks")}</button>
            <button type="button" className={chip} onClick={notHelped} data-testid="chat-not-helped">{t("didntHelp")}</button>
          </>)}
          {stage === "noanswer" && !visitor && (<>
            <button type="button" className={primaryChip} onClick={() => startTicket(t("startTicket"))} data-testid="chat-ticket">{t("createTicket")}</button>
            <button type="button" className={chip} onClick={more} data-testid="chat-yes">{t("askOther")}</button>
          </>)}
          {stage === "noanswer" && visitor && (<>
            <Link href={visitor.signInHref} className={primaryChip} data-testid="chat-visitor-signin">{t("visitorSignIn")}</Link>
            <Link href={visitor.contactHref} className={chip} data-testid="chat-visitor-contact">{t("visitorContact")}</Link>
            <button type="button" className={chip} onClick={startReport} data-testid="chat-visitor-report">{t("visitorReport")}</button>
            {asked < MAX_QUESTIONS && <button type="button" className={chip} onClick={more} data-testid="chat-yes">{t("askOther")}</button>}
          </>)}
          {stage === "ticket" && step === "topic" && topics.map((k) => (
            <button key={k.key} type="button" className={chip} onClick={() => pickTopic(k.key)} data-testid={`chat-topic-${k.key}`}>{k.label}</button>
          ))}
          {stage === "ticket" && step === "order" && (<>
            {orders.slice(0, 5).map((o) => <button key={o} type="button" className={chip} onClick={() => giveOrder(o)} data-testid="chat-order">{o}</button>)}
            {draft.topic && orderOptional.includes(draft.topic) && <button type="button" className={chip} onClick={() => giveOrder(null)} data-testid="chat-skip">{t("skip")}</button>}
          </>)}
          {stage === "ticket" && step === "title" && firstQuestion().trim().length >= 3 && (
            <button type="button" className={chip} onClick={() => giveTitle(firstQuestion())} data-testid="chat-use-title">{t("useThis", { text: firstQuestion().slice(0, 60) })}</button>
          )}
          {stage === "ticket" && step === "impact" && impacts.map((k) => (
            <button key={k.key} type="button" className={chip} onClick={() => pickImpact(k.key)} data-testid={`chat-impact-${k.key}`}>{k.label}</button>
          ))}
          {stage === "ticket" && step === "confirm" && (<>
            <button type="button" className={primaryChip} onClick={sendTicket} data-testid="chat-send-ticket">{t("sendTicket")}</button>
            <button type="button" className={chip} onClick={() => startTicket(t("startTicket"))} data-testid="chat-start-over">{t("startOver")}</button>
          </>)}
          {(stage === "closed" || stage === "done") && (
            <button type="button" className={chip} onClick={restart} data-testid="chat-new">{t("newChat")}</button>
          )}
        </div>
      )}

      {typing && (
        <form className="border-t bg-card p-3" onSubmit={(e) => { e.preventDefault(); submit(); }}>
          {hint && <p className="px-1 pb-1 text-xs text-destructive" role="alert" data-testid="support-chat-hint">{hint}</p>}
          <div className="flex items-end gap-2">
            <textarea ref={inputRef} value={text} onChange={(e) => { setText(e.target.value); setHint(null); }} rows={stage === "ticket" && step === "details" ? 3 : 1}
              maxLength={stage === "ticket" && step === "details" ? 2000 : stage === "ticket" ? 120 : 500}
              placeholder={stage === "ticket" ? t("answerPlaceholder") : t("placeholder")} aria-label={stage === "ticket" ? t("answerPlaceholder") : t("placeholder")} data-testid="support-chat-input"
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !(stage === "ticket" && step === "details")) { e.preventDefault(); submit(); } }}
              className={cn("max-h-32 min-h-11 flex-1 resize-none rounded-2xl border bg-background px-4 py-2.5 text-sm shadow-xs outline-none transition-shadow focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/20")} />
            <button type="submit" disabled={pending || !text.trim()} className="grid size-11 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground shadow-sm transition-opacity hover:opacity-90 disabled:opacity-40" aria-label={t("send")} data-testid="support-chat-send">
              {pending ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
            </button>
          </div>
          <p className="mt-2 flex items-center justify-center gap-1 text-[11px] text-muted-foreground" data-testid="support-chat-disclaimer"><ShieldCheck className="size-3" aria-hidden /> {t("disclaimer")}</p>
        </form>
      )}
    </section>
      {formOpen && (
        <details className="mt-4 rounded-xl border bg-card" data-testid="support-form-toggle">
          <summary className="cursor-pointer px-4 py-3 text-sm font-medium text-primary">{t("formInstead")}</summary>
          <div className="border-t p-3">{form}</div>
        </details>
      )}
    </>
  );
}

const lastBotIndex = (msgs: Msg[]) => msgs.map((m) => m.role).lastIndexOf("bot");

function Avatar({ avatar, online, className, ring }: { avatar: string; online?: boolean; className?: string; ring?: string }) {
  return (
    <span className={cn("relative grid shrink-0 place-items-center rounded-full", className)} aria-hidden>
      {avatar}
      {online && <span className={cn("absolute right-0 bottom-0 size-2.5 rounded-full bg-emerald-500 ring-2", ring ?? "ring-card")} />}
    </span>
  );
}

function TypingDots({ label }: { label: string }) {
  return (
    <span className="flex items-center gap-1 py-1" role="status" aria-label={label}>
      {[0, 150, 300].map((d) => <span key={d} className="size-1.5 animate-bounce rounded-full bg-muted-foreground/60" style={{ animationDelay: `${d}ms` }} />)}
    </span>
  );
}

/**
 * While Fiki looks for the answer: the steps of the search (understand → search the help center → read the best
 * matches → prepare the answer) with a progress bar, timed over the search time (5–10 s).
 */
function ResearchCard({ avatar, research, t }: { avatar: string; research: Research; t: (key: string, vars?: Record<string, string | number>) => string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 150); return () => clearInterval(id); }, []);
  const total = Math.max(research.ms, 1);
  const done = Math.min(1, (now - research.started) / total);
  const s = research.searched;
  const steps = research.open
    ? [{ at: 0, label: t("researchOpen") }, { at: 0.6, label: t("researchWrite") }]
    : [
      { at: 0, label: t("researchUnderstand") },
      { at: 0.18, label: s ? t("researchSearchCount", { articles: s.articles, sections: s.sections }) : t("researchSearch") },
      { at: 0.5, label: t("researchRead") },
      { at: 0.82, label: t("researchWrite") },
    ];
  const current = steps.reduce((k, st, i) => (done >= st.at ? i : k), 0);
  // The articles being read appear one by one during the "reading" step.
  const readFrom = research.open ? 0 : 0.5;
  const shown = done < readFrom ? 0 : Math.min(research.titles.length, 1 + Math.floor(((done - readFrom) / 0.32) * research.titles.length));
  return (
    <div className="flex items-start gap-2" data-testid="support-chat-research" role="status">
      <Avatar avatar={avatar} className="size-8 bg-card text-base shadow-xs" />
      <div className="w-full max-w-[85%] overflow-hidden rounded-2xl rounded-tl-md border bg-card shadow-xs">
        <div className="h-1 bg-muted"><div className="h-full bg-primary transition-[width] duration-150 ease-linear" style={{ width: `${Math.round(done * 100)}%` }} /></div>
        <ol className="space-y-2 p-3">
          {steps.map((st, i) => {
            const state = i < current ? "done" : i === current ? "now" : "next";
            return (
              <li key={i} className={cn("flex items-start gap-2", state === "next" && "opacity-40")} data-testid="support-chat-research-step" data-state={state}>
                <span className={cn("mt-0.5 grid size-4 shrink-0 place-items-center rounded-full", state === "done" ? "bg-primary text-primary-foreground" : "border border-primary/40")}>
                  {state === "done" ? <Check className="size-3" aria-hidden /> : state === "now" ? <Loader2 className="size-3 animate-spin text-primary" aria-hidden /> : null}
                </span>
                <div className="min-w-0 flex-1">
                  <p className={cn("text-sm", state === "now" && "font-medium")}>{st.label}</p>
                  {st.at === readFrom && i <= current && shown > 0 && (
                    <ul className="mt-1.5 space-y-1">
                      {research.titles.slice(0, shown).map((x) => (
                        <li key={x} className="animate-in fade-in slide-in-from-left-1 flex items-center gap-1.5 text-xs text-muted-foreground" data-testid="support-chat-research-doc">
                          <FileText className="size-3 shrink-0 text-primary" aria-hidden /><span className="truncate">{x}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}

function Bubble({ avatar, children, testid, outcome }: { avatar: string; children: React.ReactNode; testid?: string; outcome?: string }) {
  return (
    <div className="animate-in fade-in slide-in-from-bottom-1 flex items-start gap-2" data-testid={testid} data-outcome={outcome}>
      <Avatar avatar={avatar} className="size-8 bg-card text-base shadow-xs" />
      <div className="min-w-0 max-w-[85%] rounded-2xl rounded-tl-md border bg-card px-3.5 py-2.5 leading-relaxed shadow-xs">{children}</div>
    </div>
  );
}
