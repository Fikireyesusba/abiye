"use client";
import { useState } from "react";
import { ActionForm } from "@/components/admin/action-form";
import { fieldClass } from "@/components/admin/ui";
import { createInternalTicket } from "@/lib/admin/internal-ticket-actions";
import {
  APPROVAL_CATEGORIES, CATEGORY_LABEL, ENGINEERING_CATEGORIES, KIND_HINT, KIND_LABEL, PRIORITIES, PRIORITY_CHOICE, TICKET_KINDS, type TicketKind,
} from "@/lib/admin/internal-tickets";
import { cn } from "@/lib/utils";

export type TicketTemplate = { id: number; kind: string; name: string; category: string; labels: string[]; body_hint: string | null };
type Person = { id: string; full_name: string; user_id: string | null };
/** Who phoned in (Operations): prefilled from the order page. */
export type CallerPrefill = { kind?: "customer" | "courier" | "shop"; userId?: string; orderNumber?: string };

/**
 * New internal request from a template (Engineering keeps the templates and their labels up to date).
 * Access requests: only for a member of your own team (you are their manager) — the permission goes to them.
 */
export function NewTicketForm({ permissions, templates, team, initialKind = "engineering", caller }: {
  permissions: { key: string; label: string }[]; templates: TicketTemplate[]; team: Person[]; initialKind?: TicketKind; caller?: CallerPrefill;
}) {
  const [hasCaller, setHasCaller] = useState(!!caller?.kind);
  const kinds = TICKET_KINDS.filter((k) => k !== "access" || team.length > 0);
  const [kind, setKind] = useState<TicketKind>(kinds.includes(initialKind) ? initialKind : "engineering");
  const forKind = templates.filter((t) => t.kind === kind);
  const [tplId, setTplId] = useState<number | null>(forKind[0]?.id ?? null);
  const tpl = forKind.find((t) => t.id === tplId) ?? null;
  const categories = kind === "engineering" ? ENGINEERING_CATEGORIES : kind === "approval" ? APPROVAL_CATEGORIES : [];
  const pick = (k: TicketKind) => { setKind(k); setTplId(templates.find((t) => t.kind === k)?.id ?? null); };
  return (
    <ActionForm action={createInternalTicket} submitLabel="Send request" className="max-w-2xl space-y-4">
      <fieldset>
        <legend className="mb-2 text-sm font-medium">What do you need?</legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {kinds.map((k) => (
            <label key={k} className={cn("cursor-pointer rounded-lg border p-3 text-sm", kind === k ? "border-primary bg-primary/5" : "hover:bg-muted/50")}>
              <input type="radio" name="kind" value={k} checked={kind === k} onChange={() => pick(k)} className="sr-only" data-testid={`kind-${k}`} />
              <span className="block font-medium">{KIND_LABEL[k]}</span>
              <span className="mt-1 block text-xs text-muted-foreground">{k === "access" ? "For a member of your team: once the Super Admin approves, they get it straight away." : KIND_HINT[k]}</span>
            </label>
          ))}
        </div>
        {team.length === 0 && <p className="mt-2 text-xs text-muted-foreground">Access requests are made by a person&apos;s manager.</p>}
      </fieldset>
      {forKind.length > 0 && (
        <label className="block text-sm">Template
          <select key={kind} name="templateId" value={tplId ?? ""} onChange={(e) => setTplId(e.target.value ? Number(e.target.value) : null)} className={`${fieldClass} mt-1 block`} data-testid="ticket-template">
            {forKind.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            <option value="">No template</option>
          </select>
        </label>
      )}
      <label className="block text-sm">{kind === "access" ? "For (team member)" : "For"}
        <select key={`for-${kind}`} name="for" required={kind === "access"} defaultValue={kind === "access" ? "" : "me"} className={`${fieldClass} mt-1 block`} data-testid="ticket-for">
          {kind === "access" ? <option value="" disabled>Choose a team member…</option> : <option value="me">Myself</option>}
          {team.map((p) => <option key={p.id} value={p.id}>{p.full_name}{p.user_id ? ` · ${p.user_id}` : ""}</option>)}
        </select>
      </label>
      {kind === "access" ? (
        <label className="block text-sm">Access they need
          <select name="permission" required defaultValue="" className={`${fieldClass} mt-1 block`} data-testid="ticket-permission">
            <option value="" disabled>Choose…</option>
            {permissions.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
          </select>
        </label>
      ) : (
        <label className="block text-sm">About
          <select key={`${kind}-${tplId}`} name="category" required defaultValue={tpl && (categories as readonly string[]).includes(tpl.category) ? tpl.category : categories[0]} className={`${fieldClass} mt-1 block`} data-testid="ticket-category">
            {categories.map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}
          </select>
        </label>
      )}
      {tpl && tpl.labels.length > 0 && (
        <fieldset className="grid gap-3 rounded-lg border p-3 sm:grid-cols-2" data-testid="ticket-labels">
          <legend className="px-1 text-xs font-medium text-muted-foreground">{tpl.name}</legend>
          {tpl.labels.map((l, i) => (
            <label key={`${tpl.id}-${i}`} className="block text-sm">{l}
              <input type="hidden" name={`label_${i}`} value={l} />
              <input name={`value_${i}`} maxLength={500} className={`${fieldClass} mt-1 block`} />
            </label>
          ))}
        </fieldset>
      )}
      {kind === "engineering" && (
        <fieldset className="space-y-3 rounded-lg border p-3" data-testid="ticket-caller">
          <label className="flex items-center gap-2 text-sm font-medium">
            <input type="checkbox" name="hasCaller" checked={hasCaller} onChange={(e) => setHasCaller(e.target.checked)} className="size-4 accent-[var(--primary)]" data-testid="caller-toggle" />
            A customer, courier or shop phoned about this
          </label>
          {hasCaller && (
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-sm">Who called
                <select name="callerKind" required defaultValue={caller?.kind ?? "customer"} className={`${fieldClass} mt-1 block`} data-testid="caller-kind">
                  <option value="customer">Customer</option>
                  <option value="courier">Courier</option>
                  <option value="shop">Shop (owner or agent)</option>
                </select>
              </label>
              <label className="block text-sm">Their User ID <span className="text-xs text-muted-foreground">(6 digits)</span>
                <input name="callerUserId" inputMode="numeric" maxLength={6} defaultValue={caller?.userId ?? ""} className={`${fieldClass} mt-1 block`} data-testid="caller-user-id" />
              </label>
              <label className="block text-sm">Phone number they called from
                <input name="callerPhone" type="tel" maxLength={20} placeholder="09… or +2519…" className={`${fieldClass} mt-1 block`} data-testid="caller-phone" />
              </label>
              <label className="block text-sm">Order number <span className="text-xs text-muted-foreground">(if about an order)</span>
                <input name="callerOrder" maxLength={30} defaultValue={caller?.orderNumber ?? ""} className={`${fieldClass} mt-1 block`} data-testid="caller-order" />
              </label>
              <p className="text-xs text-muted-foreground sm:col-span-2">Give at least one: User ID, phone or order number. We find their account; Engineering sees who called.</p>
            </div>
          )}
        </fieldset>
      )}
      <label className="block text-sm">How bad is it? <span className="text-xs text-muted-foreground">(sets P1–P4 with the topic&apos;s rule)</span>
        <select name="priority" defaultValue="normal" className={`${fieldClass} mt-1 block w-auto`} data-testid="ticket-priority">
          {PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_CHOICE[p]}</option>)}
        </select>
      </label>
      <label className="block text-sm">Title
        <input key={`t-${tplId}`} name="title" required minLength={3} maxLength={120} defaultValue={tpl?.name ?? ""} className={`${fieldClass} mt-1 block`} data-testid="ticket-title" />
      </label>
      <label className="block text-sm">Details
        <textarea key={`b-${tplId}`} name="body" required minLength={3} maxLength={4000} rows={5} className={`${fieldClass} mt-1 h-auto py-2`} data-testid="ticket-body"
          placeholder={tpl?.body_hint ?? (kind === "engineering" ? "What happened, where, what you expected." : "Why it is needed, amounts, dates…")} />
      </label>
    </ActionForm>
  );
}
