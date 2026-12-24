import Link from "next/link";
import { Hash } from "lucide-react";
import { Button } from "@/components/ui/button";
import { chatOpenDirect, requireChat } from "@/lib/chat/actions";
import type { ChatPerson } from "@/lib/chat/types";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { first } from "@/lib/catalog/search";

export const metadata = { title: "Browse" };
type Channel = { id: string; name: string; topic: string | null; members: number; joined: boolean };

/** Public channels to open and join, and colleagues to message directly. */
export default async function ChatBrowse({ searchParams }: PageProps<"/service/chat/browse">) {
  await requireChat();
  const q = (first((await searchParams).q) ?? "").trim().slice(0, 40);
  const supabase = await createSupabaseServerClient();
  const [{ data: ch }, { data: pp }] = await Promise.all([supabase.rpc("chat_browse"), supabase.rpc("chat_people", { p_search: q || undefined })]);
  const channels = (ch ?? []) as unknown as Channel[];
  const people = (pp ?? []) as unknown as ChatPerson[];
  return (
    <div className="flex-1 overflow-y-auto">
      <header className="flex h-14 items-center gap-2 border-b px-4"><Link href="/service/chat" className="text-sm text-muted-foreground md:hidden">←</Link><h1 className="font-semibold">Browse channels & people</h1></header>
      <div className="mx-auto max-w-3xl space-y-8 p-4 sm:p-6">
        <section>
          <h2 className="mb-2 font-semibold">Channels</h2>
          <ul className="divide-y rounded-xl border bg-card" data-testid="chat-channels">
            {channels.length === 0 && <li className="p-4 text-sm text-muted-foreground">No public channels yet.</li>}
            {channels.map((c) => (
              <li key={c.id} className="flex items-center gap-3 p-3" data-testid="chat-channel" data-room={c.id}>
                <Hash className="size-4 text-muted-foreground" aria-hidden />
                <div className="min-w-0 flex-1"><p className="font-medium">{c.name}</p>{c.topic && <p className="truncate text-xs text-muted-foreground">{c.topic}</p>}</div>
                <span className="text-xs text-muted-foreground">{c.members} members{c.joined ? " · joined" : ""}</span>
                <Button asChild size="sm" variant={c.joined ? "outline" : "default"}><Link href={`/service/chat/${c.id}`}>{c.joined ? "Open" : "View"}</Link></Button>
              </li>
            ))}
          </ul>
        </section>
        <section id="people">
          <h2 className="mb-2 font-semibold">People</h2>
          <form method="get" className="mb-3 flex gap-2">
            <input name="q" defaultValue={q} placeholder="Find a colleague by name" maxLength={40} className="h-9 flex-1 rounded-md border bg-background px-3 text-sm" data-testid="chat-people-search" />
            <Button type="submit" variant="outline" size="sm">Find</Button>
          </form>
          <ul className="divide-y rounded-xl border bg-card" data-testid="chat-people">
            {people.length === 0 && <li className="p-4 text-sm text-muted-foreground">Nobody found.</li>}
            {people.map((p) => (
              <li key={p.id} className="flex items-center gap-3 p-3" data-testid="chat-person" data-person={p.id}>
                <span className="relative grid size-8 place-items-center rounded-md bg-primary/15 text-xs font-bold text-primary">
                  {p.name.slice(0, 2).toUpperCase()}
                  {p.on_duty && <span className="absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full border-2 border-card bg-success" aria-label="on duty" />}
                </span>
                <div className="min-w-0 flex-1"><p className="font-medium">{p.name}</p><p className="text-xs text-muted-foreground">{p.role}</p></div>
                <form action={chatOpenDirect}><input type="hidden" name="profile" value={p.id} /><Button type="submit" size="sm" variant="outline">Message</Button></form>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
