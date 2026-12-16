"use client";
import { useCallback } from "react";
import { useLocale, useTranslations } from "next-intl";
import { TicketChat } from "@/components/tickets/ticket-chat";
import type { ChatState } from "@/lib/tickets/chat";
import { customerChatPoll, customerChatSend } from "@/lib/support/actions";

/** The customer's side of the ticket chat (same chat as couriers and shops), in English or Amharic. */
export function CustomerTicketChat({ ticketId, initial }: { ticketId: string; initial: ChatState }) {
  const t = useTranslations();
  const locale = useLocale() === "am" ? "am" : "en";
  const send = useCallback(async (id: string, body: string, _internal: boolean, image?: FormData) => {
    const r = await customerChatSend(id, body, image);
    return r.ok ? r : { ok: false as const, error: t.has(`errors.${r.error}`) ? t(`errors.${r.error}`) : t("errors.unexpected") };
  }, [t]);
  return (
    <TicketChat ticketId={ticketId} initial={initial} side="partner" poll={customerChatPoll} send={send} placeholder={t("support.chat.placeholder")} locale={locale}
      labels={{
        chatWith: t("support.chat.with", { name: "{name}" }), waiting: t("support.chat.waiting"), you: t("support.you"), message: t("support.reply"),
        send: t("support.sendReply"), hint: t("support.chat.hint"), closed: t("support.closedNote"), empty: t("support.chat.empty"),
        addImage: t("support.chat.addImage"), removeImage: t("support.chat.removeImage"), imageOnly: t("support.chat.image"), badImage: t("support.chat.badImage"),
      }} />
  );
}
