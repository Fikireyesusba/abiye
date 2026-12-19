import { BadgeCheck, Clock, ShieldAlert } from "lucide-react";
import { formatDate } from "@/lib/datetime";
import type { MyIdentity, PartStatus } from "@/lib/identity/state";
import { DocumentForm, SelfieForm, type IdentityFormText } from "./identity-form";

export type IdentityPanelText = {
  intro: string; due: string; blocked: string; pendingTitle: string; pendingText: string; rejectedTitle: string; reason: string;
  verifiedTitle: string; verifiedText: string;
  selfieSent: string; docSent: string; selfieOk: string; docOk: string; selfieRejected: string; docRejected: string;
  form: IdentityFormText;
};

/** One step (selfie or ID document): approved / waiting / rejected with the reason and the form again / the form. */
function Part({ id, title, status, note, sent, ok, rejected, reason, children }: {
  id: "selfie" | "doc"; title: string; status: PartStatus; note: string | null | undefined; sent: string; ok: string; rejected: string; reason: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-3 rounded-xl border bg-card p-4" data-testid={`identity-${id}-part`} data-status={status}>
      <h2 className="font-semibold">{title}</h2>
      {status === "approved" ? (
        <p className="flex items-center gap-2 text-sm text-success" data-testid={`identity-${id}-approved`}><BadgeCheck className="size-5" aria-hidden /> {ok}</p>
      ) : status === "pending" ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground" data-testid={`identity-${id}-pending`}><Clock className="size-5 text-primary" aria-hidden /> {sent}</p>
      ) : (
        <>
          {status === "rejected" && (
            <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm" data-testid={`identity-${id}-rejected`}>
              <p className="font-medium">{rejected}</p>
              {note && <p className="mt-1">{reason} {note}</p>}
            </div>
          )}
          {children}
        </>
      )}
    </section>
  );
}

/**
 * The verification screen: verified (profile photo), or the two steps — selfie and ID document — each sent and reviewed
 * on its own, with its own status.
 */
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
  const selfie = me.selfie_status ?? (me.status === "pending" ? "pending" : me.status === "rejected" ? "rejected" : "none");
  const doc = me.document_status ?? selfie;
  const waiting = selfie !== "none" && selfie !== "rejected" && doc !== "none" && doc !== "rejected";
  return (
    <div className="space-y-4">
      {waiting ? (
        <div className="rounded-xl border bg-card p-4 text-center" data-testid="identity-pending">
          <Clock className="mx-auto mb-2 size-10 text-primary" aria-hidden />
          <p className="font-semibold">{text.pendingTitle}</p>
          <p className="mt-1 text-sm text-muted-foreground">{text.pendingText}</p>
        </div>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">{text.intro}</p>
          {me.blocked ? (
            <p className="flex items-start gap-2 rounded-lg bg-warning/10 p-3 text-sm" data-testid="identity-blocked"><ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden /> {text.blocked}</p>
          ) : me.due_at ? (
            <p className="rounded-lg bg-muted/50 p-3 text-sm" data-testid="identity-due">{text.due.replace("{date}", formatDate(me.due_at, locale))}</p>
          ) : null}
        </>
      )}
      <Part id="selfie" title={text.form.step1} status={selfie} note={me.selfie_note ?? me.review_note} sent={text.selfieSent} ok={text.selfieOk}
        rejected={text.selfieRejected} reason={text.reason}>
        <SelfieForm text={text.form} />
      </Part>
      <Part id="doc" title={text.form.step2} status={doc} note={me.document_note ?? me.review_note} sent={text.docSent} ok={text.docOk}
        rejected={text.docRejected} reason={text.reason}>
        <DocumentForm text={text.form} />
      </Part>
    </div>
  );
}
