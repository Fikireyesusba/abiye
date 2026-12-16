/** One ticket chat (courier / shop ↔ staff). Shared by the courier app, the Business app and the admin portal. */
export type ChatMessage = {
  id: number; from_staff: boolean; internal?: boolean; mine: boolean; body: string; created_at: string; author: string | null;
  /** A screenshot: storage path from the database, a short-lived link once signed on the server. */
  image?: string | null;
};
export type ChatState = { status: string; request_status?: string | null; handler?: string | null; can_write?: boolean; messages: ChatMessage[] };
export type ChatSendResult = { ok: true } | { ok: false; error: string };
