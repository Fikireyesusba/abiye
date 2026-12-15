"use client";
import { useActionState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { saveCustomerIdentity } from "@/lib/account/identity-actions";

export interface CustomerIdentity { id_type?: string; id_number?: string; id_expiry?: string | null; date_of_birth?: string | null }

/** Optional customer ID (Fayda / passport). */
export function IdentityForm({ identity }: { identity: CustomerIdentity | null }) {
  const t = useTranslations("profile");
  const [state, action, pending] = useActionState(saveCustomerIdentity, null);
  return (
    <form action={action} className="space-y-4" data-testid="identity-form">
      <label className="block text-sm font-medium">{t("idType")}
        <select name="id_type" defaultValue={identity?.id_type ?? "fayda"} className="mt-1 block h-10 w-full rounded-md border bg-background px-3">
          <option value="fayda">{t("fayda")}</option><option value="passport">{t("passport")}</option>
        </select>
      </label>
      <label className="block text-sm font-medium">{t("idNumber")}
        <Input name="id_number" maxLength={16} defaultValue={identity?.id_number ?? ""} className="mt-1 font-mono uppercase" />
        <span className="mt-1 block text-xs font-normal text-muted-foreground">{t("removeHint")}</span>
      </label>
      <label className="block text-sm font-medium">{t("idExpiry")}<Input name="id_expiry" type="date" defaultValue={identity?.id_expiry ?? ""} className="mt-1" /></label>
      <label className="block text-sm font-medium">{t("dateOfBirth")}<Input name="date_of_birth" type="date" defaultValue={identity?.date_of_birth ?? ""} className="mt-1" /></label>
      {state?.error && <p role="alert" className="text-sm text-destructive">{t(state.error === "unexpected" ? "off" : state.error)}</p>}
      {state?.ok && <p role="status" className="text-sm text-success">{t("saved")}</p>}
      <Button type="submit" disabled={pending}>{t("save")}</Button>
    </form>
  );
}
