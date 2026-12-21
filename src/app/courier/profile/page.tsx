import type { Metadata } from "next";
import { getAppLang } from "@/lib/i18n/app-lang";
import { makeT } from "@/lib/i18n/app-text";
import { Bike, CalendarCheck, Hash, Mail, Phone, ShieldCheck, ShieldAlert, Truck } from "lucide-react";
import { ActionForm } from "@/components/admin/action-form";
import { Field, fieldClass } from "@/components/admin/ui";
import { DetailGroup, DetailRow, ProfileCard } from "@/components/app-ui/details";
import { Badge } from "@/components/ui/badge";
import { requirePermission } from "@/lib/auth/guards";
import { updateMyDetails } from "@/lib/courier/actions";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getMyIdentity, myPhotoUrl } from "@/lib/identity/state";
import { formatEthiopianPhone } from "@/lib/validation/phone";

export const metadata: Metadata = { title: "Personal details" };
const VEHICLE: Record<string, string> = { on_foot: "On foot", bicycle: "Bicycle", motorcycle: "Motorcycle", car: "Car", three_wheeler: "Three-wheeler" };

/** Courier → Personal details (from the side menu): who they are, their vehicle and documents; the phone is theirs to change. */
export default async function CourierProfilePage() {
  await requirePermission("deliveries.own");
  const lang = await getAppLang();
  const t = makeT(lang);
  const supabase = await createSupabaseServerClient();
  const [{ data }, identity] = await Promise.all([supabase.rpc("courier_me"), getMyIdentity()]);
  const me = (data ?? {}) as Record<string, string | number | null>;
  const local = typeof me.phone === "string" ? `0${me.phone.slice(4)}` : "";
  const verified = identity?.status === "verified";
  return (
    <div className="space-y-5">
      <ProfileCard name={String(me.full_name ?? "")} memberId={me.member_id ? String(me.member_id) : null} photoUrl={await myPhotoUrl(identity?.photo_path)}
        line={t("{n} deliveries completed", { n: me.total_delivered ?? 0 })} testId="courier-profile"
        badge={identity?.enabled ? <Badge variant={verified ? "success" : "warning"}>{t(verified ? "Verified" : "Not verified")}</Badge> : null} />
      <DetailGroup title={t("Contact")}>
        <DetailRow icon={Mail} label={t("Email")} value={me.email} />
        <DetailRow icon={Phone} label={t("Phone")} value={typeof me.phone === "string" ? formatEthiopianPhone(me.phone) : null} />
      </DetailGroup>
      <details className="group rounded-2xl border bg-card" data-testid="edit-phone">
        <summary className="flex min-h-12 cursor-pointer list-none items-center px-4 text-sm font-medium text-primary">{t("Change phone number")}</summary>
        <ActionForm action={updateMyDetails} submitLabel="Save" className="space-y-3 border-t p-4">
          <Field label={t("Phone")}><input name="phone" inputMode="tel" required defaultValue={local} placeholder="0911223344" className={fieldClass} /></Field>
        </ActionForm>
      </details>
      <DetailGroup title={t("Vehicle & licence")} testId="courier-vehicle">
        <DetailRow icon={me.vehicle === "bicycle" ? Bike : Truck} label={t("Delivers by")}
          value={`${t(VEHICLE[String(me.vehicle ?? "")] ?? "not set yet")}${me.vehicle_make ? ` · ${me.vehicle_make} ${me.vehicle_model ?? ""}` : ""}`} />
        <DetailRow icon={Hash} label={t("Plate number")} value={me.plate_number} mono />
        <DetailRow icon={CalendarCheck} label={t("Driving licence valid until")} value={me.licence_expiry} />
        <DetailRow icon={CalendarCheck} label={t("Insurance valid until")} value={me.insurance_expiry} />
      </DetailGroup>
      {identity?.enabled && (
        <DetailGroup title={t("Identity")}>
          <DetailRow icon={verified ? ShieldCheck : ShieldAlert} label={t("Selfie and ID")} value={t(verified ? "Verified" : identity.status === "pending" ? "Waiting for review" : "Not verified")} />
        </DetailGroup>
      )}
    </div>
  );
}
