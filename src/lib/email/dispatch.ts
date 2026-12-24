import "server-only";
import { appendFileSync } from "node:fs";
import { getSiteSettings } from "@/lib/catalog/settings";
import { getServerEnv } from "@/lib/env";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { buildCustomerEmail, type EmailContext } from "./templates";
import { surfaceUrl } from "@/lib/security/hosts";

/** Emails not sent within this time are dropped (e.g. email was not configured yet) instead of arriving days late. */
const MAX_AGE_MS = 2 * 24 * 3600 * 1000;

export function emailConfigured(): boolean {
  const env = getServerEnv();
  return !!env.RESEND_API_KEY && !!env.EMAIL_FROM;
}

type Result = { ok: true } | { ok: false; permanent: boolean; error: string };

async function send(to: string, built: { subject: string; html: string; text: string }, idempotencyKey: string): Promise<Result> {
  const env = getServerEnv();
  try {
    const res = await fetch(`${env.EMAIL_API_BASE ?? "https://api.resend.com"}/emails`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${env.RESEND_API_KEY}`,
        "content-type": "application/json",
        // Resend drops a repeated send with the same key (safe retries).
        "idempotency-key": idempotencyKey,
      },
      body: JSON.stringify({ from: env.EMAIL_FROM, to: [to], subject: built.subject, html: built.html, text: built.text }),
      signal: AbortSignal.timeout(15000),
    });
    if (res.ok) return { ok: true };
    const body = (await res.text()).slice(0, 300);
    // 429 / 5xx: temporary. Other 4xx (bad address, unverified domain, bad key): retrying will not help.
    return { ok: false, permanent: res.status !== 429 && res.status < 500, error: `HTTP ${res.status}: ${body}` };
  } catch (e) {
    return { ok: false, permanent: false, error: (e as Error).message };
  }
}

/**
 * Local tests only: EMAIL_DEV_OUTBOX=<file> writes account emails (codes) to that file instead of sending them.
 * Never on Vercel (ignored there even if the variable is set).
 */
const emailDevOutbox = () => (!process.env.VERCEL && process.env.EMAIL_DEV_OUTBOX?.trim()) || null;

/** An account email (a 6-digit code) right now, not through the queue. False when it could not be sent. */
export async function sendAccountEmail(to: string, built: { subject: string; html: string; text: string }, key: string): Promise<boolean> {
  const dev = emailDevOutbox();
  if (dev) {
    appendFileSync(dev, `${JSON.stringify({ at: new Date().toISOString(), to, subject: built.subject, text: built.text })}\n`);
    return true;
  }
  if (!emailConfigured()) {
    console.error("[email] account email not sent: RESEND_API_KEY / EMAIL_FROM are not set");
    return false;
  }
  const res = await send(to, built, key);
  if (!res.ok) console.error(`[email] account email could not be sent: ${res.error.slice(0, 120)}`);
  return res.ok;
}

/** Send one customer email right now (not through the queue) — e.g. to an account that is about to be deleted. */
export async function sendCustomerEmailNow(to: string, event: string, payload: Record<string, unknown>, key: string): Promise<boolean> {
  if (!emailConfigured()) return false;
  const s = await getSiteSettings();
  const ctx: EmailContext = { appUrl: getServerEnv().APP_URL, courierUrl: surfaceUrl("courier"), businessUrl: surfaceUrl("business") ?? surfaceUrl("courier"), business: s.business.name, phone: s.contact.phone, address: s.contact.address };
  const built = buildCustomerEmail({ event_type: event, payload }, ctx);
  if (!built) return false;
  const res = await send(to, built, key);
  if (!res.ok) console.error(`[email] ${event} could not be sent: ${res.error}`);
  return res.ok;
}

export interface EmailSummary {
  configured: boolean;
  sent: number;
  failed: number;
}

/** Claim due customer emails (SKIP LOCKED), send them via Resend, record the outcome. */
export async function dispatchCustomerEmails(limit = 20): Promise<EmailSummary> {
  if (!emailConfigured()) return { configured: false, sent: 0, failed: 0 };
  const db = getSupabaseAdmin();
  const { data: rows, error } = await db.rpc("claim_outbox", { p_channel: "email", p_limit: limit });
  if (error) {
    // e.g. migration 0022 not applied yet
    console.error("[email] claim failed:", error.message);
    return { configured: true, sent: 0, failed: 0 };
  }
  const summary: EmailSummary = { configured: true, sent: 0, failed: 0 };
  if (!rows?.length) return summary;
  const s = await getSiteSettings();
  const ctx: EmailContext = { appUrl: getServerEnv().APP_URL, courierUrl: surfaceUrl("courier"), businessUrl: surfaceUrl("business") ?? surfaceUrl("courier"), business: s.business.name, phone: s.contact.phone, address: s.contact.address };

  const giveUp = async (id: number, reason: string) =>
    db.from("notifications_outbox").update({ status: "dead", last_error: reason.slice(0, 1000), locked_until: null }).eq("id", id).eq("status", "processing");

  for (const row of rows) {
    if (Date.now() - Date.parse(row.created_at) > MAX_AGE_MS) {
      await giveUp(row.id, "skipped: older than 2 days");
      continue;
    }
    const payload = { ...((row.payload ?? {}) as Record<string, unknown>) };
    // "On its way": the delivery code the customer gives the courier at the door (read fresh, never stored in the queue).
    // Partner shop pickup: the shop's address, and the pickup PIN once the order is at the shop.
    if ((row.event_type === "customer_order_out_for_delivery" || row.event_type === "customer_order_ready_for_pickup" || row.event_type === "customer_order_confirmed")
        && typeof payload.order_id === "string") {
      const { data: o } = await db.from("orders").select("delivery_code, partner_snapshot, fulfillment_method").eq("id", payload.order_id).maybeSingle();
      if (o?.partner_snapshot) payload.partner = o.partner_snapshot;
      // The PIN: in the confirmation (delivery / partner shop), when it is on its way (home delivery) and when it is at the partner shop.
      const pinNow = row.event_type === "customer_order_confirmed" ? (o?.fulfillment_method === "delivery" || !!o?.partner_snapshot)
        : row.event_type === "customer_order_out_for_delivery" ? !o?.partner_snapshot : !!o?.partner_snapshot;
      if (o?.delivery_code && pinNow) payload.delivery_code = o.delivery_code;
    }
    // Payment approved: which shop sells which item (marketplace).
    if (row.event_type === "customer_order_confirmed" && typeof payload.order_id === "string") {
      const { data: items } = await db.from("order_items").select("name_en, name_am, quantity, product:products ( shop:partner_shops ( name ) )").eq("order_id", payload.order_id);
      const sellers: { shop: string; items: { name_en: string; name_am: string; quantity: number }[] }[] = [];
      for (const i of items ?? []) {
        const shop = (i.product as { shop: { name: string } | null } | null)?.shop?.name;
        if (!shop) continue;
        const s = sellers.find((x) => x.shop === shop) ?? sellers[sellers.push({ shop, items: [] }) - 1];
        s.items.push({ name_en: i.name_en, name_am: i.name_am, quantity: i.quantity });
      }
      if (sellers.length > 0) payload.sellers = sellers;
    }
    const built = buildCustomerEmail({ event_type: row.event_type, payload }, ctx);
    const { data: user } = row.recipient_user_id ? await db.auth.admin.getUserById(row.recipient_user_id) : { data: null };
    const to = user?.user?.email;
    if (!built || !to) {
      await giveUp(row.id, !built ? `unknown event ${row.event_type}` : "customer has no email address");
      summary.failed++;
      continue;
    }
    const res = await send(to, built, `outbox-${row.id}`);
    if (!res.ok && res.permanent) {
      console.error(`[email] permanent failure for outbox #${row.id}: ${res.error}`);
      await giveUp(row.id, res.error);
      summary.failed++;
      continue;
    }
    await db.rpc("complete_notification", { p_id: row.id, p_success: res.ok, p_error: res.ok ? undefined : res.error });
    if (res.ok) summary.sent++;
    else summary.failed++;
  }
  return summary;
}
