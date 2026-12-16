import { ActionForm } from "@/components/admin/action-form";
import { Field, fieldClass } from "@/components/admin/ui";
import { saveShopLegal } from "@/lib/admin/shop-legal-actions";

const local = (p: string | null | undefined) => (p ? `0${p.slice(4)}` : "");

export interface ShopLegal {
  trade_name?: string | null; business_licence_number?: string | null; licence_issued_on?: string | null; licence_expiry?: string | null;
  tin_number?: string | null; owner_full_name?: string | null; owner_phone?: string | null; owner_id_type?: string | null; owner_id_number?: string | null;
  owner_id_expiry?: string | null; owner_date_of_birth?: string | null; owner_address?: string | null; notes?: string | null;
  start_date?: string | null; end_date?: string | null; end_reason?: string | null;
}

/** Partner shop: business licence + the owner's personal details. Expiry dates open an HR ticket 30 days before. */
export function ShopLegalForm({ shopId, legal }: { shopId: string; legal: ShopLegal | null }) {
  const v = legal ?? {};
  return (
    <div data-testid="shop-legal-form"><ActionForm action={saveShopLegal} hidden={{ shopId }} submitLabel="Save licence & owner details" className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Registered (trade) name"><input name="trade_name" maxLength={120} defaultValue={v.trade_name ?? ""} className={fieldClass} /></Field>
        <Field label="Business licence number"><input name="business_licence_number" maxLength={40} defaultValue={v.business_licence_number ?? ""} className={`${fieldClass} font-mono uppercase`} data-testid="licence-number" /></Field>
        <Field label="Licence issued"><input name="licence_issued_on" type="date" defaultValue={v.licence_issued_on ?? ""} className={fieldClass} /></Field>
        <Field label="Licence expires" hint="HR gets a ticket 30 days before."><input name="licence_expiry" type="date" defaultValue={v.licence_expiry ?? ""} className={fieldClass} data-testid="licence-expiry" /></Field>
        <Field label="TIN"><input name="tin_number" inputMode="numeric" maxLength={15} defaultValue={v.tin_number ?? ""} className={`${fieldClass} font-mono`} /></Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Partner since (start date)"><input name="start_date" type="date" defaultValue={v.start_date ?? ""} className={fieldClass} data-testid="shop-start" /></Field>
        <Field label="End date (partnership ended)" hint="Leave empty while the shop works with Abiye."><input name="end_date" type="date" defaultValue={v.end_date ?? ""} className={fieldClass} data-testid="shop-end" /></Field>
        <Field label="Reason for ending"><input name="end_reason" maxLength={300} defaultValue={v.end_reason ?? ""} className={fieldClass} /></Field>
      </div>
      <p className="text-sm font-medium">Owner</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Full name"><input name="owner_full_name" maxLength={120} defaultValue={v.owner_full_name ?? ""} className={fieldClass} /></Field>
        <Field label="Phone"><input name="owner_phone" inputMode="tel" defaultValue={local(v.owner_phone)} placeholder="0911223344" className={fieldClass} /></Field>
        <Field label="ID type"><select name="owner_id_type" defaultValue={v.owner_id_type ?? ""} className={fieldClass}><option value="">—</option><option value="fayda">Fayda (national ID)</option><option value="passport">Passport</option></select></Field>
        <Field label="ID number"><input name="owner_id_number" maxLength={16} defaultValue={v.owner_id_number ?? ""} className={`${fieldClass} font-mono uppercase`} /></Field>
        <Field label="ID expires" hint="HR gets a ticket 30 days before."><input name="owner_id_expiry" type="date" defaultValue={v.owner_id_expiry ?? ""} className={fieldClass} /></Field>
        <Field label="Date of birth"><input name="owner_date_of_birth" type="date" defaultValue={v.owner_date_of_birth ?? ""} className={fieldClass} /></Field>
        <Field label="Address" className="sm:col-span-2"><input name="owner_address" maxLength={300} defaultValue={v.owner_address ?? ""} className={fieldClass} /></Field>
      </div>
      <Field label="Notes"><textarea name="notes" rows={2} maxLength={1000} defaultValue={v.notes ?? ""} className={fieldClass} /></Field>
    </ActionForm></div>
  );
}
