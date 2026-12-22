import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { CartView } from "@/components/shop/cart-view";
import { ServiceNotice } from "@/components/shop/service-notice";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("cart");
  return { title: t("title"), robots: { index: false } };
}

export default async function CartPage() {
  const t = await getTranslations("cart");
  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:py-10">
      <h1 className="mb-5 text-xl font-semibold sm:text-2xl">{t("title")}</h1>
      <CartView notices={{ shop: <ServiceNotice service="shop" className="mb-4" /> }} />
    </div>
  );
}
