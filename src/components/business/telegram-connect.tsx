"use client";
import { Send } from "lucide-react";
import { useT } from "@/components/app-lang/app-lang";
import { ActionForm } from "@/components/admin/action-form";
import { Button } from "@/components/ui/button";
import { disconnectTelegram, saveTelegramUsername, sendTelegramTest } from "@/lib/business/telegram-actions";

export type TelegramStatus = { linked: boolean; chat_title: string | null; linked_at: string | null; username?: string | null; waiting?: boolean };

const fieldClass = "h-9 w-full rounded-md border bg-background px-3 text-sm";

/** My shop → Telegram: status for everyone; the owner chooses the Telegram username, tests, disconnects. The bot's @name is never shown. */
export function TelegramConnect({ status, owner, bot }: { status: TelegramStatus; owner: boolean; bot: string | null }) {
  const t = useT();
  return (
    <section className="space-y-3 rounded-xl border bg-card p-4 text-sm" data-testid="shop-telegram">
      <div className="flex items-center gap-2">
        <Send className="size-4 text-primary" aria-hidden />
        <h2 className="font-medium">Telegram</h2>
        {status.linked ? <span className="ml-auto text-xs text-success" data-testid="telegram-linked">{t("Connected:")} {status.chat_title}</span>
          : status.waiting ? <span className="ml-auto text-xs text-warning" data-testid="telegram-waiting">{t("Waiting for")} @{status.username}</span>
          : <span className="ml-auto text-xs text-muted-foreground">{t("Not connected")}</span>}
      </div>
      <p className="text-xs text-muted-foreground">{t("Get a Telegram message for every paid order with your products: the products, prices, Abiye fee and what you receive.")}</p>
      {status.waiting && (
        <div className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs" data-testid="telegram-waiting-help">
          <b>@{status.username}</b> {t("must open the Abiye shop bot in Telegram and tap Start once. Orders go to them from then on.")}
          {bot && <a href={`https://t.me/${bot}`} target="_blank" rel="noopener noreferrer" className="mt-2 flex w-fit" data-testid="telegram-open-bot"><Button type="button" size="sm">{t("Open the Abiye shop bot")}</Button></a>}
          <span className="mt-2 block text-muted-foreground">{t("Share this button only with that person. The bot answers nobody else.")}</span>
        </div>
      )}
      {owner ? (
        <div className="space-y-3">
          <ActionForm action={saveTelegramUsername} submitLabel="Send orders to this username" size="sm" locked={false} className="space-y-2">
            <label className="block space-y-1">
              <span className="text-xs font-medium">{t("Telegram username")}</span>
              <input name="username" required maxLength={60} autoComplete="off" autoCapitalize="none" spellCheck={false}
                defaultValue={status.username ? `@${status.username}` : ""} placeholder="@username" className={fieldClass} data-testid="telegram-username" />
            </label>
            <p className="text-xs text-muted-foreground">{t("The person who should get the orders, e.g. you or your shop manager. They need a Telegram username (Telegram → Settings → Username).")}</p>
          </ActionForm>
          {(status.linked || status.waiting) && (
            <div className="flex flex-wrap gap-2">
              {status.linked && <ActionForm action={sendTelegramTest} submitLabel="Send a test message" size="sm" variant="outline" locked={false} />}
              <ActionForm action={disconnectTelegram} submitLabel="Disconnect" size="sm" variant="outline" locked={false} confirm="Stop Telegram messages for this shop?" />
            </div>
          )}
        </div>
      ) : !status.linked && <p className="text-xs text-muted-foreground">{t("Ask the shop owner to connect Telegram.")}</p>}
    </section>
  );
}
