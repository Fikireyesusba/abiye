import Link from "next/link";
import { MessagesSquare } from "lucide-react";
import { ChatSidebar } from "@/components/chat/chat-sidebar";
import { chatRoomsPoll, requireChat } from "@/lib/chat/actions";
import type { ChatRooms } from "@/lib/chat/types";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata = { title: "Abiye Chat" };

/** Start page: on phones the list of conversations, on laptops a short welcome next to the side bar. */
export default async function ChatHome() {
  const ctx = await requireChat();
  const { data } = await (await createSupabaseServerClient()).rpc("chat_my_rooms");
  const rooms = (data ?? { me: ctx.userId, can_create: false, can_manage: false, rooms: [] }) as unknown as ChatRooms;
  return (
    <>
      <header className="flex h-14 items-center gap-2 border-b px-4 md:hidden">
        <span className="flex size-8 items-center justify-center rounded-lg bg-gradient-to-br from-accent to-primary text-primary-foreground">C</span>
        <span className="flex-1 font-semibold">Abiye Chat</span>
        <Link href="/admin" className="text-sm text-muted-foreground">Admin</Link>
      </header>
      <div className="flex-1 overflow-y-auto bg-sidebar p-2 text-sidebar-foreground md:hidden"><ChatSidebar initial={rooms} poll={chatRoomsPoll} /></div>
      <div className="hidden flex-1 flex-col items-center justify-center gap-3 p-8 text-center md:flex" data-testid="chat-welcome">
        <MessagesSquare className="size-12 text-primary" aria-hidden />
        <h1 className="text-xl font-semibold">Welcome to Abiye Chat, {ctx.fullName.split(" ")[0]}</h1>
        <p className="max-w-md text-sm text-muted-foreground">Talk with your colleagues in channels, groups and direct messages. Pick a conversation on the left, browse the channels, or start a direct message. Text only — share files through the usual company tools.</p>
        <Link href="/admin/chat/browse" className="text-sm font-medium text-primary hover:underline">Browse channels & people</Link>
      </div>
    </>
  );
}
