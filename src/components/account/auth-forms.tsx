"use client";
import { useActionState, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Building2, Cake, ChevronDown, Eye, EyeOff, Loader2, LockKeyhole, Mail, MailCheck, MapPin, Pencil, Phone, Smartphone, UserRound, UsersRound } from "lucide-react";
import { DetailGroup, DetailRow } from "@/components/app-ui/details";
import { Button } from "@/components/ui/button";
import { Input, inputClass } from "@/components/ui/input";
import { DateInput } from "@/components/ui/date-input";
import { formatDay } from "@/lib/datetime";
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
    <Button type="submit" size="lg" className="h-12 w-full rounded-xl text-base" disabled={pending}>
      {pending && <Loader2 className="animate-spin" />} {children}
    </Button>
  );
}

const fieldClass = "h-12 rounded-xl pl-10 md:text-[0.95rem]";

/** An input with an icon on the left. */
function IconInput({ icon: Icon, className, ...props }: React.ComponentProps<typeof Input> & { icon: React.ComponentType<{ className?: string }> }) {
  return (
    <div className="relative">
      <Icon className="pointer-events-none absolute top-1/2 left-3.5 size-4.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
      <Input className={`${fieldClass} ${className ?? ""}`} {...props} />
    </div>
  );
}

/** 0–4: length, letters + numbers, 12+ characters, upper + lower case or a symbol. */
function passwordScore(pw: string) {
  if (!pw) return 0;
  let s = pw.length >= 8 ? 1 : 0;
  if (/[a-z]/i.test(pw) && /\d/.test(pw)) s++;
  if (pw.length >= 12) s++;
  if ((/[a-z]/.test(pw) && /[A-Z]/.test(pw)) || /[^a-z0-9]/i.test(pw)) s++;
  return pw.length < 8 ? Math.min(s, 1) : s;
}

/** Password with show / hide, and optionally a strength bar (new passwords). */
function PasswordInput({ id, name = id, autoComplete, minLength, strength = false, describedBy }: {
  id: string; name?: string; autoComplete: string; minLength?: number; strength?: boolean; describedBy?: string;
}) {
  const t = useTranslations("account");
  const [show, setShow] = useState(false);
  const [value, setValue] = useState("");
  const score = passwordScore(value);
  const labels = [t("pwWeak"), t("pwWeak"), t("pwFair"), t("pwGood"), t("pwStrong")];
  const colors = ["bg-destructive", "bg-destructive", "bg-warning", "bg-primary/70", "bg-primary"];
  return (
    <div className="space-y-2">
      <div className="relative">
        <LockKeyhole className="pointer-events-none absolute top-1/2 left-3.5 size-4.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input id={id} name={name} type={show ? "text" : "password"} autoComplete={autoComplete} minLength={minLength} required
          className={`${fieldClass} pr-11`} aria-describedby={describedBy} onChange={strength ? (e) => setValue(e.target.value) : undefined} />
        <button type="button" onClick={() => setShow((v) => !v)} aria-label={show ? t("hidePassword") : t("showPassword")} aria-pressed={show}
          className="absolute top-1/2 right-2 flex size-8 -translate-y-1/2 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground">
          {show ? <EyeOff className="size-4.5" /> : <Eye className="size-4.5" />}
        </button>
      </div>
      {strength && value && (
        <div className="flex items-center gap-2" data-testid="password-strength" data-score={score}>
          <div className="grid flex-1 grid-cols-4 gap-1">
            {[1, 2, 3, 4].map((i) => <span key={i} className={`h-1.5 rounded-full ${i <= score ? colors[score] : "bg-muted"}`} />)}
          </div>
          <span className="w-16 text-right text-xs text-muted-foreground">{labels[score]}</span>
        </div>
      )}
    </div>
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

/** Email or phone: the icon follows what is typed. */
function LoginField({ defaultValue }: { defaultValue?: string }) {
  const t = useTranslations("account");
  const [phone, setPhone] = useState(/^[+\d\s]+$/.test(defaultValue ?? "") && !!defaultValue);
  return (
    <IconInput icon={phone ? Phone : Mail} id="email" name="email" type="text" inputMode="email" autoComplete="username" required
      defaultValue={defaultValue} placeholder={t("loginPlaceholder")} aria-describedby="login-hint"
      onChange={(e) => setPhone(/^[+\d\s]+$/.test(e.target.value) && e.target.value.length > 0)} />
  );
}

export function SignInForm({ next }: { next: string }) {
  const t = useTranslations("account");
  const [state, action, pending] = useForm(signInCustomer);
  return (
    <div className="space-y-5">
      <form action={action} className="space-y-5">
        <input type="hidden" name="next" value={next} />
        <div className="space-y-2">
          <Label htmlFor="email">{t("emailOrPhone")}</Label>
          <LoginField defaultValue={state.email} />
          <p id="login-hint" className="text-xs text-muted-foreground">{t("emailOrPhoneHint")}</p>
        </div>
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label htmlFor="password">{t("password")}</Label>
            <Link href="/account/forgot-password" className="text-xs font-medium text-primary hover:underline">{t("forgot")}</Link>
          </div>
          <PasswordInput id="password" autoComplete="current-password" />
        </div>
        <ErrorMsg state={state} />
        <Submit pending={pending}>{t("signIn")}</Submit>
      </form>
      {state.error === "notConfirmed" && state.email && <CheckEmail email={state.email} />}
    </div>
  );
}

export function SignUpForm() {
  const t = useTranslations("account");
  const [state, action, pending] = useForm(signUpCustomer);
  const [method, setMethod] = useState<"email" | "phone">(state.method === "phone" ? "phone" : "email");
  if (state.ok === "checkEmail" && state.email) return <CheckEmail email={state.email} />;
  return (
    <div className="space-y-5">
      <form action={action} className="space-y-5">
        <fieldset>
          <legend className="mb-2 text-sm font-medium">{t("signUpWith")}</legend>
          <div className="grid grid-cols-2 gap-2" role="radiogroup">
            {(["email", "phone"] as const).map((m) => {
              const Icon = m === "email" ? Mail : Smartphone;
              return (
                <label key={m} className={`flex cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-3 text-sm transition ${method === m ? "border-primary bg-primary/5 font-medium ring-1 ring-primary" : "hover:bg-muted/50"}`}>
                  <input type="radio" name="method" value={m} checked={method === m} onChange={() => setMethod(m)} className="sr-only" data-testid={`signup-${m}`} />
                  <span className={`flex size-8 items-center justify-center rounded-lg ${method === m ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`}><Icon className="size-4" /></span>
                  {m === "email" ? t("withEmail") : t("withPhone")}
                </label>
              );
            })}
          </div>
        </fieldset>
        <div className="space-y-2">
          <Label htmlFor="fullName">{t("fullName")}</Label>
          <IconInput icon={UserRound} id="fullName" name="fullName" autoComplete="name" required maxLength={120} defaultValue={state.name} />
        </div>
        {method === "email" ? (
          <div className="space-y-2">
            <Label htmlFor="email">{t("email")}</Label>
            <IconInput icon={Mail} id="email" name="email" type="email" autoComplete="email" required defaultValue={state.email} placeholder="name@gmail.com" aria-describedby="email-hint" />
            <p id="email-hint" className="text-xs text-muted-foreground">{t("gmailHint")}</p>
          </div>
        ) : (
          <p className="rounded-xl bg-muted/60 p-3 text-xs text-muted-foreground" data-testid="phone-signup-hint">{t("phoneSignupHint")}</p>
        )}
        <div className="space-y-2">
          <Label htmlFor="phone">{t("phone")}</Label>
          <PhoneInput id="phone" required defaultValue={state.phone} className="h-12 rounded-xl" />
        </div>
        <details className="group rounded-xl border" data-testid="signup-more">
          <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 text-sm font-medium [&::-webkit-details-marker]:hidden">
            <span>{t("moreAboutYou")} <span className="font-normal text-muted-foreground">{t("optional")}</span></span>
            <ChevronDown className="size-4 text-muted-foreground transition group-open:rotate-180" aria-hidden />
          </summary>
        <div className="grid gap-4 border-t p-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="dateOfBirth">{t("dateOfBirth")} <span className="font-normal text-muted-foreground">{t("optional")}</span></Label>
            <DateInput id="dateOfBirth" name="dateOfBirth" min="1900-01-01" max={maxBirthDate(10)} autoComplete="bday" className={inputClass} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="sex">{t("sex")} <span className="font-normal text-muted-foreground">{t("optional")}</span></Label>
            <select id="sex" name="sex" defaultValue="" className="h-10 w-full rounded-md border border-input bg-card px-3 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
              <option value="">—</option><option value="female">{t("female")}</option><option value="male">{t("male")}</option>
            </select>
          </div>
        </div>
        </details>
        <div className="space-y-2">
          <Label htmlFor="password">{t("password")}</Label>
          <PasswordInput id="password" autoComplete="new-password" minLength={8} strength describedBy="pw-hint" />
          <p id="pw-hint" className="text-xs text-muted-foreground">{t("passwordHint")}</p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="confirm">{t("confirmPassword")}</Label>
          <PasswordInput id="confirm" autoComplete="new-password" />
        </div>
        <div className="space-y-2 rounded-xl bg-muted/40 p-3 text-sm">
          <label className="flex items-start gap-2.5">
            <input type="checkbox" name="acceptTerms" required className="mt-0.5 size-4 shrink-0 accent-[var(--primary)]" data-testid="signup-accept-terms" />
            <span>{t.rich("acceptTerms", { terms: (c) => <Link href="/terms" target="_blank" className="underline">{c}</Link> })}</span>
          </label>
          <label className="flex items-start gap-2.5">
            <input type="checkbox" name="acceptPrivacy" required className="mt-0.5 size-4 shrink-0 accent-[var(--primary)]" data-testid="signup-accept-privacy" />
            <span>{t.rich("acceptPrivacy", { privacy: (c) => <Link href="/privacy" target="_blank" className="underline">{c}</Link> })}</span>
          </label>
        </div>
        <ErrorMsg state={state} />
        <Submit pending={pending}>{t("signUp")}</Submit>
      </form>
    </div>
  );
}

export function ForgotPasswordForm() {
  const t = useTranslations("account");
  const [state, action, pending] = useForm(requestPasswordReset);
  if (state.ok === "phoneReset") return <p role="status" className="rounded-md bg-muted p-4 text-sm" data-testid="phone-reset">{t("phoneReset")}</p>;
  if (state.ok === "resetSent") return <p role="status" className="rounded-md bg-success/10 p-4 text-sm">{t("resetSent", { email: state.email ?? "" })}</p>;
  return (
    <form action={action} className="space-y-5">
      <div className="space-y-2">
        <Label htmlFor="email">{t("emailOrPhone")}</Label>
        <LoginField defaultValue={state.email} />
      </div>
      <ErrorMsg state={state} />
      <Submit pending={pending}>{t("sendReset")}</Submit>
      <p className="text-center text-sm"><Link href="/account/login" className="font-medium text-primary hover:underline">{t("backToSignIn")}</Link></p>
    </form>
  );
}

export function ResetPasswordForm({ temporary = false, activate }: { temporary?: boolean; activate?: string }) {
  const t = useTranslations("account");
  const [state, action, pending] = useForm(setNewPassword);
  return (
    <form action={action} className="space-y-4">
      {activate && <input type="hidden" name="activate" value={activate} />}
      {activate && <p role="status" className="rounded-md bg-primary/10 p-3 text-sm" data-testid="activate-intro">{t("activateIntro")}</p>}
      {temporary && <p role="status" className="rounded-md bg-warning/15 p-3 text-sm" data-testid="temporary-password">{t("temporaryPassword")}</p>}
      <div className="space-y-2">
        <Label htmlFor="password">{t("newPassword")}</Label>
        <PasswordInput id="password" autoComplete="new-password" minLength={8} strength />
        <p className="text-xs text-muted-foreground">{t("passwordHint")}</p>
      </div>
      <div className="space-y-2">
        <Label htmlFor="confirm">{t("confirmPassword")}</Label>
        <PasswordInput id="confirm" autoComplete="new-password" />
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
        <DetailGroup title={t("groupAboutMe")} testId="details-about">
          <DetailRow icon={UserRound} label={t("fullName")} value={saved.fullName || notSet} />
          <DetailRow icon={Cake} label={t("dateOfBirth")} value={saved.dateOfBirth ? `${formatDay(saved.dateOfBirth)} · ${t("age", { age: ageFrom(saved.dateOfBirth) ?? 0 })}` : notSet} />
          <DetailRow icon={UsersRound} label={t("sex")} value={saved.sex ? t(saved.sex === "female" ? "female" : "male") : notSet} />
        </DetailGroup>
        <DetailGroup title={t("groupContact")} testId="details-contact">
          <DetailRow icon={Mail} label={t("email")} value={saved.email} />
          <DetailRow icon={Phone} label={t("phone")} value={saved.phone || notSet} />
        </DetailGroup>
        <DetailGroup title={t("groupDelivery")} testId="details-delivery">
          <DetailRow icon={Building2} label={t("deliveryCity")} value={zoneName || notSet} />
          <DetailRow icon={MapPin} label={t("deliveryAddress")} value={saved.address || notSet} />
        </DetailGroup>
        <Button type="button" variant="outline" className="w-full rounded-xl" onClick={() => setEditing(true)}><Pencil /> {t("changeDetails")}</Button>
      </div>
    );
  }
  return (
    <form action={action} className="space-y-4 rounded-2xl border bg-card p-4">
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
            ? <p id="dateOfBirth" className="flex h-10 items-center rounded-md border bg-muted px-3 text-sm">{formatDay(saved.dateOfBirth)}</p>
            : <DateInput id="dateOfBirth" name="dateOfBirth" min="1900-01-01" max={maxBirthDate(10)} autoComplete="bday" className={inputClass} />}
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
        </div>
        <div className="space-y-2">
          <Label htmlFor="address">{t("deliveryAddress")}</Label>
          <Input id="address" name="address" autoComplete="street-address" maxLength={300} defaultValue={saved.address} placeholder={t("addressHint")} />
        </div>
      </div>
      <ErrorMsg state={state} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={pending}>{pending && <Loader2 className="animate-spin" />} {t("save")}</Button>
        <Button type="button" variant="ghost" onClick={() => setEditing(false)}>{t("cancel")}</Button>
      </div>
    </form>
  );
}
