import { ActionForm } from "@/components/admin/action-form";
import { fieldClass } from "@/components/admin/ui";
import { requirePermission } from "@/lib/auth/guards";
import { createChatRoom, requireChat } from "@/lib/chat/actions";
import type { ChatPerson } from "@/lib/chat/types";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata = { title: "New channel or group" };

/** Team leads (chat.create) and chat admins create channels (public or private) and groups (always private). */
export default async function NewChatRoom() {
  await requireChat();
  await requirePermission("chat.create", "chat.manage");
  const { data } = await (await createSupabaseServerClient()).rpc("chat_people", {});
  const people = (data ?? []) as unknown as ChatPerson[];
  return (
    <div className="flex-1 overflow-y-auto">
      <header className="flex h-14 items-center border-b px-4"><h1 className="font-semibold">New channel or group</h1></header>
      <div className="mx-auto max-w-2xl p-4 sm:p-6">
        <ActionForm action={createChatRoom} submitLabel="Create" locked={false} className="space-y-4">
          <fieldset className="grid gap-2 sm:grid-cols-2">
            <legend className="mb-1 text-sm font-medium">Type</legend>
            <label className="flex cursor-pointer gap-2 rounded-xl border p-3 has-[:checked]:border-primary has-[:checked]:bg-primary/5">
              <input type="radio" name="kind" value="channel" defaultChecked data-testid="chat-kind-channel" />
              <span><span className="block font-medium"># Channel</span><span className="text-xs text-muted-foreground">A topic or team space. Public channels can be joined by anyone on staff.</span></span>
            </label>
            <label className="flex cursor-pointer gap-2 rounded-xl border p-3 has-[:checked]:border-primary has-[:checked]:bg-primary/5">
              <input type="radio" name="kind" value="group" data-testid="chat-kind-group" />
              <span><span className="block font-medium">Group</span><span className="text-xs text-muted-foreground">A private conversation of the people you choose.</span></span>
            </label>
          </fieldset>
          <label className="block text-sm">Name<input name="name" required minLength={2} maxLength={60} placeholder="e.g. Customer service" className={`${fieldClass} mt-1`} data-testid="chat-room-name-input" /></label>
          <label className="block text-sm">Topic (optional)<input name="topic" maxLength={200} placeholder="What it is for" className={`${fieldClass} mt-1`} /></label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="private" className="size-4" data-testid="chat-private" /> Private channel (only the people added can see it; groups are always private)</label>
          <fieldset>
            <legend className="mb-1 text-sm font-medium">Members</legend>
            <div className="max-h-72 space-y-1 overflow-y-auto rounded-xl border p-2" data-testid="chat-member-pick">
              {people.map((p) => (
                <label key={p.id} className="flex items-center gap-2 rounded px-2 py-1 text-sm hover:bg-muted">
                  <input type="checkbox" name="members" value={p.id} className="size-4" data-person={p.id} />
                  <span className="flex-1">{p.name}</span><span className="text-xs text-muted-foreground">{p.role}</span>
                </label>
              ))}
            </div>
          </fieldset>
        </ActionForm>
      </div>
    </div>
  );
}
