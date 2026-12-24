"use client";
import { useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import { audioContext } from "@/lib/app-sound/play";
import { playChatTone } from "@/lib/chat/sound";
import type { ChatRooms } from "@/lib/chat/types";

const POLL_MS = 8_000;

/**
 * Service portal, every page: plays the team chat tone when a new message arrives (not for the conversation that is
 * open on screen while this window is in front) and keeps the unread number on the "Team chat" menu item up to date.
 * The tone can be switched off in the chat side bar (this browser only).
 */
export function ChatNotifier({ poll }: { poll: () => Promise<ChatRooms | null> }) {
  const router = useRouter();
  const pathname = usePathname();
  const path = useRef(pathname);
  useEffect(() => { path.current = pathname; }, [pathname]);
  const last = useRef<Map<string, number> | null>(null);
  const total = useRef<number | null>(null);

  // Browsers only allow sound after a click or key press on the page.
  useEffect(() => {
    const unlock = () => { audioContext(); };
    window.addEventListener("pointerdown", unlock);
    window.addEventListener("keydown", unlock);
    return () => { window.removeEventListener("pointerdown", unlock); window.removeEventListener("keydown", unlock); };
  }, []);

  useEffect(() => {
    let stop = false;
    const check = async () => {
      const d = await poll().catch(() => null);
      if (!d || stop) return;
      const now = new Map(d.rooms.map((r) => [r.id, r.unread]));
      const prev = last.current;
      if (prev) {
        const watching = document.visibilityState === "visible" && document.hasFocus();
        const fresh = d.rooms.some((r) => r.unread > (prev.get(r.id) ?? 0) && !(watching && path.current === `/service/chat/${r.id}`));
        if (fresh) playChatTone();
      }
      last.current = now;
      const sum = d.rooms.reduce((s, r) => s + r.unread, 0);
      document.documentElement.dataset.chatUnread = String(sum);
      // The menu number comes from the server: refresh it when the total changes.
      if (total.current !== null && sum !== total.current) router.refresh();
      total.current = sum;
    };
    void check();
    const t = window.setInterval(() => { void check(); }, POLL_MS);
    return () => { stop = true; window.clearInterval(t); };
  }, [poll, router]);

  return null;
}
