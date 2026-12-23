"use client";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { ImagePlus, SendHorizontal, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { formatDateTime } from "@/lib/datetime";
import type { ChatMessage, ChatSendResult, ChatState } from "@/lib/tickets/chat";
import { cn } from "@/lib/utils";
import { useAppLang, useT } from "@/components/app-lang/app-lang";

const POLL_MS = 5_000;

export type ChatLabels = { chatWith: string; waiting: string; you: string; message: string; send: string; hint: string; closed: string; empty: string;
  addImage: string; removeImage: string; imageOnly: string; badImage: string };
const DEFAULT_LABELS: ChatLabels = {
  chatWith: "Chat with {name}", waiting: "Chat with Abiye — someone will answer soon", you: "You", message: "Message", send: "Send",
  hint: "Enter = send · Shift+Enter = new line", closed: "This ticket is closed. Open a new one if you still need help.",
  empty: "No messages yet. Write here if you want to add something — the answer appears here.",
  addImage: "Add a screenshot (JPG or PNG)", removeImage: "Remove the screenshot", imageOnly: "Screenshot", badImage: "Only JPG or PNG screenshots, max 4 MB.",
};
const IMAGE_TYPES = ["image/jpeg", "image/png"];
const IMAGE_MAX = 4 * 1024 * 1024;

/**
 * One chat per ticket between the courier / shop and the staff member handling it. New messages appear within a
 * few seconds on both sides (checks every 5 s while the page is open); no separate notification per message.
 * Staff ("staff" side) also see and can write internal notes — unless `requesterOnly`: then the chat holds only the
 * conversation with the requester and internal notes live in <TicketNotes> (service portal, 0182).
 */
export function TicketChat({
  ticketId, initial, side, opening, poll, send, placeholder, labels, locale: localeProp, requesterOnly = false,
}: {
  /** Staff side: hide internal notes and the "internal" switch (notes are shown separately). */
  requesterOnly?: boolean;
  ticketId: string;
  initial: ChatState;
  side: "partner" | "staff";
  /** The ticket's first text, shown as the first bubble — leave out when the ticket template above shows it. */
  opening?: { body: string; at: string; author: string | null };
  /** Texts for the requester's side (customer site: English / Amharic). */
  labels?: Partial<ChatLabels>;
  locale?: "en" | "am";
  poll: (ticketId: string, after: number) => Promise<ChatState | null>;
  /** `image`: FormData with one "image" file (JPG / PNG screenshot), checked again on the server. */
  send: (ticketId: string, body: string, internal: boolean, image?: FormData) => Promise<ChatSendResult>;
  placeholder: string;
}) {
  // Courier / Business app: the English texts are translated when the app is in Amharic (the customer site passes its own).
  const tr = useT();
  const appLang = useAppLang();
  const locale = localeProp ?? appLang;
  const L = { ...(Object.fromEntries(Object.entries(DEFAULT_LABELS).map(([k, v]) => [k, tr(v)])) as ChatLabels), ...labels };
  const keep = useCallback((m: ChatMessage) => !(requesterOnly && m.internal), [requesterOnly]);
  const [messages, setMessages] = useState<ChatMessage[]>(() => initial.messages.filter(keep));
  const [status, setStatus] = useState(initial.status);
  const [handler, setHandler] = useState(initial.handler ?? null);
  const [text, setText] = useState("");
  const [internal, setInternal] = useState(false);
  const [image, setImageFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const setImage = (f: File | null) => {
    setPreview((old) => { if (old) URL.revokeObjectURL(old); return f ? URL.createObjectURL(f) : null; });
    setImageFile(f);
  };
  const pick = (f: File | null | undefined) => {
    if (!f) return;
    if (!IMAGE_TYPES.includes(f.type) || f.size > IMAGE_MAX) { toast.error(L.badImage); return; }
    setImage(f);
  };
  const [pending, start] = useTransition();
  const box = useRef<HTMLDivElement>(null);
  const lastId = useRef(initial.messages.at(-1)?.id ?? 0);
  const canWrite = status !== "closed" && (side === "partner" || initial.can_write !== false);

  const merge = useCallback((s: ChatState | null) => {
    if (!s) return;
    setStatus(s.status);
    if (s.handler !== undefined) setHandler(s.handler ?? null);
    if (!s.messages.length) return;
    setMessages((cur) => {
      const seen = new Set(cur.map((m) => m.id));
      const next = [...cur, ...s.messages.filter((m) => !seen.has(m.id) && keep(m))];
      lastId.current = Math.max(lastId.current, s.messages.at(-1)?.id ?? 0);
      return next;
    });
  }, [keep]);

  const refresh = useCallback(() => poll(ticketId, lastId.current).then(merge).catch(() => {}), [poll, ticketId, merge]);

  useEffect(() => {
    const t = window.setInterval(() => { if (document.visibilityState === "visible") void refresh(); }, POLL_MS);
    const back = () => { if (document.visibilityState === "visible") void refresh(); };
    document.addEventListener("visibilitychange", back);
    return () => { window.clearInterval(t); document.removeEventListener("visibilitychange", back); };
  }, [refresh]);

  // Keep the newest message in view.
  useEffect(() => { box.current?.scrollTo({ top: box.current.scrollHeight }); }, [messages.length]);

  const submit = () => {
    const body = text.trim();
    if ((!body && !image) || pending) return;
    start(async () => {
      let fd: FormData | undefined;
      if (image) { fd = new FormData(); fd.append("image", image); }
      const r = await send(ticketId, body, side === "staff" && internal, fd);
      if (!r.ok) { toast.error(tr(r.error)); return; }
      setText("");
      setImage(null);
      if (fileInput.current) fileInput.current.value = "";
      setInternal(false);
      await refresh();
    });
  };

  const mineRight = (m: ChatMessage) => (side === "staff" ? m.from_staff : !m.from_staff);
  return (
    <section className="flex flex-col overflow-hidden rounded-xl border bg-card" data-testid="ticket-chat" data-status={status}>
      <header className="flex items-center gap-2 border-b px-4 py-2 text-xs text-muted-foreground">
        <span className="size-2 rounded-full bg-success" aria-hidden />
        {side === "partner"
          ? <span data-testid="chat-handler">{handler ? L.chatWith.replace("{name}", handler) : L.waiting}</span>
          : <span>Chat with the {status === "closed" ? "requester (closed)" : "requester — they see your messages within seconds"}</span>}
      </header>
      <div ref={box} className="max-h-[60vh] min-h-48 space-y-3 overflow-y-auto p-4" data-testid="chat-messages" aria-live="polite">
        {opening && <Bubble right={side === "partner"} author={opening.author ?? (side === "partner" ? L.you : "Requester")} at={opening.at} body={opening.body} kind="opening" locale={locale} />}
        {!opening && messages.length === 0 && <p className="text-center text-xs text-muted-foreground" data-testid="chat-empty">{side === "partner" ? L.empty : "No messages yet — write to the requester below."}</p>}
        {messages.map((m) => (
          <Bubble key={m.id} right={mineRight(m)} internal={m.internal} kind={m.from_staff ? "staff" : "partner"}
            author={m.mine ? L.you : m.author ?? (m.from_staff ? "Abiye" : "Requester")} at={m.created_at} body={m.body} image={m.image} imageAlt={L.imageOnly} locale={locale} />
        ))}
      </div>
      {canWrite ? (
        <form className="space-y-2 border-t p-3" onSubmit={(e) => { e.preventDefault(); submit(); }}>
          {preview && (
            <div className="flex items-center gap-2" data-testid="chat-image-preview">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={preview} alt="" className="size-16 rounded-md border object-cover" />
              <Button type="button" variant="ghost" size="icon" aria-label={L.removeImage} onClick={() => { setImage(null); if (fileInput.current) fileInput.current.value = ""; }}><X className="size-4" /></Button>
            </div>
          )}
          <div className="flex items-end gap-2">
            <input ref={fileInput} type="file" accept="image/jpeg,image/png" className="sr-only" tabIndex={-1} aria-hidden data-testid="chat-image-input"
              onChange={(e) => pick(e.target.files?.[0])} />
            <Button type="button" variant="outline" size="icon" aria-label={L.addImage} title={L.addImage} onClick={() => fileInput.current?.click()} data-testid="chat-add-image">
              <ImagePlus className="size-4" />
            </Button>
            <textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={3000} rows={2} placeholder={internal ? "Internal note — only staff see it…" : placeholder}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); } }}
              onPaste={(e) => { const f = Array.from(e.clipboardData.files).find((x) => IMAGE_TYPES.includes(x.type)); if (f) { e.preventDefault(); pick(f); } }}
              aria-label={L.message} data-testid="chat-input"
              className={cn("min-h-11 flex-1 resize-none rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
                internal && "border-warning bg-warning/5")} />
            <Button type="submit" size="icon" disabled={pending || (!text.trim() && !image)} aria-label={L.send} data-testid="chat-send"><SendHorizontal className="size-4" /></Button>
          </div>
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            {side === "staff" && requesterOnly
              ? <span>Enter = send · the requester sees it · internal notes go in Notes</span>
              : side === "staff"
              ? <label className="flex items-center gap-2"><input type="checkbox" checked={internal} onChange={(e) => setInternal(e.target.checked)} className="size-4 accent-[var(--primary)]" data-testid="chat-internal" /> Internal note (only staff)</label>
              : <span>{L.hint}</span>}
          </div>
        </form>
      ) : (
        <p className="border-t p-3 text-sm text-muted-foreground" data-testid="chat-closed">
          {status === "closed" ? (side === "partner" ? L.closed : "This ticket is closed.") : "Only people of this queue level can write here."}
        </p>
      )}
    </section>
  );
}

function Bubble({ right, internal, author, at, body, kind, locale, image, imageAlt }: { right: boolean; internal?: boolean; author: string; at: string; body: string; kind: "opening" | "staff" | "partner"; locale: "en" | "am"; image?: string | null; imageAlt?: string }) {
  return (
    <div className={cn("flex", right ? "justify-end" : "justify-start")} data-testid="chat-message" data-from={kind === "staff" ? "staff" : "partner"} data-internal={internal ? "true" : undefined}>
      <div className={cn("max-w-[85%] rounded-2xl px-3 py-2 text-sm shadow-xs",
        internal ? "border border-dashed border-warning bg-warning/10" : right ? "rounded-br-sm bg-primary text-primary-foreground" : "rounded-bl-sm bg-muted")}>
        <p className={cn("mb-0.5 text-[11px]", right && !internal ? "text-primary-foreground/80" : "text-muted-foreground")}>
          {author}{internal ? " · internal note" : ""} · {formatDateTime(at, locale)}
        </p>
        {image && (
          <a href={image} target="_blank" rel="noopener noreferrer" className="mb-1 block" data-testid="chat-image">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={image} alt={imageAlt ?? "Screenshot"} className="max-h-64 max-w-full rounded-lg border object-contain" />
          </a>
        )}
        {body && <p className="whitespace-pre-wrap break-words">{body}</p>}
      </div>
    </div>
  );
}
