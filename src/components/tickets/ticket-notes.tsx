"use client";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { StickyNote } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { formatDateTime } from "@/lib/datetime";
import type { ChatMessage, ChatSendResult, ChatState } from "@/lib/tickets/chat";

const POLL_MS = 10_000;

/**
 * Internal notes of a customer / courier / shop ticket (0182): staff-only notes, shown as a list of notes (newest
 * first) next to — not inside — the chat with the requester. Only people who can work the ticket add notes.
 */
export function TicketNotes({
  ticketId, initial, canWrite, poll, send, hint, everything = false,
}: {
  /** No requester chat (automatic / visitor tickets): every message of the ticket is a note. */
  everything?: boolean;
  ticketId: string;
  initial: ChatState;
  canWrite: boolean;
  poll: (ticketId: string, after: number) => Promise<ChatState | null>;
  send: (ticketId: string, body: string, internal: boolean, image?: FormData) => Promise<ChatSendResult>;
  hint?: string;
}) {
  const [notes, setNotes] = useState<ChatMessage[]>(() => initial.messages.filter((m) => everything || m.internal));
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const lastId = useRef(initial.messages.at(-1)?.id ?? 0);

  const refresh = useCallback(() => poll(ticketId, lastId.current).then((s) => {
    if (!s?.messages.length) return;
    lastId.current = Math.max(lastId.current, s.messages.at(-1)!.id);
    setNotes((cur) => {
      const seen = new Set(cur.map((m) => m.id));
      return [...cur, ...s.messages.filter((m) => (everything || m.internal) && !seen.has(m.id))];
    });
  }).catch(() => {}), [poll, ticketId, everything]);

  useEffect(() => {
    const t = window.setInterval(() => { if (document.visibilityState === "visible") void refresh(); }, POLL_MS);
    return () => window.clearInterval(t);
  }, [refresh]);

  const save = () => {
    const body = text.trim();
    if (!body || pending) return;
    start(async () => {
      const r = await send(ticketId, body, true);
      if (!r.ok) { toast.error(r.error); return; }
      setText("");
      setOpen(false);
      toast.success("Note saved.");
      await refresh();
    });
  };

  const list = [...notes].reverse();
  return (
    <section className="rounded-xl border bg-card" data-testid="ticket-notes">
      <header className="flex items-center gap-2 border-b px-4 py-2">
        <StickyNote className="size-4 text-warning" aria-hidden />
        <h2 className="flex-1 text-sm font-semibold">Internal notes <span className="font-normal text-muted-foreground">· staff only, the requester never sees them</span></h2>
        {canWrite && !open && <Button type="button" size="sm" variant="outline" onClick={() => setOpen(true)} data-testid="note-add">Add note</Button>}
      </header>
      {canWrite && open && (
        <form className="space-y-2 border-b p-4" onSubmit={(e) => { e.preventDefault(); save(); }}>
          <textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={3000} rows={4} autoFocus
            placeholder={hint ?? "What you found, what you tried, what the next person should know…"} aria-label="Note" data-testid="note-input"
            className="block w-full resize-y rounded-md border border-warning/40 bg-warning/5 px-3 py-2 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50" />
          <div className="flex gap-2">
            <Button type="submit" size="sm" disabled={pending || !text.trim()} data-testid="note-save">Save note</Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => { setOpen(false); setText(""); }}>Cancel</Button>
          </div>
        </form>
      )}
      <ol className="divide-y" data-testid="note-list">
        {list.length === 0 && <li className="p-4 text-sm text-muted-foreground" data-testid="notes-empty">No notes yet.</li>}
        {list.map((n) => (
          <li key={n.id} className="border-l-4 border-l-warning/60 p-4" data-testid="note">
            <p className="mb-1 text-xs text-muted-foreground"><span className="font-medium text-foreground">{n.mine ? "You" : n.author ?? "Staff"}</span> · {formatDateTime(n.created_at, "en")}</p>
            {n.body && <p className="whitespace-pre-wrap text-sm">{n.body}</p>}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {n.image && <a href={n.image} target="_blank" rel="noreferrer"><img src={n.image} alt="Screenshot" className="mt-2 max-h-48 rounded-md border" /></a>}
          </li>
        ))}
      </ol>
    </section>
  );
}
