"use client";
import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { CreditCard, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { startOnlinePayment } from "@/lib/payments/online/actions";

/** "Pay online" — shown only when online payment is switched on and its provider is connected. */
export function OnlinePay({ orderId, providerLabel }: { orderId: string; providerLabel: string }) {
  const t = useTranslations("order");
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="space-y-2 rounded-xl border-2 border-primary/40 bg-primary/5 p-4" data-testid="online-pay">
      <p className="font-semibold">{t("payOnlineTitle")}</p>
      <p className="text-sm text-muted-foreground">{t("payOnlineHint", { provider: providerLabel })}</p>
      <Button
        type="button" disabled={pending} data-testid="online-pay-button"
        onClick={() => start(async () => {
          setError(null);
          const r = await startOnlinePayment(orderId);
          if (r.ok) window.location.assign(r.checkoutUrl);
          else setError(r.error === "login" ? t("payOnlineLogin") : r.error === "rate" ? t("payOnlineRate") : t("payOnlineError"));
        })}
      >
        {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <CreditCard className="size-4" aria-hidden />}
        {t("payOnline")}
      </Button>
      {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
      <p className="text-xs text-muted-foreground">{t("orBank")}</p>
    </div>
  );
}
