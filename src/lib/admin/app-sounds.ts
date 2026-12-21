import type { Permission } from "@/lib/auth/permissions";

export type AppSoundKind = "courier_ring" | "courier_online" | "courier_offline" | "shop_new_order";

/** The sounds managed on Admin → App sounds (one place for every app sound). */
export const APP_SOUNDS: readonly { kind: AppSoundKind; label: string; app: string; permission: Permission }[] = [
  { kind: "courier_ring", label: "New delivery (ringtone)", app: "Courier app", permission: "couriers.manage" },
  { kind: "courier_online", label: "Going online", app: "Courier app", permission: "couriers.manage" },
  { kind: "courier_offline", label: "Going offline", app: "Courier app", permission: "couriers.manage" },
  { kind: "shop_new_order", label: "New order", app: "Business app", permission: "partners.manage" },
];
