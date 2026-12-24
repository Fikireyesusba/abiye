import type { Metadata } from "next";
import Link from "next/link";
import { ChatSidebar } from "@/components/chat/chat-sidebar";
import { chatRoomsPoll, requireChat } from "@/lib/chat/actions";
import type { ChatRooms } from "@/lib/chat/types";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Team chat" };

/**
 * Abiye Chat (0183, in the service portal since 0186): channels, groups and direct messages, inside the service portal
 * frame (its menu and sign-in). Conversations on the left, the open one on the right. Every page and action checks again.
 */
export default async function ChatLayout({ children }: LayoutProps<"/service/chat">) {
  const ctx = await requireChat();
  const { data } = await (await createSupabaseServerClient()).rpc("chat_my_rooms");
  const rooms = (data ?? { me: ctx.userId, can_create: false, can_manage: false, rooms: [] }) as unknown as ChatRooms;
  return (
    <div className="-mx-4 -my-4 flex h-[calc(100dvh-4rem)] overflow-hidden bg-background sm:-mx-6 sm:-my-6 lg:-mx-8" data-testid="chat-portal">
      <aside className="hidden w-72 shrink-0 flex-col bg-sidebar text-sidebar-foreground md:flex" data-testid="chat-sidebar">
        <Link href="/service/chat" className="flex h-14 items-center gap-2 border-b border-white/10 px-4 font-semibold" data-testid="chat-brand">
          <span className="flex size-8 items-center justify-center rounded-lg bg-gradient-to-br from-accent to-primary text-primary-foreground shadow-md">C</span>
          Abiye Chat
        </Link>
        <div className="flex-1 overflow-y-auto px-2 py-3"><ChatSidebar initial={rooms} poll={chatRoomsPoll} /></div>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">{children}</div>
    </div>
  );
}
