"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ExternalLink, Loader2, RotateCcw, Send, MessageCircle, X } from "lucide-react";
import { fikirFeedback, fikirSend, fikirTicket, fikirVisitorSend, visitorTechnicalTicket, type FikirError } from "@/lib/fikir/actions";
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
type Msg =
  | { role: "user"; text: string }
  | { role: "bot"; reply: BotReply; hrefs: Record<string, string> }
  | { role: "say"; text: string; href?: string; linkLabel?: string };
type Stage = "chat" | "followup" | "noanswer" | "ticket" | "report" | "closed" | "done";
type Step = "topic" | "order" | "title" | "impact" | "details" | "confirm";
type Option<K extends string = string> = { key: K; label: string };
interface Draft { topic?: string; orderNumber?: string; subject?: string; impact?: Impact; details?: string }

/**
 * Help & support: Fiki answers from the help articles first. After an answer it asks "anything else?":
 * "No" closes the chat; asking on and on (or no answer found) leads to a ticket, Fiki asking each detail in turn
 * (topic → order when needed → title → how bad → details → check and send). The chat is attached to the ticket.
 */
export function SupportChat({ app, name, avatar, orders = [], labels, topics, impacts, orderRequired = [], orderOptional = [], form, visitor, floating, helpHome }: {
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
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => { listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" }); }, [msgs.length, pending, stage, step]);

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
    start(async () => {
      const failed = { ok: false as const, error: "invalid" as const };
      const r = visitor
        ? await fikirVisitorSend({ message: choose ? "" : q, choose: choose?.articleId, ...visitorCtx }).catch(() => failed)
        : await fikirSend({ app, conversationId, message: choose ? "" : q, choose: choose?.articleId }).catch(() => failed);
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
      if (!(visitor && r.reply.offerTicket && !r.reply.answer)) setMsgs((m) => [...m, { role: "bot", reply: r.reply, hrefs: r.hrefs }]);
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

  const chip = "rounded-full border bg-background px-3 py-1.5 text-left text-sm hover:border-primary hover:text-primary disabled:opacity-50";
  const primaryChip = "rounded-full bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50";

  if (!open && floating) return (
    <button type="button" onClick={() => { setOpen(true); focus(); }} aria-expanded={false}
      className="fiki-bounce fixed right-4 bottom-4 z-40 inline-flex items-center gap-2 rounded-full bg-primary px-4 py-3 text-sm font-semibold text-primary-foreground shadow-lg ring-1 ring-black/5 hover:opacity-90 sm:right-6 sm:bottom-6"
      data-testid="support-chat-open" data-floating="true">
      <MessageCircle className="size-5" aria-hidden /> {t("askButton", { name })}
    </button>
  );
  if (!open) return (
    <section aria-label={name} className="flex flex-wrap items-center gap-3 rounded-xl border bg-card p-4" data-testid="support-chat-closed">
      <span className="grid size-11 shrink-0 place-items-center rounded-full bg-primary/10 text-2xl" aria-hidden>{avatar}</span>
      <p className="min-w-0 flex-1 font-medium">{name}</p>
      <button type="button" onClick={() => { setOpen(true); focus(); }} className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground shadow-sm hover:opacity-90 sm:w-auto"
        data-testid="support-chat-open" aria-expanded={false}>
        <MessageCircle className="size-4" aria-hidden /> {t("askButton", { name })}
      </button>
    </section>
  );

  // Fiki could not help: the plain form becomes available too.
  const formOpen = Boolean(form) && (stage === "noanswer" || stage === "ticket");
  return (
    <>
    <section aria-label={name} className={cn("flex flex-col overflow-hidden rounded-xl border bg-card",
      floating ? "fixed inset-x-2 bottom-2 z-50 h-[min(34rem,80dvh)] shadow-2xl sm:inset-x-auto sm:right-6 sm:bottom-6 sm:w-[24rem]" : "h-[min(34rem,75dvh)]")} data-testid="support-chat" data-stage={stage} data-step={stage === "ticket" ? step : undefined}>
      <header className="flex items-center gap-2 border-b bg-primary px-3 py-2 text-primary-foreground">
        <span className="grid size-8 place-items-center rounded-full bg-primary-foreground/15 text-lg" aria-hidden>{avatar}</span>
        <p className="min-w-0 flex-1 truncate font-semibold">{name}</p>
        {msgs.length > 0 && (
          <button type="button" onClick={restart} className="rounded-md p-1.5 hover:bg-primary-foreground/15" aria-label={t("newChat")} title={t("newChat")} data-testid="support-chat-restart"><RotateCcw className="size-4" /></button>
        )}
        <button type="button" onClick={() => setOpen(false)} className="rounded-md p-1.5 hover:bg-primary-foreground/15" aria-label={t("closeChat")} title={t("closeChat")} data-testid="support-chat-close"><X className="size-4" /></button>
      </header>

      <div ref={listRef} className="flex-1 space-y-3 overflow-y-auto p-3 text-sm" aria-live="polite" data-testid="support-chat-messages">
        <Bubble avatar={avatar}><p>{t(visitor ? "visitorGreeting" : "greeting", { name })}</p></Bubble>
        {msgs.map((m, i) => {
          if (m.role === "user") return <div key={i} className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-sm bg-primary px-3 py-2 whitespace-pre-line text-primary-foreground" data-testid="support-chat-user">{m.text}</div>;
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
                <div className="mt-2 rounded-lg border bg-background p-3" data-testid="support-chat-answer">
                  <p className="text-[11px] tracking-wide text-muted-foreground uppercase">{t("source")}</p>
                  <a target="_blank" rel="noopener" href={m.hrefs[r.answer.articleId] ?? kbHome} className="font-medium text-primary hover:underline">{r.answer.title}</a>
                  {r.answer.heading && <p className="mt-1 font-medium">{r.answer.heading}</p>}
                  <p className="mt-1 whitespace-pre-line">{r.answer.excerpt}</p>
                  <a target="_blank" rel="noopener" href={m.hrefs[r.answer.articleId] ?? kbHome} className="mt-2 inline-flex items-center gap-1 text-xs text-primary underline">{t("readMore")} <ExternalLink className="size-3" aria-hidden /></a>
                </div>
              )}
              {r.options && r.options.length > 0 && (
                <div className="mt-2 flex flex-col gap-1.5">
                  {r.options.map((o) => (
                    <button key={o.articleId} type="button" onClick={() => ask("", o)} disabled={pending || i !== lastBotIndex(msgs)} className="rounded-lg border bg-background px-3 py-1.5 text-left hover:border-primary hover:text-primary disabled:opacity-60" data-testid="support-chat-option">{o.title}</button>
                  ))}
                </div>
              )}
              {r.related && r.related.length > 0 && (
                <div className="mt-2">
                  <p className="text-xs text-muted-foreground">{t("related")}</p>
                  <ul className="mt-1 space-y-1">{r.related.map((o) => <li key={o.articleId}><a target="_blank" rel="noopener" href={m.hrefs[o.articleId] ?? kbHome} className="text-primary underline">{o.title}</a></li>)}</ul>
                </div>
              )}
            </Bubble>
          );
        })}
        {pending && <Bubble avatar={avatar}><span className="animate-pulse text-muted-foreground">{t("thinking", { name })}</span></Bubble>}

        {stage === "report" && (
          <form className="ml-9 space-y-2 rounded-lg border bg-background p-3" data-testid="visitor-report-form" onSubmit={(e) => { e.preventDefault(); sendReport(); }}>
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
          <dl className="ml-9 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-lg border bg-background p-3" data-testid="support-chat-summary">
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
        <div className="flex flex-wrap gap-2 border-t px-3 py-2 empty:hidden" data-testid="support-chat-choices">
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
      {pending && <div className="flex justify-center border-t py-2"><Loader2 className="size-4 animate-spin text-muted-foreground" aria-hidden /></div>}

      {typing && (
        <form className="border-t p-2" onSubmit={(e) => { e.preventDefault(); submit(); }}>
          {hint && <p className="px-1 pb-1 text-xs text-destructive" role="alert" data-testid="support-chat-hint">{hint}</p>}
          <div className="flex items-end gap-2">
            <textarea ref={inputRef} value={text} onChange={(e) => { setText(e.target.value); setHint(null); }} rows={stage === "ticket" && step === "details" ? 3 : 1}
              maxLength={stage === "ticket" && step === "details" ? 2000 : stage === "ticket" ? 120 : 500}
              placeholder={stage === "ticket" ? t("answerPlaceholder") : t("placeholder")} aria-label={stage === "ticket" ? t("answerPlaceholder") : t("placeholder")} data-testid="support-chat-input"
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !(stage === "ticket" && step === "details")) { e.preventDefault(); submit(); } }}
              className={cn("max-h-32 min-h-10 flex-1 resize-none rounded-xl border bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring")} />
            <button type="submit" disabled={pending || !text.trim()} className="grid size-10 place-items-center rounded-xl bg-primary text-primary-foreground disabled:opacity-50" aria-label={t("send")} data-testid="support-chat-send"><Send className="size-4" /></button>
          </div>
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

function Bubble({ avatar, children, testid, outcome }: { avatar: string; children: React.ReactNode; testid?: string; outcome?: string }) {
  return (
    <div className="flex items-start gap-2" data-testid={testid} data-outcome={outcome}>
      <span className="grid size-7 shrink-0 place-items-center rounded-full bg-muted text-base" aria-hidden>{avatar}</span>
      <div className="min-w-0 max-w-[85%] rounded-2xl rounded-tl-sm bg-muted px-3 py-2">{children}</div>
    </div>
  );
}
