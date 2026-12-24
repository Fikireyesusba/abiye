"use client";
import { useActionState } from "react";
import { Loader2, LogIn } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { hrSignIn, serviceSignIn, signIn, type LoginState } from "@/lib/auth/actions";

export function LoginForm({ next, portal = "admin", phone = false }: { next: string; portal?: "admin" | "hr" | "service"; phone?: boolean }) {
  const [state, action, pending] = useActionState<LoginState, FormData>(portal === "hr" ? hrSignIn : portal === "service" ? serviceSignIn : signIn, {});
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="next" value={next} />
      <div className="space-y-2">
        <Label htmlFor="email">{phone ? "Email or phone number" : "Email"}</Label>
        <Input id="email" name="email" type={phone ? "text" : "email"} inputMode={phone ? "email" : undefined} autoComplete="username" required defaultValue={state.email} />
      </div>
      <div className="space-y-2">
        <Label htmlFor="password">{portal === "hr" ? "HR password" : portal === "service" ? "Service portal password" : "Password"}</Label>
        <Input id="password" name="password" type="password" autoComplete="current-password" required />
      </div>
      {state.error && (
        <p role="alert" className="rounded-md bg-destructive/5 p-3 text-sm text-destructive" data-testid={state.locked ? "portal-locked" : undefined}>{state.error}</p>
      )}
      <Button type="submit" className="w-full" size="lg" disabled={pending}>
        {pending ? <Loader2 className="animate-spin" /> : <LogIn />} Sign in
      </Button>
    </form>
  );
}
