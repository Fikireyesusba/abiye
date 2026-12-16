"use client";
import { useActionState, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Bike, CheckCircle2, Loader2, Send, Store } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { submitApplication, type ApplyState } from "@/lib/applications/actions";
import { VEHICLES, type ApplicationKind } from "@/lib/validation/application";
import { cn } from "@/lib/utils";

const selectClass = "h-10 w-full rounded-md border border-input bg-background px-3 text-sm";

/** "Sell on Abiye" / "Deliver with Abiye" application. No account needed. */
export function ApplyForm({ initialKind, kinds, cities }: { initialKind: ApplicationKind; kinds: readonly ApplicationKind[]; cities: string[] }) {
  const t = useTranslations("apply");
  const te = useTranslations("errors");
  const [state, action, pending] = useActionState<ApplyState, FormData>(submitApplication, {});
  const [kind, setKind] = useState<ApplicationKind>(kinds.includes(initialKind) ? initialKind : kinds[0]);
  const err = (f: string) => state.field === f && state.error ? <p className="text-sm text-destructive" role="alert">{te(state.error)}</p> : null;

  if (state.number) {
    return (
      <div className="space-y-3 rounded-xl border bg-card p-5" role="status" data-testid="apply-done">
        <p className="flex items-center gap-2 font-medium text-success"><CheckCircle2 className="size-5" aria-hidden /> {t("sent", { number: state.number })}</p>
        <p className="text-sm text-muted-foreground">{t("sentText")}</p>
        <Button asChild variant="outline"><Link href="/">{t("backHome")}</Link></Button>
      </div>
    );
  }
  return (
    <form action={action} className="space-y-5 rounded-xl border bg-card p-5" data-testid="apply-form">
      {kinds.length > 1 && (
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">{t("iWantTo")}</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {kinds.map((k) => {
              const Icon = k === "shop" ? Store : Bike;
              return (
                <label key={k} className={cn("flex cursor-pointer items-center gap-3 rounded-lg border p-3 text-sm", kind === k && "border-primary bg-primary/5")}>
                  <input type="radio" name="kind" value={k} checked={kind === k} onChange={() => setKind(k)} className="sr-only" />
                  <Icon className="size-5 text-primary" aria-hidden />
                  <span><span className="block font-medium">{t(`${k}Title`)}</span><span className="block text-muted-foreground">{t(`${k}Hint`)}</span></span>
                </label>
              );
            })}
          </div>
        </fieldset>
      )}
      {kinds.length === 1 && <input type="hidden" name="kind" value={kind} />}

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="fullName">{t("fullName")}</Label>
          <Input id="fullName" name="fullName" required minLength={2} maxLength={120} autoComplete="name" />
          {err("fullName")}
        </div>
        <div className="space-y-2">
          <Label htmlFor="phone">{t("phone")}</Label>
          <Input id="phone" name="phone" type="tel" required maxLength={25} autoComplete="tel" placeholder="09xx xx xx xx" />
          {err("phone")}
        </div>
        <div className="space-y-2">
          <Label htmlFor="email">{t("email")}</Label>
          <Input id="email" name="email" type="email" maxLength={254} autoComplete="email" />
          {err("email")}
        </div>
        <div className="space-y-2">
          <Label htmlFor="city">{t("city")}</Label>
          <Input id="city" name="city" required minLength={2} maxLength={60} list="apply-cities" autoComplete="address-level2" />
          <datalist id="apply-cities">{cities.map((c) => <option key={c} value={c} />)}</datalist>
          {err("city")}
        </div>
      </div>

      {kind === "shop" ? (
        <div className="space-y-4" data-testid="apply-shop">
          <div className="space-y-2">
            <Label htmlFor="businessName">{t("businessName")}</Label>
            <Input id="businessName" name="businessName" required minLength={2} maxLength={120} autoComplete="organization" />
            {err("businessName")}
          </div>
          <div className="space-y-2">
            <Label htmlFor="products">{t("products")}</Label>
            <Textarea id="products" name="products" maxLength={500} rows={3} placeholder={t("productsHint")} />
          </div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="hasLicence" className="size-4" /> {t("tradeLicence")}</label>
        </div>
      ) : (
        <div className="space-y-4" data-testid="apply-courier">
          <div className="space-y-2">
            <Label htmlFor="vehicle">{t("vehicle")}</Label>
            <select id="vehicle" name="vehicle" required defaultValue="" className={selectClass}>
              <option value="" disabled>{t("chooseVehicle")}</option>
              {VEHICLES.map((v) => <option key={v} value={v}>{t(`vehicles.${v}`)}</option>)}
            </select>
            {err("vehicle")}
          </div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="hasLicence" className="size-4" /> {t("drivingLicence")}</label>
        </div>
      )}

      <div className="space-y-2">
        <Label htmlFor="message">{t("message")}</Label>
        <Textarea id="message" name="message" maxLength={1000} rows={4} placeholder={t("messageHint")} />
      </div>
      {/* Left empty by people; bots fill it. */}
      <div aria-hidden className="absolute -left-[9999px] h-px w-px overflow-hidden">
        <label>Website <input name="website" tabIndex={-1} autoComplete="off" /></label>
      </div>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" name="consent" required className="mt-0.5 size-4" /> <span>{t("consent")}</span>
      </label>
      {err("consent")}
      {state.error && !["fullName", "phone", "email", "city", "businessName", "vehicle", "consent"].includes(state.field ?? "") && (
        <p className="text-sm text-destructive" role="alert">{te(state.error)}</p>
      )}
      <Button type="submit" disabled={pending}>
        {pending ? <Loader2 className="animate-spin" /> : <Send />} {pending ? t("sending") : t("send")}
      </Button>
    </form>
  );
}
