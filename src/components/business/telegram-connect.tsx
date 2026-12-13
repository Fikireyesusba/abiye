"use client";
import { useState, useTransition } from "react";
import { Loader2, Send } from "lucide-react";
import { toast } from "sonner";
import { ActionForm } from "@/components/admin/action-form";
import { Button } from "@/components/ui/button";
import { createTelegramLink, disconnectTelegram, saveTelegramUsername, sendTelegramTest } from "@/lib/business/telegram-actions";

export type TelegramStatus = { linked: boolean; chat_title: string | null; linked_at: string | null; username?: string | null; waiting?: boolean };

const fieldClass = "h-9 w-full rounded-md border bg-background px-3 text-sm";

/** My shop → Telegram: status for everyone; the owner chooses the Telegram username (or a group), tests, disconnects. */
export function TelegramConnect({ status, owner, bot }: { status: TelegramStatus; owner: boolean; bot: string | null }) {
  const [links, setLinks] = useState<{ group: string } | null>(null);
  const [pending, start] = useTransition();
  const make = () => start(async () => {
    const r = await createTelegramLink();
    if (r.ok) setLinks({ group: r.group });
    else toast.error(r.error);
  });
  return (
    <section className="space-y-3 rounded-xl border bg-card p-4 text-sm" data-testid="shop-telegram">
      <div className="flex items-center gap-2">
        <Send className="size-4 text-primary" aria-hidden />
        <h2 className="font-medium">Telegram</h2>
        {status.linked ? <span className="ml-auto text-xs text-success" data-testid="telegram-linked">Connected: {status.chat_title}</span>
          : status.waiting ? <span className="ml-auto text-xs text-warning" data-testid="telegram-waiting">Waiting for @{status.username}</span>
          : <span className="ml-auto text-xs text-muted-foreground">Not connected</span>}
      </div>
      <p className="text-xs text-muted-foreground">Get a Telegram message for every paid order with your products: the products, prices, Abiye fee and what you receive.</p>
      {status.waiting && (
        <p className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs" data-testid="telegram-waiting-help">
          <b>@{status.username}</b> must open {bot ? <a href={`https://t.me/${bot}`} target="_blank" rel="noopener noreferrer" className="font-medium text-primary underline">@{bot}</a> : "the Abiye shop bot"} in Telegram and tap <b>Start</b> once. Orders go to them from then on.
        </p>
      )}
      {owner ? (
        <div className="space-y-3">
          <ActionForm action={saveTelegramUsername} submitLabel="Send orders to this username" size="sm" locked={false} className="space-y-2">
            <label className="block space-y-1">
              <span className="text-xs font-medium">Telegram username</span>
              <input name="username" required maxLength={60} autoComplete="off" autoCapitalize="none" spellCheck={false}
                defaultValue={status.username ? `@${status.username}` : ""} placeholder="@username" className={fieldClass} data-testid="telegram-username" />
            </label>
            <p className="text-xs text-muted-foreground">The person who should get the orders, e.g. you or your shop manager. They need a Telegram username (Telegram → Settings → Username).</p>
          </ActionForm>
          {links ? (
            <div className="space-y-2 rounded-lg border bg-muted/30 p-3" data-testid="telegram-links">
              <p className="text-xs">Open this on your phone within 30 minutes and choose the group:</p>
              <a href={links.group} target="_blank" rel="noopener noreferrer" className="inline-flex"><Button type="button" size="sm" variant="outline">Choose the Telegram group</Button></a>
              <p className="text-xs text-muted-foreground">Then reload this page. The group replaces the username.</p>
            </div>
          ) : (
            <button type="button" onClick={make} disabled={pending} className="inline-flex items-center gap-1 text-xs font-medium text-primary underline disabled:opacity-60" data-testid="telegram-connect">
              {pending && <Loader2 className="size-3 animate-spin" />} Or send orders to a Telegram group instead
            </button>
          )}
          {(status.linked || status.waiting) && (
            <div className="flex flex-wrap gap-2">
              {status.linked && <ActionForm action={sendTelegramTest} submitLabel="Send a test message" size="sm" variant="outline" locked={false} />}
              <ActionForm action={disconnectTelegram} submitLabel="Disconnect" size="sm" variant="outline" locked={false} confirm="Stop Telegram messages for this shop?" />
            </div>
          )}
        </div>
      ) : !status.linked && <p className="text-xs text-muted-foreground">Ask the shop owner to connect Telegram.</p>}
    </section>
  );
}
