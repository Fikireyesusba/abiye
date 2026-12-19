"use client";
import { useActionState, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Loader2, MailCheck, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PhoneInput } from "@/components/ui/phone-input";
import { Label } from "@/components/ui/label";
import { ageFrom, maxBirthDate } from "@/lib/age";
import {
  requestPasswordReset, resendConfirmation, setNewPassword, signInCustomer, signUpCustomer, updateCustomerAccount,
  type AccountState,
} from "@/lib/account/actions";

type Action = (prev: AccountState, fd: FormData) => Promise<AccountState>;

function useForm(action: Action) {
  return useActionState<AccountState, FormData>(action, {});
}

function ErrorMsg({ state }: { state: AccountState }) {
  const t = useTranslations("account.errors");
  return state.error ? <p role="alert" className="rounded-md bg-destructive/5 p-3 text-sm text-destructive">{t(state.error)}</p> : null;
}

function Submit({ pending, children }: { pending: boolean; children: React.ReactNode }) {
  return (
    <Button type="submit" size="lg" className="w-full" disabled={pending}>
      {pending && <Loader2 className="animate-spin" />} {children}
    </Button>
  );
}

function CheckEmail({ email }: { email: string }) {
  const t = useTranslations("account");
  const [state, action, pending] = useForm(resendConfirmation);
  return (
    <div className="space-y-4 text-center" role="status">
      <MailCheck className="mx-auto size-10 text-primary" aria-hidden />
      <h2 className="text-lg font-semibold">{t("checkEmailTitle")}</h2>
      <p className="text-sm text-muted-foreground">{t("checkEmail", { email })}</p>
      <form action={action}>
        <input type="hidden" name="email" value={email} />
        <Button type="submit" variant="link" disabled={pending}>{t("resend")}</Button>
      </form>
      {state.ok && <p className="text-xs text-success">✓</p>}
      <ErrorMsg state={state} />
    </div>
  );
}

export function SignInForm({ next, signupOn = true }: { next: string; signupOn?: boolean }) {
  const t = useTranslations("account");
  const [state, action, pending] = useForm(signInCustomer);
  return (
    <div className="space-y-4">
      <form action={action} className="space-y-4">
        <input type="hidden" name="next" value={next} />
        <div className="space-y-2">
          <Label htmlFor="email">{t("emailOrPhone")}</Label>
          <Input id="email" name="email" type="text" inputMode="email" autoComplete="username" required defaultValue={state.email} aria-describedby="login-hint" />
          <p id="login-hint" className="text-xs text-muted-foreground">{t("emailOrPhoneHint")}</p>
        </div>
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label htmlFor="password">{t("password")}</Label>
            <Link href="/account/forgot-password" className="text-xs text-primary hover:underline">{t("forgot")}</Link>
          </div>
          <Input id="password" name="password" type="password" autoComplete="current-password" required />
        </div>
        <ErrorMsg state={state} />
        <Submit pending={pending}>{t("signIn")}</Submit>
      </form>
      {state.error === "notConfirmed" && state.email && <CheckEmail email={state.email} />}
      {/* New accounts switched off (Admin → Manage services): no "Create account" link. */}
      {signupOn && (
        <p className="text-center text-sm text-muted-foreground">
          {t("noAccount")} <Link href={`/account/signup?next=${encodeURIComponent(next)}`} className="font-medium text-primary hover:underline">{t("signUp")}</Link>
        </p>
      )}
    </div>
  );
}

export function SignUpForm({ next }: { next: string }) {
  const t = useTranslations("account");
  const [state, action, pending] = useForm(signUpCustomer);
  const [method, setMethod] = useState<"email" | "phone">(state.method === "phone" ? "phone" : "email");
  if (state.ok === "checkEmail" && state.email) return <CheckEmail email={state.email} />;
  return (
    <div className="space-y-4">
      <form action={action} className="space-y-4">
        <fieldset>
          <legend className="mb-2 text-sm font-medium">{t("signUpWith")}</legend>
          <div className="grid grid-cols-2 gap-2" role="radiogroup">
            {(["email", "phone"] as const).map((m) => (
              <label key={m} className={`flex cursor-pointer items-center justify-center rounded-md border px-3 py-2 text-sm ${method === m ? "border-primary bg-primary/5 font-medium" : "hover:bg-muted/50"}`}>
                <input type="radio" name="method" value={m} checked={method === m} onChange={() => setMethod(m)} className="sr-only" data-testid={`signup-${m}`} />
                {m === "email" ? t("withEmail") : t("withPhone")}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="space-y-2">
          <Label htmlFor="fullName">{t("fullName")}</Label>
          <Input id="fullName" name="fullName" autoComplete="name" required maxLength={120} defaultValue={state.name} />
        </div>
        {method === "email" ? (
          <div className="space-y-2">
            <Label htmlFor="email">{t("email")}</Label>
            <Input id="email" name="email" type="email" autoComplete="email" required defaultValue={state.email} placeholder="name@gmail.com" aria-describedby="email-hint" />
            <p id="email-hint" className="text-xs text-muted-foreground">{t("gmailHint")}</p>
          </div>
        ) : (
          <p className="rounded-md bg-muted/50 p-3 text-xs text-muted-foreground" data-testid="phone-signup-hint">{t("phoneSignupHint")}</p>
        )}
        <div className="space-y-2">
          <Label htmlFor="phone">{t("phone")}</Label>
          <PhoneInput id="phone" required defaultValue={state.phone} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="dateOfBirth">{t("dateOfBirth")} <span className="font-normal text-muted-foreground">{t("optional")}</span></Label>
            <Input id="dateOfBirth" name="dateOfBirth" type="date" min="1900-01-01" max={maxBirthDate(10)} autoComplete="bday" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="sex">{t("sex")} <span className="font-normal text-muted-foreground">{t("optional")}</span></Label>
            <select id="sex" name="sex" defaultValue="" className="h-10 w-full rounded-md border border-input bg-card px-3 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
              <option value="">—</option><option value="female">{t("female")}</option><option value="male">{t("male")}</option>
            </select>
          </div>
        </div>
        <div className="space-y-2">
          <Label htmlFor="password">{t("password")}</Label>
          <Input id="password" name="password" type="password" autoComplete="new-password" minLength={8} required aria-describedby="pw-hint" />
          <p id="pw-hint" className="text-xs text-muted-foreground">{t("passwordHint")}</p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="confirm">{t("confirmPassword")}</Label>
          <Input id="confirm" name="confirm" type="password" autoComplete="new-password" required />
        </div>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" name="acceptTerms" required className="mt-0.5 size-4 shrink-0 accent-[var(--primary)]" />
          <span>
            {t.rich("acceptTerms", {
              terms: (c) => <Link href="/terms" target="_blank" className="underline">{c}</Link>,
              privacy: (c) => <Link href="/privacy" target="_blank" className="underline">{c}</Link>,
            })}
          </span>
        </label>
        <ErrorMsg state={state} />
        <Submit pending={pending}>{t("signUp")}</Submit>
      </form>
      <p className="text-center text-sm text-muted-foreground">
        {t("haveAccount")} <Link href={`/account/login?next=${encodeURIComponent(next)}`} className="font-medium text-primary hover:underline">{t("signIn")}</Link>
      </p>
    </div>
  );
}

export function ForgotPasswordForm() {
  const t = useTranslations("account");
  const [state, action, pending] = useForm(requestPasswordReset);
  if (state.ok === "phoneReset") return <p role="status" className="rounded-md bg-muted p-4 text-sm" data-testid="phone-reset">{t("phoneReset")}</p>;
  if (state.ok === "resetSent") return <p role="status" className="rounded-md bg-success/10 p-4 text-sm">{t("resetSent", { email: state.email ?? "" })}</p>;
  return (
    <form action={action} className="space-y-4">
      <p className="text-sm text-muted-foreground">{t("forgotIntro")}</p>
      <div className="space-y-2">
        <Label htmlFor="email">{t("emailOrPhone")}</Label>
        <Input id="email" name="email" type="text" inputMode="email" autoComplete="username" required defaultValue={state.email} />
      </div>
      <ErrorMsg state={state} />
      <Submit pending={pending}>{t("sendReset")}</Submit>
    </form>
  );
}

export function ResetPasswordForm({ temporary = false }: { temporary?: boolean }) {
  const t = useTranslations("account");
  const [state, action, pending] = useForm(setNewPassword);
  return (
    <form action={action} className="space-y-4">
      {temporary && <p role="status" className="rounded-md bg-warning/15 p-3 text-sm" data-testid="temporary-password">{t("temporaryPassword")}</p>}
      <div className="space-y-2">
        <Label htmlFor="password">{t("newPassword")}</Label>
        <Input id="password" name="password" type="password" autoComplete="new-password" minLength={8} required />
        <p className="text-xs text-muted-foreground">{t("passwordHint")}</p>
      </div>
      <div className="space-y-2">
        <Label htmlFor="confirm">{t("confirmPassword")}</Label>
        <Input id="confirm" name="confirm" type="password" autoComplete="new-password" required />
      </div>
      <ErrorMsg state={state} />
      {state.error === "linkExpired" && <Link href="/account/forgot-password" className="block text-sm text-primary underline">{t("sendReset")}</Link>}
      <Submit pending={pending}>{t("setPassword")}</Submit>
    </form>
  );
}

export interface ProfileDetails {
  fullName: string;
  phone: string;
  email: string;
  dateOfBirth: string;
  sex: string;
  zoneId: string | null;
  address: string;
}

/** Saved personal details, shown read-only; "Change personal details" opens the form. */
export function ProfileForm({ details, zones }: { details: ProfileDetails; zones: { id: string; name: string }[] }) {
  const t = useTranslations("account");
  const [state, action, pending] = useForm(updateCustomerAccount);
  const [editing, setEditing] = useState(false);
  // Close the form once a save succeeds (the page re-renders with the saved values).
  const [seen, setSeen] = useState(state);
  if (seen !== state) {
    setSeen(state);
    if (state.ok === "saved") setEditing(false);
  }
  const saved = details;
  const zoneName = zones.find((z) => z.id === saved.zoneId)?.name;
  const notSet = <span className="text-muted-foreground">{t("notSet")}</span>;

  if (!editing) {
    return (
      <div className="space-y-4">
        {state.ok === "saved" && <p role="status" className="rounded-md bg-success/10 p-2 text-sm text-success">{t("saved")}</p>}
        <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
          <div><dt className="text-muted-foreground">{t("fullName")}</dt><dd className="font-medium">{saved.fullName || notSet}</dd></div>
          <div><dt className="text-muted-foreground">{t("email")}</dt><dd className="font-medium break-all">{saved.email}</dd></div>
          <div><dt className="text-muted-foreground">{t("phone")}</dt><dd className="font-medium">{saved.phone || notSet}</dd></div>
          <div><dt className="text-muted-foreground">{t("dateOfBirth")}</dt><dd className="font-medium">{saved.dateOfBirth ? `${saved.dateOfBirth} · ${t("age", { age: ageFrom(saved.dateOfBirth) ?? 0 })}` : notSet}</dd></div>
          <div><dt className="text-muted-foreground">{t("sex")}</dt><dd className="font-medium">{saved.sex ? t(saved.sex === "female" ? "female" : "male") : notSet}</dd></div>
          <div><dt className="text-muted-foreground">{t("deliveryCity")}</dt><dd className="font-medium">{zoneName || notSet}</dd></div>
          <div className="sm:col-span-2"><dt className="text-muted-foreground">{t("deliveryAddress")}</dt><dd className="font-medium">{saved.address || notSet}</dd></div>
        </dl>
        <p className="rounded-md bg-muted p-3 text-xs text-muted-foreground">
          {t("detailsLocked")} <Link href="/contact" className="font-medium text-primary underline underline-offset-2">{t("contactUs")}</Link>
        </p>
        <Button type="button" variant="outline" onClick={() => setEditing(true)}><Pencil /> {t("changeDetails")}</Button>
      </div>
    );
  }
  return (
    <form action={action} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        {/* Name and phone: filled in once, then locked (changes through the shop). */}
        <div className="space-y-2">
          <Label htmlFor="fullName">{t("fullName")}</Label>
          {saved.fullName
            ? <p id="fullName" className="flex h-10 items-center rounded-md border bg-muted px-3 text-sm">{saved.fullName}</p>
            : <Input id="fullName" name="fullName" autoComplete="name" required maxLength={120} />}
        </div>
        <div className="space-y-2">
          <Label htmlFor="phone">{t("phone")}</Label>
          {saved.phone
            ? <p id="phone" className="flex h-10 items-center rounded-md border bg-muted px-3 text-sm">{saved.phone}</p>
            : <PhoneInput id="phone" />}
        </div>
        <div className="space-y-2">
          <Label htmlFor="dateOfBirth">{t("dateOfBirth")}</Label>
          {saved.dateOfBirth
            ? <p id="dateOfBirth" className="flex h-10 items-center rounded-md border bg-muted px-3 text-sm">{saved.dateOfBirth}</p>
            : <Input id="dateOfBirth" name="dateOfBirth" type="date" min="1900-01-01" max={maxBirthDate(10)} autoComplete="bday" />}
        </div>
        <div className="space-y-2">
          <Label htmlFor="sex">{t("sex")}</Label>
          {saved.sex
            ? <p id="sex" className="flex h-10 items-center rounded-md border bg-muted px-3 text-sm">{t(saved.sex === "female" ? "female" : "male")}</p>
            : <select id="sex" name="sex" defaultValue="" className="h-10 w-full rounded-md border border-input bg-card px-3 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
                <option value="">—</option><option value="female">{t("female")}</option><option value="male">{t("male")}</option>
              </select>}
        </div>
        <div className="space-y-2">
          <Label htmlFor="zoneId">{t("deliveryCity")}</Label>
          <select id="zoneId" name="zoneId" defaultValue={saved.zoneId ?? ""}
            className="h-10 w-full rounded-md border border-input bg-card px-3 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
            <option value="">—</option>
            {zones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
          </select>
          <p className="text-xs text-muted-foreground">{t("cityHint")}</p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="address">{t("deliveryAddress")}</Label>
          <Input id="address" name="address" autoComplete="street-address" maxLength={300} defaultValue={saved.address} placeholder={t("addressHint")} />
        </div>
      </div>
      <p className="text-xs text-muted-foreground">{t("emailHint")}</p>
      <ErrorMsg state={state} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={pending}>{pending && <Loader2 className="animate-spin" />} {t("save")}</Button>
        <Button type="button" variant="ghost" onClick={() => setEditing(false)}>{t("cancel")}</Button>
      </div>
    </form>
  );
}
