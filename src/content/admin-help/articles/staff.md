Every employee's sign-in account: access, sign-in lock, password, two-step login and the sign-in email. Everything else about a person — department, manager, name, date of birth, HR details and documents — is in the [HR portal](/admin/hr-portal).

![All employees](staff-list)

## They sign in with their work email

- The **sign-in email is the work email** on the person's HR profile. Changing one changes the other.
- Only a **Super Admin** changes a sign-in email: open the person → **Change sign-in email**. The password stays the same.
- If HR entered a different work email earlier, the row shows **HR work email: …** — **Make it the sign-in email** switches it in one step.
- HR cannot change the work email once the person has a sign-in account.
- **Forgot password** (they do it themselves): sign-in page → **Password reset** → work email → **Email me a code** → the code from the email, the code from their authenticator app and a new password. They are signed out on every device and a locked account opens. Someone who never finished setting up two-step login needs only the email code. Shown in the Activity log as **password_reset_by_code**. If the email does not arrive, use **Send activation email** on their page.
- **Know your password?** on the same page changes it with the current password and the authenticator code.

## What you can do for each person

- **Deactivate** / **Reactivate** — access off at once, or back on with their current permission set.
- **Lock** / **Unlock** — locks the sign-in (they are signed out everywhere). A lock set here stays until you unlock it. 3 wrong passwords also lock the sign-in, for 15 minutes, then 1 hour, then 24 hours; **Unlock** only after checking who is asking.
- **Reset** password — a new temporary password, shown once.
- **Send activation email** (on their page) — a new activation link, when the first one expired or never arrived.
- **Two-step login** — every sign-in asks for a 6-digit code sent to the person's sign-in (work) email, then the authenticator code. **Reset** when they lost their phone (they set up the authenticator again at the next sign-in). It also removes the fingerprint / face keys saved for **Biometric login**.

What they can do comes from their permission set ([Permissions](/admin/permissions)).

## Add an account

**Add account**: full name, **work email** (any domain, e.g. name@abiyemart.com), permission set and manager. **Create account** sends them an **activation email**: they confirm the address and choose their own password (the link works once, for 24 hours). No password is shown to you.

- If HR already started this person's onboarding with the same work email, the account is linked to their HR profile at once.
- Otherwise an HR profile is started for the account; HR completes it (or links the account to the right profile).

**Deleted** lists accounts removed in the past, so the history shows who did what.
