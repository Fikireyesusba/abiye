"use client";
import { BookOpen, FileText, Headset, House, Landmark, MessageSquareHeart, Package, Receipt, Settings, ShoppingBag, Store, TrendingUp, Users } from "lucide-react";
import { AppDrawer, type DrawerPerson, type DrawerRow } from "@/components/app-ui/app-drawer";
import { useT } from "@/components/app-lang/app-lang";

/** The Business app's side menu: every section once (owner-only sections only for the owner). */
export function BusinessMenu({ person, waiting, sells, owner, productsPending, tickets, helpHref, amharic, signOut }: {
  person: DrawerPerson; waiting: number; sells: boolean; owner: boolean; productsPending: number; tickets: number; helpHref: string;
  amharic: boolean; signOut: () => Promise<void>;
}) {
  const t = useT();
  const shop: DrawerRow[] = [
    { href: "/business", label: t("Home"), icon: House, badge: waiting, testId: "menu-home" },
    { href: "/business/orders", label: t("Orders"), icon: Package, testId: "menu-orders" },
    ...(sells ? [{ href: "/business/products", label: t("My products"), icon: ShoppingBag, badge: productsPending, testId: "menu-products" }] : []),
    { href: "/business/earnings", label: t("Sales"), icon: TrendingUp, testId: "menu-earnings" },
    ...(sells ? [{ href: "/business/feedback", label: t("Customer feedback"), icon: MessageSquareHeart, testId: "business-feedback-link" }] : []),
  ];
  const manage: DrawerRow[] = [
    { href: "/business/shop", label: t("Shop"), icon: Store, testId: "menu-shop" },
    ...(owner ? [
      { href: "/business/team", label: t("Staff"), icon: Users, testId: "team-link" },
      { href: "/business/payments", label: t("Payouts & bank"), icon: Landmark, testId: "payments-link" },
      { href: "/business/billing", label: t("Payments"), icon: Receipt, testId: "billing-link" },
    ] : []),
  ];
  return (
    <AppDrawer person={person} amharic={amharic} signOut={signOut} label={t("Business menu")} groups={[
      { rows: shop },
      { title: t("My shop"), rows: manage },
      { title: t("Help"), rows: [
        { href: "/business/requests", label: t("Support"), icon: Headset, badge: tickets, testId: "requests-link" },
        { href: helpHref, label: t("Help center"), icon: BookOpen, external: true, testId: "kb-link" },
        { href: "/business/terms", label: t("Terms & Agreement"), icon: FileText, testId: "terms-link" },
      ] },
      { rows: [{ href: "/business/settings", label: t("Settings"), icon: Settings, testId: "menu-settings" }] },
    ]} />
  );
}
