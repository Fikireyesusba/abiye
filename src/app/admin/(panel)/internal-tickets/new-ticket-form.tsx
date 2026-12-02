"use client";
import { useState } from "react";
import { ActionForm } from "@/components/admin/action-form";
import { fieldClass } from "@/components/admin/ui";
import { createInternalTicket } from "@/lib/admin/internal-ticket-actions";
import {
  APPROVAL_CATEGORIES, CATEGORY_LABEL, ENGINEERING_CATEGORIES, KIND_HINT, KIND_LABEL, PRIORITIES, PRIORITY_LABEL, TICKET_KINDS, type TicketKind,
} from "@/lib/admin/internal-tickets";
import { cn } from "@/lib/utils";

export function NewTicketForm({ permissions, initialKind = "engineering" }: { permissions: { key: string; label: string }[]; initialKind?: TicketKind }) {
  const [kind, setKind] = useState<TicketKind>(initialKind);
  const categories = kind === "engineering" ? ENGINEERING_CATEGORIES : kind === "approval" ? APPROVAL_CATEGORIES : [];
  return (
    <ActionForm action={createInternalTicket} submitLabel="Send request" className="max-w-2xl space-y-4">
      <fieldset>
        <legend className="mb-2 text-sm font-medium">What do you need?</legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {TICKET_KINDS.map((k) => (
            <label key={k} className={cn("cursor-pointer rounded-lg border p-3 text-sm", kind === k ? "border-primary bg-primary/5" : "hover:bg-muted/50")}>
              <input type="radio" name="kind" value={k} checked={kind === k} onChange={() => setKind(k)} className="sr-only" data-testid={`kind-${k}`} />
              <span className="block font-medium">{KIND_LABEL[k]}</span>
              <span className="mt-1 block text-xs text-muted-foreground">{KIND_HINT[k]}</span>
            </label>
          ))}
        </div>
      </fieldset>
      {kind === "access" ? (
        <label className="block text-sm">Access you need
          <select name="permission" required defaultValue="" className={`${fieldClass} mt-1 block`} data-testid="ticket-permission">
            <option value="" disabled>Choose…</option>
            {permissions.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
          </select>
          {permissions.length === 0 && <span className="mt-1 block text-xs text-muted-foreground">You already have every access that can be requested.</span>}
        </label>
      ) : (
        <label className="block text-sm">About
          <select key={kind} name="category" required defaultValue={categories[0]} className={`${fieldClass} mt-1 block`} data-testid="ticket-category">
            {categories.map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}
          </select>
        </label>
      )}
      <label className="block text-sm">Priority
        <select name="priority" defaultValue="normal" className={`${fieldClass} mt-1 block w-auto`}>
          {PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
        </select>
      </label>
      <label className="block text-sm">Title
        <input name="title" required minLength={3} maxLength={120} className={`${fieldClass} mt-1 block`} data-testid="ticket-title"
          placeholder={kind === "engineering" ? "e.g. Receipt upload does not work on my phone" : kind === "access" ? "e.g. I need to verify payments on Saturdays" : "e.g. Buy 2 toner cartridges"} />
      </label>
      <label className="block text-sm">Details
        <textarea name="body" required minLength={3} maxLength={4000} rows={6} className={`${fieldClass} mt-1 h-auto py-2`} data-testid="ticket-body"
          placeholder={kind === "engineering" ? "What happened, where (page / order number), what you expected. Steps to repeat it help a lot." : "Why you need it, amounts, dates…"} />
      </label>
    </ActionForm>
  );
}
