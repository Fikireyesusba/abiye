/**
 * Stable error codes raised by database functions via private.app_error().
 * The UI translates them with messages/<locale>.json -> "errors.<code>".
 * Unknown errors are reported as "unexpected" (details are logged server-side
 * only, never shown to customers).
 */
export const APP_ERROR_CODES = [
  "forbidden", "not_found", "invalid_request", "idempotency_conflict", "invalid_name", "invalid_phone", "phone_taken", "invalid_manager", "not_their_manager", "screen_locked", "pin_not_set", "weak_pin", "no_vehicle", "location_required",
  "invalid_fulfillment", "invalid_cart", "invalid_quantity", "product_unavailable", "out_of_stock",
  "pickup_unavailable", "delivery_unavailable",
  "invalid_delivery_zone", "invalid_address", "invalid_instructions", "no_bank_account",
  "order_not_found", "payment_already_pending", "payment_not_allowed", "order_expired", "online_payment_off", "sms_off", "sms_daily_limit",
  "invalid_files", "already_reviewed", "note_required", "id_number_required", "permission_audience", "product_house_only", "queue_not_member", "queue_no_access", "invalid_decision",
  "invalid_transition", "shop_not_accepted", "offer_expired", "invalid_assignee", "invalid_reason", "insufficient_stock",
  "invalid_amount", "cancel_order_instead", "invalid_role", "cannot_modify_self",
  "last_super_admin", "super_admin_exists", "user_not_found", "invalid_parent_category",
  "rate_limited", "invalid_reference", "upload_too_large", "upload_invalid_type", "upload_failed", "upload_rejected", "scan_unavailable", "scan_too_large", "delivery_locked", "handoff_locked", "staff_required", "courier_required", "order_not_ready", "shop_items_not_collected", "marketplace_delivery_only", "invalid_pickup_point", "account_pending", "login_required", "terms_required", "account_deactivated", "cannot_manage_staff", "has_orders",
  "invalid_promo_code", "promo_min_order", "promo_not_applicable", "promo_limit_reached", "promo_already_used", "promo_in_use", "promo_has_customers", "staff_account", "wallet_insufficient", "wallet_limit", "topup_pending_limit", "email_blocked", "service_unavailable", "bank_locked", "request_open", "application_exists", "feedback_not_allowed", "feedback_closed", "promo_code_taken", "promo_locked", "identity_required", "identity_pending", "identity_verified", "chat_archived", "chat_name_taken", "email_taken", "account_delete_blocked", "unexpected",
] as const;

export type AppErrorCode = (typeof APP_ERROR_CODES)[number];

export class AppError extends Error {
  constructor(
    public readonly code: AppErrorCode,
    public readonly detail?: string,
  ) {
    super(code);
    this.name = "AppError";
  }
}

const known = new Set<string>(APP_ERROR_CODES);

/** Convert a PostgREST / Postgres error into an AppError. */
export function toAppError(err: unknown): AppError {
  if (err instanceof AppError) return err;
  if (err && typeof err === "object") {
    const e = err as { code?: unknown; message?: unknown; details?: unknown };
    if (e.code === "P0001" && typeof e.message === "string" && known.has(e.message)) {
      return new AppError(e.message as AppErrorCode, typeof e.details === "string" && e.details ? e.details : undefined);
    }
  }
  return new AppError("unexpected");
}
