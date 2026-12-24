Who may sign in to the **HR portal** (hr.abiye.site) and the **Service portal** (service.abiye.site). Each portal has its own password (same email as the admin portal), and nobody sets their own: a Super Admin, or Engineering with **Portal sign-ins** (`portal_access.manage`), manages them here. After the portal password, everyone also enters a 6-digit code sent to their work email, then their authenticator code.

![Portal sign-ins](portal-access)

## The list

- One row per staff member (couriers and shop users are not listed), with the **HR** and **Service** columns: **No password**, **Password set** (when, and the last sign-in) or **Locked** with the ticket number.
- Tabs: **All**, **Locked**, **HR**, **Service**. The search box finds a name or email.
- A grey "no access" note means the person has the password but no pages there yet (for example no employee record, or no ticket permission).

## Actions

- **Create password** / **Reset password** — makes a new random password and shows it **once** at the top: give it to the person in person or by phone. The old password stops working and the person is signed out of that portal everywhere.
- **Unlock** — after 3 wrong passwords within 10 minutes the sign-in is locked. Unlock lets the person try again with the same password; use **Reset password** when they forgot it.
- **Remove** — takes the portal password away and signs the person out of that portal.
- You cannot reset your own password here unless you are the Super Admin.

## Locked accounts

- 3 wrong passwords within 10 minutes lock that portal's sign-in (the other portal and the admin portal are not affected). Even the right password is refused while locked.
- A ticket **"Unlock …"** is opened automatically in the Engineering queue in the person's name, and the sign-in page shows its number. Answer the ticket once you have unlocked or reset the password.
- Every create, reset, unlock, remove and lock is in the **Activity log**.

> The admin portal keeps its own rule: 3 wrong passwords lock the admin sign-in for a while (15 minutes, then 1 hour, then 24 hours), or until the person resets it by email.
