import { z } from "zod";
import { ethiopianPhoneSchema } from "./checkout";

/** Strip control characters and collapse whitespace; empty → undefined for optional fields. */
const text = (min: number, max: number) =>
  z.string().transform((s) => s.replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim()).pipe(z.string().min(min).max(max));
const optionalText = (max: number) =>
  z.string().optional().transform((s) => (s ?? "").replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, " ").trim()).pipe(z.string().max(max))
    .transform((s) => s || undefined);

export const APPLICATION_KINDS = ["shop", "courier"] as const;
export type ApplicationKind = (typeof APPLICATION_KINDS)[number];
export const VEHICLES = ["motorbike", "car", "bicycle", "on_foot", "other"] as const;
export const APPLICATION_STATUSES = ["new", "contacted", "approved", "rejected"] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

const base = {
  locale: z.enum(["en", "am"]).default("en"),
  fullName: text(2, 120),
  phone: ethiopianPhoneSchema,
  email: z.string().trim().max(254).optional().transform((s) => s || undefined).pipe(z.email().optional()),
  city: text(2, 60),
  hasLicence: z.boolean(),
  message: optionalText(1000),
  consent: z.literal(true),
};

/** "Sell on Abiye" / "Deliver with Abiye" application (the database checks the same rules again). */
export const applicationSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("shop"), ...base, businessName: text(2, 120), products: optionalText(500) }),
  z.object({ kind: z.literal("courier"), ...base, vehicle: z.enum(VEHICLES) }),
]);
export type ApplicationInput = z.infer<typeof applicationSchema>;
