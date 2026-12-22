"use client";
import { useRef, useState, useTransition } from "react";
import { Loader2, Pencil } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import type { ActionResult } from "@/lib/admin/result";
import { cn } from "@/lib/utils";
import { useT } from "@/components/app-lang/app-lang";
import { useViewOnly } from "@/components/admin/view-only";

type Action = (prev: ActionResult | null, fd: FormData) => Promise<ActionResult>;

/**
 * Form bound to an admin server action. Shows the result as a toast and inline
 * message; optionally asks for confirmation for destructive actions.
 *
 * Forms that change saved information (button "Save …") are LOCKED: the values
 * are read-only until the admin clicks Edit; then Save / Cancel. Pass
 * `locked={false}` for working forms (replies, quotes) or `locked` to force it.
 */
export function ActionForm({
  action,
  children,
  submitLabel,
  confirm,
  variant = "default",
  size = "default",
  className,
  resetOnSuccess,
  hidden,
  keepSuccess,
  locked,
  intent,
  buttons,
}: {
  action: Action;
  children?: React.ReactNode;
  submitLabel: React.ReactNode;
  confirm?: string;
  variant?: "default" | "outline" | "destructive" | "secondary" | "accent";
  size?: "default" | "sm";
  className?: string;
  resetOnSuccess?: boolean;
  hidden?: Record<string, string>;
  /** Keep the success message on screen (e.g. a one-time temporary password). */
  keepSuccess?: boolean;
  /** Read-only until "Edit" is clicked. Default: on when the button label starts with "Save". */
  locked?: boolean;
  /** Sent as `intent` with the main button. */
  intent?: string;
  /** More buttons that send the same form with their own `intent` (e.g. Save draft / Publish / Discard draft).
   *  `locked: true` shows the button next to "Edit" while the form is read-only (its fields are then not sent). */
  buttons?: { label: string; intent: string; variant?: "default" | "outline" | "destructive" | "secondary" | "accent" | "ghost"; confirm?: string; locked?: boolean; testId?: string }[];
}) {
  const lockable = locked ?? (typeof submitLabel === "string" && /^Save\b/.test(submitLabel));
  // Courier / Business app in Amharic: English labels and messages are translated here (English elsewhere).
  const t = useT();
  const label = typeof submitLabel === "string" ? t(submitLabel) : submitLabel;
  const [editing, setEditing] = useState(false);
  // View only (0142): the form shows its values but cannot be sent.
  const viewOnly = useViewOnly();
  const isLocked = viewOnly || (lockable && !editing);
  const [state, setState] = useState<ActionResult | null>(null);
  const [pending, startTransition] = useTransition();
  const ref = useRef<HTMLFormElement>(null);

  // The toast is raised from the submit handler (not an effect) so it still shows
  // when a successful action removes this form from the page (e.g. a verified
  // payment leaving the "to verify" list).
  const run = (fd: FormData) =>
    startTransition(async () => {
      const res = await action(state, fd);
      if (!res) return; // the action redirected
      if (res.ok) {
        toast.success(t(res.message ?? "Saved"));
        if (resetOnSuccess) ref.current?.reset();
        setEditing(false);
      } else toast.error(t(res.error));
      setState(res);
    });

  return (
    <form
      ref={ref}
      className={cn("space-y-3", className)}
      // Submitted manually (not via the `action` prop) so React does NOT reset the
      // form afterwards: on a validation error the admin keeps everything typed.
      onSubmit={(e) => {
        e.preventDefault();
        if (isLocked) return;
        const by = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
        const ask = by?.dataset.confirm ?? confirm;
        if (ask && !window.confirm(t(ask))) return;
        run(new FormData(e.currentTarget, by));
      }}
    >
      {hidden && Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      {lockable || viewOnly ? (
        <fieldset disabled={isLocked} data-locked={isLocked ? "true" : undefined}
          className="contents [&_:is(input,select,textarea):disabled]:cursor-default [&_:is(input,select,textarea):disabled]:bg-muted/40 [&_:is(input,select,textarea):disabled]:opacity-100 [&_:is(input,select,textarea):disabled]:text-foreground">
          {children}
        </fieldset>
      ) : children}
      {state && !state.ok && <p role="alert" className="text-sm text-destructive">{t(state.error)}</p>}
      {keepSuccess && state?.ok && state.message && (
        <p role="status" className="rounded-md bg-success/10 p-3 text-sm break-words whitespace-pre-line text-foreground">{t(state.message)}</p>
      )}
      {viewOnly ? (
        <p className="text-xs text-muted-foreground" data-testid="view-only-form">{t("View only")}</p>
      ) : isLocked ? (
        // Separate keys: React must not reuse the Edit button as the submit button (one click would unlock AND send).
        <div key="locked" className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size={size} onClick={() => setEditing(true)} data-testid="edit-unlock">
            <Pencil /> {t("Edit")}
          </Button>
          {buttons?.filter((b) => b.locked).map((b) => (
            <Button key={b.intent} type="button" variant={b.variant ?? "outline"} size={size} disabled={pending} data-testid={b.testId}
              onClick={() => {
                if (b.confirm && !window.confirm(t(b.confirm))) return;
                const fd = new FormData(ref.current ?? undefined);
                fd.set("intent", b.intent);
                run(fd);
              }}>
              {t(b.label)}
            </Button>
          ))}
        </div>
      ) : (
        <div key="editing" className="flex flex-wrap gap-2">
          <Button type="submit" variant={variant} size={size} disabled={pending} name={intent ? "intent" : undefined} value={intent}>
            {pending && <Loader2 className="animate-spin" />} {label}
          </Button>
          {buttons?.filter((b) => !b.locked).map((b) => (
            <Button key={b.intent} type="submit" name="intent" value={b.intent} variant={b.variant ?? "outline"} size={size} disabled={pending}
              data-confirm={b.confirm} data-testid={b.testId}>
              {t(b.label)}
            </Button>
          ))}
          {lockable && (
            <Button type="button" variant="ghost" size={size} disabled={pending} onClick={() => { ref.current?.reset(); setState(null); setEditing(false); }}>
              {t("Cancel")}
            </Button>
          )}
        </div>
      )}
    </form>
  );
}
