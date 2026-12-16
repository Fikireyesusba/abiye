import type { Metadata } from "next";
import Link from "next/link";
import { FileText, KeyRound, MessageSquare } from "lucide-react";
import { LockedBank } from "@/components/requests/partner-requests";
import { ActionForm } from "@/components/admin/action-form";
import { Field, fieldClass } from "@/components/admin/ui";
import { requirePermission } from "@/lib/auth/guards";
import { saveMyBank, updateMyDetails } from "@/lib/courier/actions";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getServerEnv } from "@/lib/env";
import { CourierPhoneAlerts } from "@/components/courier/phone-alerts";

export const metadata: Metadata = { title: "Profile" };
const VEHICLE: Record<string, string> = { on_foot: "On foot", bicycle: "Bicycle", motorcycle: "Motorcycle", car: "Car" };

/** The courier's own details (name and email are set by the office). */
export default async function CourierProfilePage() {
  await requirePermission("deliveries.own");
  const supabase = await createSupabaseServerClient();
  const [{ data }, { data: hist }, { data: unread }] = await Promise.all([supabase.rpc("courier_me"), supabase.rpc("courier_payouts_history"), supabase.rpc("partner_ticket_unread")]);
  const bank = (hist as { bank_on_file?: { bank_name: string; account_holder: string; account_ending: string } | null } | null)?.bank_on_file ?? null;
  const me = (data ?? {}) as Record<string, string | number | null>;
  const env = getServerEnv();
  const vapid = env.VAPID_PRIVATE_KEY && env.VAPID_SUBJECT ? (env.VAPID_PUBLIC_KEY ?? null) : null;
  const local = typeof me.phone === "string" ? `0${me.phone.slice(4)}` : "";
  return (
    <div className="space-y-5">
      <h1 className="text-xl font-semibold">Profile</h1>
      <dl className="space-y-1 rounded-xl border bg-card p-4 text-sm" data-testid="courier-profile">
        <div><dt className="inline text-muted-foreground">Name: </dt><dd className="inline font-medium">{me.full_name}</dd></div>
        <div><dt className="inline text-muted-foreground">User ID: </dt><dd className="inline font-mono">{me.member_id ?? "—"}</dd></div>
        <div><dt className="inline text-muted-foreground">Email: </dt><dd className="inline break-all">{me.email}</dd></div>
        <div><dt className="inline text-muted-foreground">Deliveries completed: </dt><dd className="inline">{me.total_delivered ?? 0}</dd></div>
        <div><dt className="inline text-muted-foreground">Delivers by: </dt><dd className="inline">{VEHICLE[String(me.vehicle ?? "")] ?? "not set yet"}
          {me.vehicle_make ? ` · ${me.vehicle_make} ${me.vehicle_model ?? ""}` : ""}{me.plate_number ? ` · ${me.plate_number}` : ""}</dd></div>
        {me.licence_expiry && <div><dt className="inline text-muted-foreground">Driving licence valid until: </dt><dd className="inline">{me.licence_expiry}</dd></div>}
        {me.insurance_expiry && <div><dt className="inline text-muted-foreground">Insurance valid until: </dt><dd className="inline">{me.insurance_expiry}</dd></div>}
      </dl>
      <CourierPhoneAlerts vapidPublicKey={vapid} />
      <section className="rounded-xl border bg-card p-4">
        <h2 className="mb-3 font-medium">My details</h2>
        <ActionForm action={updateMyDetails} submitLabel="Save" className="space-y-3">
          <Field label="Phone"><input name="phone" inputMode="tel" required defaultValue={local} placeholder="0911223344" className={fieldClass} /></Field>

        </ActionForm>
      </section>
      <section id="bank" className="rounded-xl border bg-card p-4" data-testid="my-bank">
        <h2 className="mb-1 font-medium">Bank account for payments</h2>
        {bank ? <LockedBank bank={bank} testId="bank-locked" /> : (
          <>
            <p className="mb-3 text-sm text-muted-foreground">Not set yet — add it so the office can pay you. Once saved it is locked; a later change is a request to the office.</p>
            <ActionForm action={saveMyBank} submitLabel="Save bank account" locked={false} resetOnSuccess className="space-y-3">
              <Field label="Bank"><input name="bank_name" required maxLength={80} placeholder="e.g. Commercial Bank of Ethiopia" className={fieldClass} /></Field>
              <Field label="Account name"><input name="account_holder" required maxLength={120} className={fieldClass} /></Field>
              <Field label="Account number"><input name="account_number" required maxLength={34} inputMode="numeric" autoComplete="off" className={fieldClass} /></Field>
            </ActionForm>
          </>
        )}
      </section>
      <Link href="/courier/requests" className="flex items-center gap-2 rounded-xl border bg-card p-4 text-sm hover:bg-muted/40" data-testid="requests-link">
        <MessageSquare className="size-4 text-muted-foreground" aria-hidden /> Help &amp; tickets (questions, bank change)
        {(unread ?? 0) > 0 && <span className="ml-auto rounded-full bg-destructive px-2 py-0.5 text-xs font-semibold text-white" data-testid="tickets-unread">{unread} new</span>}
      </Link>
      <Link href="/courier/terms" className="flex items-center gap-2 rounded-xl border bg-card p-4 text-sm hover:bg-muted/40" data-testid="terms-link">
        <FileText className="size-4 text-muted-foreground" aria-hidden /> Terms &amp; Agreement
      </Link>
      <Link href="/admin/password" className="flex items-center gap-2 rounded-xl border bg-card p-4 text-sm hover:bg-muted/40">
        <KeyRound className="size-4 text-muted-foreground" aria-hidden /> Change password
      </Link>
      <p className="text-xs text-muted-foreground">Name, email, vehicle or documents wrong? Send a request to the office.</p>
    </div>
  );
}
