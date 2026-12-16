"use client";
import { ExternalLink, Minus, RotateCcw, Send, ThumbsDown, ThumbsUp } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { fikirFeedback, fikirSend, fikirTicket, type FikirError } from "@/lib/fikir/actions";
import type { ArticleRef, FikirReply } from "@/lib/fikir/engine";
import { cn } from "@/lib/utils";
import { FIKIR_LABELS } from "./fikir-labels";

type BotMsg = { role: "bot"; reply: FikirReply & { messageId: number }; hrefs: Record<string, string>; feedback?: 1 | -1 };
type Msg = { role: "user"; text: string } | BotMsg | { role: "note"; text: string; href?: string; linkLabel?: string };
interface Saved { conversationId: string | null; messages: Msg[]; open: boolean; ticketDone?: boolean }

export interface FikirChatProps {
  app: "customer" | "courier" | "shop";
  lang: "en" | "am";
  name: string;
  avatar: string;
  welcome: string;
  suggestions: string[];
  kbHref: string;
  /** Lift the button above a bottom navigation bar. */
  aboveNav?: boolean;
}

const KEY = (app: string) => `fikir:${app}`;
function load(app: string): Saved | null {
  try { const v = sessionStorage.getItem(KEY(app)); return v ? (JSON.parse(v) as Saved) : null; } catch { return null; }
}
function save(app: string, s: Saved) {
  try { sessionStorage.setItem(KEY(app), JSON.stringify({ ...s, messages: s.messages.slice(-40) })); } catch { /* private mode: chat still works */ }
}

/** Fikir — the floating knowledge base assistant (answers only from published articles of this app). */
export function FikirChat({ app, lang, name, avatar, welcome, suggestions, kbHref, aboveNav }: FikirChatProps) {
  const L = FIKIR_LABELS[lang];
  const f = (s: string, vars: Record<string, string> = {}) => s.replace(/\{(\w+)\}/g, (m, k: string) => ({ name, ...vars })[k] ?? m);
  const [state, setState] = useState<Saved>({ conversationId: null, messages: [], open: false });
  const [ready, setReady] = useState(false);
  const [text, setText] = useState("");
  const [pending, start] = useTransition();
  const [ticket, setTicket] = useState<{ subject: string; details: string } | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const s = load(app);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads this tab's saved chat after hydration
    if (s) setState(s);
    setReady(true);
  }, [app]);
  useEffect(() => { if (ready) save(app, state); }, [app, state, ready]);
  useEffect(() => { listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" }); }, [state.messages.length, pending, ticket]);
  useEffect(() => { if (state.open) inputRef.current?.focus(); }, [state.open]);

  const note = (t: string, href?: string, linkLabel?: string) => setState((s) => ({ ...s, messages: [...s.messages, { role: "note", text: t, href, linkLabel }] }));
  const errorText = (e: FikirError | "ticket" | "order") => f(L.error[e]);

  function ask(message: string, choose?: ArticleRef) {
    const q = message.trim();
    if ((!q && !choose) || pending) return;
    setText("");
    setState((s) => ({ ...s, messages: [...s.messages, { role: "user", text: choose ? choose.title : q }] }));
    start(async () => {
      const r = await fikirSend({ app, conversationId: state.conversationId, message: choose ? "" : q, choose: choose?.articleId }).catch(() => ({ ok: false as const, error: "invalid" as const }));
      if (!r.ok) return note(errorText(r.error));
      setState((s) => ({ ...s, conversationId: r.conversationId, messages: [...s.messages, { role: "bot", reply: r.reply, hrefs: r.hrefs }] }));
    });
  }

  function feedback(i: number, value: 1 | -1) {
    const m = state.messages[i];
    if (m?.role !== "bot" || m.feedback) return;
    setState((s) => ({ ...s, messages: s.messages.map((x, j) => (j === i && x.role === "bot" ? { ...x, feedback: value } : x)) }));
    void fikirFeedback({ app, messageId: m.reply.messageId, value });
  }

  function openTicket() {
    const firstQ = state.messages.find((m) => m.role === "user") as { text: string } | undefined;
    const lines = state.messages.map((m) => (m.role === "user" ? `${L.you}: ${m.text}` : m.role === "bot" ? `${name}: ${m.reply.text}${m.reply.answer ? ` [${m.reply.answer.title}]` : ""}` : "")).filter(Boolean);
    let details = `${f(L.transcript)}\n${lines.join("\n")}`;
    if (details.length > 2900) details = `${details.slice(0, 2899)}…`;
    setTicket({ subject: (firstQ?.text ?? name).slice(0, 120).padEnd(3, "."), details });
  }

  function sendTicket() {
    if (!ticket || !state.conversationId || pending) return;
    start(async () => {
      const r = await fikirTicket({ app, conversationId: state.conversationId!, subject: ticket.subject, details: ticket.details }).catch(() => ({ ok: false as const, error: "ticket" as const }));
      if (!r.ok) return note(errorText(r.error));
      setTicket(null);
      setState((s) => ({ ...s, ticketDone: true }));
      note(f(L.ticketSent, { number: r.ticketNumber }), r.href, L.openTicket);
    });
  }

  function restart() {
    if (state.messages.length && !window.confirm(L.restartConfirm)) return;
    setTicket(null);
    setState({ conversationId: null, messages: [], open: true });
  }

  const offset = aboveNav ? "bottom-[calc(4.5rem+env(safe-area-inset-bottom))]" : "bottom-[calc(1rem+env(safe-area-inset-bottom))]";
  if (!state.open) {
    return (
      <button type="button" onClick={() => setState((s) => ({ ...s, open: true }))} data-testid="fikir-open" aria-label={f(L.open)}
        className={cn("fixed right-4 z-40 flex items-center gap-2 rounded-full bg-primary py-2 pr-4 pl-2 text-sm font-medium text-primary-foreground shadow-lg transition hover:opacity-90 print:hidden", offset)}>
        <span className="grid size-8 place-items-center rounded-full bg-primary-foreground/15 text-lg" aria-hidden>{avatar}</span>
        {f(L.open)}
      </button>
    );
  }

  return (
    <section role="dialog" aria-label={name} data-testid="fikir-panel"
      className={cn("fixed z-50 flex flex-col overflow-hidden rounded-2xl border bg-card text-card-foreground shadow-2xl print:hidden",
        "inset-x-2 top-16 sm:inset-x-auto sm:top-auto sm:right-4 sm:h-[min(36rem,calc(100dvh-7rem))] sm:w-[24rem]", aboveNav ? "bottom-[calc(4.5rem+env(safe-area-inset-bottom))]" : "bottom-2 sm:bottom-4")}>
      <header className="flex items-center gap-2 border-b bg-primary px-3 py-2 text-primary-foreground">
        <span className="grid size-8 place-items-center rounded-full bg-primary-foreground/15 text-lg" aria-hidden>{avatar}</span>
        <p className="min-w-0 flex-1 truncate font-semibold">{name}</p>
        <button type="button" onClick={restart} className="rounded-md p-1.5 hover:bg-primary-foreground/15" aria-label={L.restart} title={L.restart} data-testid="fikir-restart"><RotateCcw className="size-4" /></button>
        <button type="button" onClick={() => setState((s) => ({ ...s, open: false }))} className="rounded-md p-1.5 hover:bg-primary-foreground/15" aria-label={L.minimize} title={L.minimize} data-testid="fikir-minimize"><Minus className="size-4" /></button>
      </header>

      <div ref={listRef} className="flex-1 space-y-3 overflow-y-auto p-3 text-sm" aria-live="polite" data-testid="fikir-messages">
        <Bubble bot avatar={avatar}><p className="whitespace-pre-line">{welcome}</p></Bubble>
        {state.messages.length === 0 && suggestions.length > 0 && (
          <div className="space-y-2 pl-9">
            <p className="text-xs text-muted-foreground">{L.suggested}</p>
            <div className="flex flex-wrap gap-2">
              {suggestions.map((s) => (
                <button key={s} type="button" onClick={() => ask(s)} className="rounded-full border bg-background px-3 py-1 text-left text-xs hover:border-primary hover:text-primary" data-testid="fikir-suggestion">{s}</button>
              ))}
            </div>
            <Link href={kbHref} className="inline-flex items-center gap-1 text-xs text-primary underline">{L.browse}</Link>
          </div>
        )}
        {state.messages.map((m, i) => {
          if (m.role === "user") return <div key={i} className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-sm bg-primary px-3 py-2 whitespace-pre-line text-primary-foreground" data-testid="fikir-user-msg">{m.text}</div>;
          if (m.role === "note") return (
            <p key={i} className="rounded-lg bg-muted px-3 py-2 text-xs" data-testid="fikir-note">
              {m.text}{m.href && <> <Link href={m.href} className="font-medium text-primary underline">{m.linkLabel}</Link></>}
            </p>
          );
          const r = m.reply;
          return (
            <Bubble key={i} bot avatar={avatar} testid="fikir-bot-msg" outcome={r.outcome}>
              <p className="whitespace-pre-line">{r.text.split("\n")[0]}</p>
              {r.answer && (
                <div className="mt-2 rounded-lg border bg-background p-3" data-testid="fikir-answer">
                  <p className="text-[11px] tracking-wide text-muted-foreground uppercase">{L.source}</p>
                  <Link href={m.hrefs[r.answer.articleId] ?? kbHref} className="font-medium text-primary hover:underline">{r.answer.title}</Link>
                  {r.answer.heading && <p className="mt-1 font-medium">{r.answer.heading}</p>}
                  <p className="mt-1 whitespace-pre-line">{r.answer.excerpt}</p>
                  <Link href={m.hrefs[r.answer.articleId] ?? kbHref} className="mt-2 inline-flex items-center gap-1 text-xs text-primary underline">{L.readMore} <ExternalLink className="size-3" aria-hidden /></Link>
                </div>
              )}
              {r.options && r.options.length > 0 && (
                <div className="mt-2 flex flex-col gap-1.5">
                  {r.options.map((o) => (
                    <button key={o.articleId} type="button" onClick={() => ask("", o)} disabled={pending} className="rounded-lg border bg-background px-3 py-1.5 text-left hover:border-primary hover:text-primary" data-testid="fikir-option">{o.title}</button>
                  ))}
                </div>
              )}
              {r.outcome === "no_answer" && r.text.split("\n").slice(1).map((line, k) => <p key={k} className="mt-1 whitespace-pre-line">{line}</p>)}
              {r.related && r.related.length > 0 && (
                <div className="mt-2">
                  {r.outcome !== "no_answer" && <p className="text-xs text-muted-foreground">{L.related}</p>}
                  <ul className="mt-1 space-y-1">
                    {r.related.map((o) => <li key={o.articleId}><Link href={m.hrefs[o.articleId] ?? kbHref} className="text-primary underline" data-testid="fikir-related">{o.title}</Link></li>)}
                  </ul>
                </div>
              )}
              {r.offerTicket && !state.ticketDone && !ticket && state.conversationId && (
                <button type="button" onClick={openTicket} className="mt-2 rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:opacity-90" data-testid="fikir-ticket">{L.sendTicket}</button>
              )}
              {["answer", "intent", "no_answer"].includes(r.outcome) && (
                <div className="mt-2 flex items-center gap-1 text-muted-foreground">
                  {m.feedback ? <span className="text-xs" data-testid="fikir-feedback-done">{L.thanksFeedback}</span> : (<>
                    <button type="button" onClick={() => feedback(i, 1)} className="rounded p-1 hover:bg-muted hover:text-foreground" aria-label={L.helpful} title={L.helpful} data-testid="fikir-helpful"><ThumbsUp className="size-3.5" /></button>
                    <button type="button" onClick={() => feedback(i, -1)} className="rounded p-1 hover:bg-muted hover:text-foreground" aria-label={L.notHelpful} title={L.notHelpful} data-testid="fikir-unhelpful"><ThumbsDown className="size-3.5" /></button>
                  </>)}
                </div>
              )}
            </Bubble>
          );
        })}
        {pending && <Bubble bot avatar={avatar}><span className="animate-pulse text-muted-foreground">{f(L.thinking)}</span></Bubble>}
        {ticket && (
          <form className="space-y-2 rounded-lg border bg-background p-3" data-testid="fikir-ticket-form" onSubmit={(e) => { e.preventDefault(); sendTicket(); }}>
            <p className="text-xs text-muted-foreground">{L.ticketReview}</p>
            <label className="block text-xs font-medium">{L.ticketTitle}
              <input value={ticket.subject} onChange={(e) => setTicket({ ...ticket, subject: e.target.value })} maxLength={120} minLength={3} required name="subject"
                className="mt-1 w-full rounded-md border bg-background px-2 py-1.5 text-sm" />
            </label>
            <label className="block text-xs font-medium">{L.ticketDetails}
              <textarea value={ticket.details} onChange={(e) => setTicket({ ...ticket, details: e.target.value })} maxLength={3000} minLength={10} required rows={6} name="details"
                className="mt-1 w-full rounded-md border bg-background px-2 py-1.5 text-sm" />
            </label>
            <div className="flex gap-2">
              <button type="submit" disabled={pending} className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground disabled:opacity-60" data-testid="fikir-ticket-submit">{L.ticketSubmit}</button>
              <button type="button" onClick={() => setTicket(null)} className="rounded-md border px-3 py-1.5 text-xs">{L.cancel}</button>
            </div>
          </form>
        )}
      </div>

      <form className="flex items-end gap-2 border-t p-2" onSubmit={(e) => { e.preventDefault(); ask(text); }}>
        <textarea ref={inputRef} value={text} onChange={(e) => setText(e.target.value)} rows={1} maxLength={500} placeholder={L.placeholder} aria-label={L.placeholder} data-testid="fikir-input"
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); ask(text); } }}
          className="max-h-28 min-h-10 flex-1 resize-none rounded-xl border bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" />
        <button type="submit" disabled={pending || !text.trim()} className="grid size-10 place-items-center rounded-xl bg-primary text-primary-foreground disabled:opacity-50" aria-label={L.send} data-testid="fikir-send"><Send className="size-4" /></button>
      </form>
    </section>
  );
}

function Bubble({ bot, avatar, children, testid, outcome }: { bot?: boolean; avatar: string; children: React.ReactNode; testid?: string; outcome?: string }) {
  return (
    <div className={cn("flex items-start gap-2", !bot && "justify-end")} data-testid={testid} data-outcome={outcome}>
      {bot && <span className="grid size-7 shrink-0 place-items-center rounded-full bg-muted text-base" aria-hidden>{avatar}</span>}
      <div className="min-w-0 max-w-[85%] rounded-2xl rounded-tl-sm bg-muted px-3 py-2">{children}</div>
    </div>
  );
}
