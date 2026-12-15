"use client";
import { useState } from "react";
import { ActionForm } from "@/components/admin/action-form";
import { fieldClass } from "@/components/admin/ui";
import { moveTicket } from "@/lib/admin/support-actions";
import { isEscalation, QUEUE_LEVELS, QUEUE_NAME as LEVEL_NAME } from "@/lib/tickets/queues";

/**
 * Move a ticket to another queue. Escalating (to a higher level) uses the escalation template:
 * troubleshooting already done + what is expected from the next level (why escalate) + optional steps / impact.
 * Moving back down, or to / from HR and Finance, only needs a short note.
 */
export function MoveTicketForm({ ticketId, level }: { ticketId: string; level: number }) {
  const [to, setTo] = useState(level < 3 ? level + 1 : level === 3 ? 2 : 1);
  const up = isEscalation(level, to);
  return (
    <div data-testid="move-ticket">
      <ActionForm action={moveTicket} hidden={{ ticketId, from: String(level) }} submitLabel={up ? "Escalate ticket" : "Move ticket"} locked={false} className="space-y-3">
        <label className="block text-sm">To
          <select name="level" required value={to} onChange={(e) => setTo(Number(e.target.value))} className={`${fieldClass} mt-1 block w-auto`} data-testid="move-level">
            {QUEUE_LEVELS.filter((l) => l !== level).map((l) => <option key={l} value={l}>{isEscalation(level, l) ? "Escalate to " : l > 3 || level > 3 ? "Transfer to " : "Back to "}{LEVEL_NAME[l]}</option>)}
          </select>
        </label>
        {up ? (
          <div className="space-y-3" data-testid="escalation-template">
            <label className="block text-sm">Troubleshooting already done
              <textarea name="done" required minLength={10} maxLength={400} rows={3} placeholder="What you checked and tried (e.g. order status, payment, asked to re-install, tried on another phone)" className={`${fieldClass} mt-1`} data-testid="esc-done" />
            </label>
            <label className="block text-sm">What is expected from {to === 2 ? "Engineering" : "Super Admin"} — why escalate
              <textarea name="expected" required minLength={10} maxLength={400} rows={3} placeholder={to === 2 ? "e.g. fix the bug, correct the data, check the server logs" : "e.g. approve a refund, decide on an exception"} className={`${fieldClass} mt-1`} data-testid="esc-expected" />
            </label>
            <label className="block text-sm">Steps to reproduce / who is affected (optional)
              <input name="steps" maxLength={150} className={`${fieldClass} mt-1`} data-testid="esc-steps" />
            </label>
          </div>
        ) : (
          <label className="block text-sm">Why (staff only)
            <textarea name="note" required minLength={3} maxLength={1000} rows={2} placeholder={to > 3 ? "What HR / Finance should do and why" : "What was done and why it goes back"} className={`${fieldClass} mt-1`} data-testid="move-note" />
          </label>
        )}
      </ActionForm>
    </div>
  );
}
