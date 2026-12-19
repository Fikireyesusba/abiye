"use client";
import { useRef, useState, useTransition } from "react";
import { useT } from "@/components/app-lang/app-lang";
import Link from "next/link";
import { Bell, Trash2 } from "lucide-react";
import { clearNotifications, deleteNotification } from "@/lib/courier/actions";

export type CourierNotification = {
  id: number; kind: string; title: string; body: string | null; created_at: string; read_at: string | null; when: string;
};

const SWIPE_DELETE = 96; // px to the left to delete

/** Swipe a notification left (or tap the bin) to delete it; "Clear all" deletes every one. */
export function NotificationList({ rows: initial }: { rows: CourierNotification[] }) {
  const t = useT();
  const [rows, setRows] = useState(initial);
  const [pending, start] = useTransition();
  const [confirming, setConfirming] = useState(false);

  function remove(id: number) {
    setRows((r) => r.filter((n) => n.id !== id));
    start(async () => { await deleteNotification(id); });
  }
  function clearAll() {
    setRows([]);
    setConfirming(false);
    start(async () => { await clearNotifications(); });
  }

  if (rows.length === 0) return <p className="rounded-xl border bg-card p-6 text-center text-muted-foreground" data-testid="no-notifications">{t("No notifications.")}</p>;
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-end gap-2 text-sm">
        {confirming ? (
          <>
            <span className="text-muted-foreground">{t("Delete all notifications?")}</span>
            <button type="button" className="rounded-md border px-3 py-1" onClick={() => setConfirming(false)}>{t("Cancel")}</button>
            <button type="button" className="rounded-md bg-destructive px-3 py-1 text-white" onClick={clearAll} disabled={pending} data-testid="clear-all-confirm">{t("Delete all")}</button>
          </>
        ) : (
          <button type="button" className="rounded-md border px-3 py-1" onClick={() => setConfirming(true)} data-testid="clear-all">{t("Clear all")}</button>
        )}
      </div>
      <p className="text-xs text-muted-foreground">{t("Swipe a notification left to delete it.")}</p>
      <ul className="divide-y overflow-hidden rounded-xl border bg-card" data-testid="courier-notifications">
        {rows.map((n) => <Row key={n.id} n={n} onDelete={() => remove(n.id)} />)}
      </ul>
    </div>
  );
}

function Row({ n, onDelete }: { n: CourierNotification; onDelete: () => void }) {
  const t = useT();
  const [dx, setDx] = useState(0);
  const [dragging, setDragging] = useState(false);
  const start = useRef<{ x: number; y: number; horizontal: boolean | null } | null>(null);

  function down(e: React.PointerEvent) {
    if (e.pointerType === "mouse") return;
    start.current = { x: e.clientX, y: e.clientY, horizontal: null };
  }
  function move(e: React.PointerEvent) {
    const s = start.current;
    if (!s) return;
    const x = e.clientX - s.x;
    const y = e.clientY - s.y;
    if (s.horizontal === null && (Math.abs(x) > 8 || Math.abs(y) > 8)) s.horizontal = Math.abs(x) > Math.abs(y);
    if (s.horizontal) { setDragging(true); setDx(Math.min(0, x)); }
  }
  function up() {
    if (start.current?.horizontal && dx <= -SWIPE_DELETE) onDelete();
    else setDx(0);
    setDragging(false);
    start.current = null;
  }

  return (
    <li className="relative touch-pan-y bg-destructive/90" data-testid="courier-notification" data-id={n.id}>
      <span className="absolute inset-y-0 right-4 flex items-center text-sm font-medium text-white" aria-hidden><Trash2 className="mr-1 size-4" />{t("Delete")}</span>
      <div
        className={`relative flex gap-3 px-4 py-3 transition-transform ${n.read_at ? "bg-card" : "bg-[color-mix(in_oklab,var(--card),var(--primary)_5%)]"}`}
        style={{ transform: `translateX(${dx}px)`, transitionDuration: dragging ? "0ms" : undefined }}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
      >
        <Bell className={`mt-0.5 size-4 shrink-0 ${n.read_at ? "text-muted-foreground" : "text-primary"}`} aria-hidden />
        <div className="min-w-0 flex-1">
          <p className={n.read_at ? "" : "font-medium"}>{n.title}</p>
          {n.body && <p className="text-sm text-muted-foreground">{n.body}</p>}
          <p className="text-xs text-muted-foreground">{n.when}</p>
        </div>
        {(n.kind === "assigned" || n.kind === "available" || n.kind === "cancelled") && <Link href="/courier" className="self-center text-sm text-primary underline">{t("Open")}</Link>}
        {n.kind === "identity" && <Link href="/courier/verification" className="self-center text-sm text-primary underline">{t("Open")}</Link>}
        <button type="button" onClick={onDelete} className="self-center rounded p-1 text-muted-foreground hover:text-destructive" aria-label={t("Delete notification")} data-testid="delete-notification">
          <Trash2 className="size-4" />
        </button>
      </div>
    </li>
  );
}
