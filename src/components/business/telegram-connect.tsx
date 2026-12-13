"use client";
import { useState, useTransition } from "react";
import { Loader2, Send } from "lucide-react";
import { toast } from "sonner";
import { ActionForm } from "@/components/admin/action-form";
import { Button } from "@/components/ui/button";
import { createTelegramLink, disconnectTelegram, sendTelegramTest } from "@/lib/business/telegram-actions";

type Status = { linked: boolean; chat_title: string | null; linked_at: string | null };

/** My shop → Telegram: status for everyone; connect / test / disconnect for the owner. */
export function TelegramConnect({ status, owner }: { status: Status; owner: boolean }) {
  const [links, setLinks] = useState<{ chat: string; group: string } | null>(null);
  const [pending, start] = useTransition();
  const make = () => start(async () => {
    const r = await createTelegramLink();
    if (r.ok) setLinks({ chat: r.chat, group: r.group });
    else toast.error(r.error);
  });
  return (
    <section className="space-y-3 rounded-xl border bg-card p-4 text-sm" data-testid="shop-telegram">
      <div className="flex items-center gap-2">
        <Send className="size-4 text-primary" aria-hidden />
        <h2 className="font-medium">Telegram</h2>
        {status.linked ? <span className="ml-auto text-xs text-success" data-testid="telegram-linked">Connected: {status.chat_title}</span>
          : <span className="ml-auto text-xs text-muted-foreground">Not connected</span>}
      </div>
      <p className="text-xs text-muted-foreground">Get a Telegram message for every paid order with your products: the products, prices, Abiye fee and what you receive.</p>
      {owner ? (
        <div className="space-y-2">
          {links ? (
            <div className="space-y-2 rounded-lg border bg-muted/30 p-3" data-testid="telegram-links">
              <p className="text-xs">Open one of these on your phone within 30 minutes:</p>
              <div className="flex flex-wrap gap-2">
                <a href={links.chat} target="_blank" rel="noopener noreferrer" className="inline-flex"><Button type="button" size="sm">To my Telegram</Button></a>
                <a href={links.group} target="_blank" rel="noopener noreferrer" className="inline-flex"><Button type="button" size="sm" variant="outline">To a Telegram group</Button></a>
              </div>
              <p className="text-xs text-muted-foreground">In Telegram, tap <b>Start</b> (or choose the group). Then reload this page.</p>
            </div>
          ) : (
            <Button type="button" size="sm" variant={status.linked ? "outline" : "default"} onClick={make} disabled={pending} data-testid="telegram-connect">
              {pending && <Loader2 className="animate-spin" />} {status.linked ? "Connect a different chat" : "Connect Telegram"}
            </Button>
          )}
          {status.linked && (
            <div className="flex flex-wrap gap-2">
              <ActionForm action={sendTelegramTest} submitLabel="Send a test message" size="sm" variant="outline" locked={false} />
              <ActionForm action={disconnectTelegram} submitLabel="Disconnect" size="sm" variant="outline" locked={false} confirm="Stop Telegram messages for this shop?" />
            </div>
          )}
        </div>
      ) : !status.linked && <p className="text-xs text-muted-foreground">Ask the shop owner to connect Telegram.</p>}
    </section>
  );
}
