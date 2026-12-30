"use client";
import { useActionState, useState } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { deleteMyAccount, type DeleteAccountState } from "@/lib/account/delete-account-actions";

const TEXT = {
  en: {
    title: "Delete account", open: "Delete my account",
    intro: "Your name, phone, email, addresses, photos and ID documents are removed and you cannot sign in again. Order, payment and earnings records stay for our accounts, without your details. This cannot be undone.",
    first: "Before you can delete your account:", password: "Your password", understand: "I understand that my account is deleted for good",
    confirm: "Delete my account for good", confirmAsk: "Delete your account now? This cannot be undone.", cancel: "Cancel",
    blockers: {
      open_orders: "Finish or cancel your open orders.", wallet_balance: "Use up your wallet balance or ask us to pay it back.",
      active_delivery: "Finish the deliveries you are carrying.", unpaid_earnings: "Wait until your earnings are paid out.",
      shop_owner: "You own a shop: contact us to close the shop first.", staff: "Staff accounts are closed by HR.",
    } as Record<string, string>,
    errors: {
      password: "Wrong password.", understand: "Tick the box to confirm.", rateLimited: "Too many tries. Please wait a while.",
      failed: "The account could not be deleted. Try again or contact us.", signedOut: "Please sign in again.", blocked: "Your account cannot be deleted yet.",
    } as Record<string, string>,
  },
  am: {
    title: "መለያ ሰርዝ", open: "መለያዬን ሰርዝ",
    intro: "ስምዎ፣ ስልክዎ፣ ኢሜይልዎ፣ አድራሻዎችዎ፣ ፎቶዎችዎ እና መታወቂያዎችዎ ይሰረዛሉ፤ ዳግም መግባት አይችሉም። የትዕዛዝ፣ የክፍያ እና የገቢ መዝገቦች ያለ እርስዎ መረጃ ለሂሳብ ይቀመጣሉ። ይህ መመለስ አይቻልም።",
    first: "መለያዎን ከመሰረዝዎ በፊት፡", password: "የይለፍ ቃልዎ", understand: "መለያዬ ለዘለቄታው እንደሚሰረዝ ተረድቻለሁ",
    confirm: "መለያዬን ለዘለቄታው ሰርዝ", confirmAsk: "መለያዎን አሁን ይሰርዙ? ይህ መመለስ አይቻልም።", cancel: "ተው",
    blockers: {
      open_orders: "ክፍት ትዕዛዞችዎን ያጠናቅቁ ወይም ይሰርዙ።", wallet_balance: "የዋሌት ቀሪ ሂሳብዎን ይጠቀሙ ወይም እንድንመልስልዎ ይጠይቁን።",
      active_delivery: "የያዟቸውን ማድረሻዎች ያጠናቅቁ።", unpaid_earnings: "ገቢዎ እስኪከፈል ይጠብቁ።",
      shop_owner: "የሱቅ ባለቤት ነዎት፡ መጀመሪያ ሱቁን ለመዝጋት ያግኙን።", staff: "የሰራተኛ መለያዎች በሰው ሃብት ይዘጋሉ።",
    } as Record<string, string>,
    errors: {
      password: "የተሳሳተ የይለፍ ቃል።", understand: "ለማረጋገጥ ሳጥኑን ይምረጡ።", rateLimited: "በጣም ብዙ ሙከራዎች። እባክዎ ትንሽ ይጠብቁ።",
      failed: "መለያው ሊሰረዝ አልቻለም። እንደገና ይሞክሩ ወይም ያግኙን።", signedOut: "እባክዎ እንደገና ይግቡ።", blocked: "መለያዎ ገና ሊሰረዝ አይችልም።",
    } as Record<string, string>,
  },
};

/** 0193: "Delete account" at the bottom of Settings (shop, Courier and Business apps). */
export function DeleteAccountPanel({ blockers: initial, locale }: { blockers: string[]; locale: "en" | "am" }) {
  const L = TEXT[locale];
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState<DeleteAccountState, FormData>(deleteMyAccount, {});
  const blockers = state.blockers?.length ? state.blockers : initial;
  return (
    <section className="space-y-3 rounded-2xl border border-destructive/30 bg-card p-4" data-testid="delete-account">
      <h2 className="flex items-center gap-2 font-semibold text-destructive"><Trash2 className="size-4" aria-hidden /> {L.title}</h2>
      {!open ? (
        <Button type="button" variant="outline" className="w-full border-destructive/40 text-destructive" onClick={() => setOpen(true)} data-testid="delete-account-open">{L.open}</Button>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">{L.intro}</p>
          {blockers.length > 0 ? (
            <div className="rounded-lg bg-muted p-3 text-sm" data-testid="delete-account-blockers">
              <p className="font-medium">{L.first}</p>
              <ul className="mt-1 list-disc space-y-1 ps-5">
                {blockers.map((b) => <li key={b} data-blocker={b}>{L.blockers[b] ?? b}</li>)}
              </ul>
            </div>
          ) : (
            <form action={action} className="space-y-3" onSubmit={(e) => { if (!window.confirm(L.confirmAsk)) e.preventDefault(); }}>
              <label className="block space-y-1 text-sm">
                <span className="font-medium">{L.password}</span>
                <Input name="password" type="password" autoComplete="current-password" required data-testid="delete-account-password" />
              </label>
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" name="understand" className="mt-1" data-testid="delete-account-understand" />
                <span>{L.understand}</span>
              </label>
              {state.error && state.error !== "blocked" && <p role="alert" className="text-sm text-destructive" data-testid="delete-account-error">{L.errors[state.error] ?? L.errors.failed}</p>}
              <Button type="submit" variant="destructive" className="w-full" disabled={pending} data-testid="delete-account-confirm">{L.confirm}</Button>
            </form>
          )}
          <Button type="button" variant="ghost" className="w-full" onClick={() => setOpen(false)}>{L.cancel}</Button>
        </>
      )}
    </section>
  );
}
