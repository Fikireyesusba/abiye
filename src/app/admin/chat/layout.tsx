import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Lock } from "lucide-react";
import { ChatSidebar } from "@/components/chat/chat-sidebar";
import { Button } from "@/components/ui/button";
import { Toaster } from "@/components/ui/sonner";
import { IdleSignOut } from "@/components/security/idle-sign-out";
import { IDLE_MINUTES } from "@/lib/security/idle";
import { lockScreen } from "@/lib/admin/screen-lock-actions";
import { chatRoomsPoll, requireChat } from "@/lib/chat/actions";
import type { ChatRooms } from "@/lib/chat/types";
import { staffAppMetadata } from "@/lib/security/app-meta";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const BASE_METADATA: Metadata = { title: { default: "Abiye Chat", template: "%s · Abiye Chat" }, robots: { index: false, follow: false } };
export async function generateMetadata(): Promise<Metadata> {
  return staffAppMetadata(BASE_METADATA);
}

/**
 * Abiye Chat (0183): the team's own chat — channels, groups and direct messages — on the admin address with the admin
 * sign-in. Its own full-screen frame (not the admin menu). Presentation only: every page and action checks again.
 */
export default async function ChatLayout({ children }: LayoutProps<"/admin/chat">) {
  const ctx = await requireChat();
  const { data } = await (await createSupabaseServerClient()).rpc("chat_my_rooms");
  const rooms = (data ?? { me: ctx.userId, can_create: false, can_manage: false, rooms: [] }) as unknown as ChatRooms;
  return (
    <div className="flex h-dvh overflow-hidden bg-background" data-testid="chat-portal">
      <aside className="hidden w-72 shrink-0 flex-col bg-sidebar text-sidebar-foreground md:flex" data-testid="chat-sidebar">
        <Link href="/admin/chat" className="flex h-14 items-center gap-2 border-b border-white/10 px-4 font-semibold" data-testid="shell-brand">
          <span className="flex size-8 items-center justify-center rounded-lg bg-gradient-to-br from-accent to-primary text-primary-foreground shadow-md">C</span>
          Abiye Chat
        </Link>
        <div className="flex-1 overflow-y-auto px-2 py-3"><ChatSidebar initial={rooms} poll={chatRoomsPoll} /></div>
        <div className="flex items-center gap-2 border-t border-white/10 px-3 py-2 text-sm">
          <span className="flex size-7 items-center justify-center rounded-full bg-gradient-to-br from-primary to-accent text-xs font-semibold text-white">
            {ctx.fullName.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("")}
          </span>
          <span className="min-w-0 flex-1 truncate">{ctx.fullName}</span>
          <Link href="/admin" className="rounded p-1 hover:bg-sidebar-accent" title="Back to the admin portal" aria-label="Back to the admin portal" data-testid="chat-back-admin"><ArrowLeft className="size-4" /></Link>
          <form action={lockScreen}><Button type="submit" variant="ghost" size="icon" className="size-7 text-sidebar-foreground hover:bg-sidebar-accent" aria-label="Lock screen"><Lock className="size-4" /></Button></form>
        </div>
      </aside>
      <main className="flex min-w-0 flex-1 flex-col">{children}</main>
      <Toaster />
      <IdleSignOut minutes={IDLE_MINUTES.admin} kind="admin" heartbeat warning={{ text: "You will be signed out in 1 minute because of inactivity.", stay: "Stay signed in" }} />
    </div>
  );
}
