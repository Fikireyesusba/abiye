"use client";
import { Bell, BookOpen, FileText, Headset, Map, Settings, Wallet, Landmark } from "lucide-react";
import { AppDrawer, type DrawerPerson } from "@/components/app-ui/app-drawer";
import { useT } from "@/components/app-lang/app-lang";

/** The courier app's side menu: every section once. */
export function CourierMenu({ person, unread, tickets, helpHref, amharic, signOut }: {
  person: DrawerPerson; unread: number; tickets: number; helpHref: string; amharic: boolean; signOut: () => Promise<void>;
}) {
  const t = useT();
  return (
    <AppDrawer person={person} amharic={amharic} signOut={signOut} label={t("Courier menu")} groups={[
      { rows: [
        { href: "/courier", label: t("Home"), icon: Map, testId: "menu-home" },
        { href: "/courier/notifications", label: t("Notifications"), icon: Bell, badge: unread, testId: "menu-notifications" },
      ] },
      { title: t("Money"), rows: [
        { href: "/courier/earnings", label: t("My pay"), icon: Wallet, testId: "menu-earnings" },
        { href: "/courier/payments", label: t("Payouts & bank"), icon: Landmark, testId: "menu-payments" },
      ] },
      { title: t("Help"), rows: [
        { href: "/courier/requests", label: t("Support"), icon: Headset, badge: tickets, testId: "requests-link" },
        { href: helpHref, label: t("Help center"), icon: BookOpen, external: true, testId: "kb-link" },
        { href: "/courier/terms", label: t("Terms & Agreement"), icon: FileText, testId: "terms-link" },
      ] },
      { rows: [{ href: "/courier/settings", label: t("Settings"), icon: Settings, testId: "menu-settings" }] },
    ]} />
  );
}
