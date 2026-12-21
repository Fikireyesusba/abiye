import type { Metadata } from "next";
import { getAppLang } from "@/lib/i18n/app-lang";
import { makeT } from "@/lib/i18n/app-text";
import { requirePermission } from "@/lib/auth/guards";
import { StartWork } from "@/components/courier/start-work";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Start work" };
const VEHICLE: Record<string, string> = { bicycle: "Bicycle", motorcycle: "Motorcycle", car: "Car", three_wheeler: "Three-wheeler", on_foot: "On foot" };

/** Going on duty: this phone's location is required (deliveries come from shops near you; no cities to choose). */
export default async function DutyPage() {
  await requirePermission("deliveries.own");
  const lang = await getAppLang();
  const t = makeT(lang);
  const supabase = await createSupabaseServerClient();
  const [{ data: me }, { data: loc }] = await Promise.all([supabase.rpc("courier_me"), supabase.rpc("courier_location_me")]);
  const meRow = (me ?? {}) as { on_duty?: boolean; vehicle?: string | null; plate_number?: string | null };
  const radius = Number((loc as { radius_km?: number } | null)?.radius_km ?? 10);
  const already = !!meRow.on_duty;
  const hasVehicle = !!meRow.vehicle && meRow.vehicle !== "on_foot";
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">{t("Start work")}</h1>
      {!hasVehicle ? (
        <p className="rounded-xl border-2 border-destructive/40 bg-destructive/5 p-4 text-sm" data-testid="no-vehicle">
          {t("You need a vehicle before you can start work. Ask the office to give you one (a bicycle is enough).")}</p>
      ) : (
        <p className="text-sm" data-testid="my-vehicle">{t("Your vehicle:")} <span className="font-medium">{t(VEHICLE[meRow.vehicle ?? ""] ?? String(meRow.vehicle))}</span>{meRow.plate_number ? ` · ${meRow.plate_number}` : ""}</p>
      )}
      {hasVehicle && (
        <div className="space-y-3 rounded-xl border bg-card p-4" data-testid="duty-location">
          <p className="text-sm">{t("Abiye uses this phone's location while you work: you get deliveries from shops within {km} km of you, nearest first.", { km: radius })}</p>
          <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
            <li>{t("Location is required to work. Keep location on and the courier app open.")}</li>
            <li>{t("Changed phone? Start work on the new phone — it is tracked from then on.")}</li>
            <li>{t("Nothing is tracked when you are off duty.")}</li>
          </ul>
          <StartWork again={already} />
        </div>
      )}
    </div>
  );
}
