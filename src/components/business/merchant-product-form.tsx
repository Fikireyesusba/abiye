import { ActionForm } from "@/components/admin/action-form";
import { fieldClass } from "@/components/admin/ui";
import { createMerchantProduct, updateMerchantProduct } from "@/lib/business/product-actions";
import { getAppLang } from "@/lib/i18n/app-lang";
import { makeT } from "@/lib/i18n/app-text";
import { AUDIENCES, AUDIENCE_LABEL } from "@/lib/catalog/audience";

export type MerchantCategory = { id: string; name_en: string; department: string; parent_id: string | null; dept?: { name_en: string; sells_products: boolean } | null };
export type MerchantProductValues = { id?: string; name_en?: string; name_am?: string; description_en?: string; description_am?: string;
  brand?: string | null; audience?: string | null; category_id?: string; price_etb?: number | string; sale_price_etb?: number | string | null };


/** Product details in the Business app. A new product goes to Abiye for approval; a live product's change waits for approval. */
export async function MerchantProductForm({ values = {}, categories, live = false }: { values?: MerchantProductValues; categories: MerchantCategory[]; live?: boolean }) {
  const t = makeT(await getAppLang());
  const isNew = !values.id;
  const parents = new Map(categories.filter((c) => !c.parent_id).map((c) => [c.id, c.name_en]));
  const label = (c: MerchantCategory) => `${c.dept?.name_en ?? c.department} › ${c.parent_id ? `${parents.get(c.parent_id) ?? ""} › ` : ""}${c.name_en}`;
  const sorted = categories.filter((c) => c.dept?.sells_products !== false).sort((a, b) => label(a).localeCompare(label(b)));
  const field = (name: keyof MerchantProductValues, text: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className="block space-y-1 text-sm">
      <span className="font-medium">{t(text)}</span>
      <input name={name} defaultValue={values[name] === null || values[name] === undefined ? "" : String(values[name])} className={fieldClass} {...props} />
    </label>
  );
  return (
    <ActionForm action={isNew ? createMerchantProduct : updateMerchantProduct} hidden={values.id ? { productId: values.id } : undefined}
      submitLabel={isNew ? "Send for approval" : live ? "Send change for approval" : "Save and send for approval"} locked={false} className="space-y-3">
      {field("name_en", "Product name (English)", { required: true, minLength: 2, maxLength: 160 })}
      {field("name_am", "Product name (Amharic) — optional", { maxLength: 160 })}
      <label className="block space-y-1 text-sm">
        <span className="font-medium">{t("Category")}</span>
        <select name="category_id" required defaultValue={values.category_id ?? ""} className={fieldClass}>
          <option value="" disabled>{t("Choose a category")}</option>
          {sorted.map((c) => <option key={c.id} value={c.id}>{label(c)}</option>)}
        </select>
      </label>
      {field("brand", "Brand — optional", { maxLength: 80 })}
      <label className="block space-y-1 text-sm">
        <span className="font-medium">{t("For — optional")}</span>
        <select name="audience" defaultValue={values.audience ?? ""} className={fieldClass} data-testid="merchant-audience">
          <option value="">{t("Everyone")}</option>
          {AUDIENCES.map((a) => <option key={a} value={a}>{t(AUDIENCE_LABEL[a])}</option>)}
        </select>
        <span className="block text-xs text-muted-foreground">{t("Customers can filter by Women, Men or Kids. Unisex shows under Women and Men.")}</span>
      </label>
      <div className="grid grid-cols-2 gap-3">
        {field("price_etb", "Price (ETB)", { type: "number", min: 1, step: "0.01", required: true, inputMode: "decimal" })}
        {field("sale_price_etb", "Sale price — optional", { type: "number", min: 1, step: "0.01", inputMode: "decimal" })}
      </div>
      {isNew && field("stock_quantity" as keyof MerchantProductValues, "How many do you have?", { type: "number", min: 0, max: 100000, step: 1, required: true, defaultValue: "1", inputMode: "numeric" })}
      <label className="block space-y-1 text-sm">
        <span className="font-medium">{t("Description (English)")}</span>
        <textarea name="description_en" rows={4} maxLength={5000} defaultValue={values.description_en ?? ""} className={fieldClass} />
      </label>
      <label className="block space-y-1 text-sm">
        <span className="font-medium">{t("Description (Amharic) — optional")}</span>
        <textarea name="description_am" rows={3} maxLength={5000} defaultValue={values.description_am ?? ""} className={fieldClass} />
      </label>
      <p className="text-xs text-muted-foreground">
        {t(live ? "Customers keep seeing the current version until Abiye approves your change." : "Abiye checks every product before customers can see it.")}
      </p>
    </ActionForm>
  );
}
