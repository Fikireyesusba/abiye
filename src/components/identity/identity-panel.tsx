import { BadgeCheck, Clock, ShieldAlert } from "lucide-react";
import { formatDate } from "@/lib/datetime";
import type { MyIdentity } from "@/lib/identity/state";
import { IdentityForm, type IdentityFormText } from "./identity-form";

export type IdentityPanelText = {
  intro: string; due: string; blocked: string; pendingTitle: string; pendingText: string; rejectedTitle: string; reason: string;
  verifiedTitle: string; verifiedText: string; form: IdentityFormText;
};

/** The verification screen: status (verified with the profile photo / waiting / rejected with the reason) and the form. */
export function IdentityPanel({ me, photoUrl, text, locale }: { me: MyIdentity; photoUrl: string | null; text: IdentityPanelText; locale: "en" | "am" }) {
  if (me.status === "verified") {
    return (
      <div className="rounded-xl border bg-card p-6 text-center" data-testid="identity-verified">
        {photoUrl
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={photoUrl} alt="" className="mx-auto mb-3 size-28 rounded-full object-cover" data-testid="identity-photo" />
          : <BadgeCheck className="mx-auto mb-3 size-12 text-success" aria-hidden />}
        <p className="font-semibold">{text.verifiedTitle}</p>
        <p className="mt-1 text-sm text-muted-foreground">{text.verifiedText}</p>
      </div>
    );
  }
  if (me.status === "pending") {
    return (
      <div className="rounded-xl border bg-card p-6 text-center" data-testid="identity-pending">
        <Clock className="mx-auto mb-3 size-12 text-primary" aria-hidden />
        <p className="font-semibold">{text.pendingTitle}</p>
        <p className="mt-1 text-sm text-muted-foreground">{text.pendingText}</p>
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{text.intro}</p>
      {me.status === "rejected" && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm" data-testid="identity-rejected">
          <p className="font-medium">{text.rejectedTitle}</p>
          {me.review_note && <p className="mt-1">{text.reason} {me.review_note}</p>}
        </div>
      )}
      {me.blocked ? (
        <p className="flex items-start gap-2 rounded-lg bg-warning/10 p-3 text-sm" data-testid="identity-blocked"><ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden /> {text.blocked}</p>
      ) : me.due_at ? (
        <p className="rounded-lg bg-muted/50 p-3 text-sm" data-testid="identity-due">{text.due.replace("{date}", formatDate(me.due_at, locale))}</p>
      ) : null}
      <div className="rounded-xl border bg-card p-4"><IdentityForm text={text.form} /></div>
    </div>
  );
}
