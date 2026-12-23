Who can see and change what in the admin portal.

![Permissions: permission sets and what each allows](perm-sets)

## Permission sets

Every staff member has one **permission set** (for example Manager, Operations, Finance, Engineering). The set decides which menu sections they see and what they may do. You create and edit sets in [Permissions](/admin/permissions).

- **View** — the person can open the section and read it. Buttons that change things are greyed out ("View only").
- **Edit** — the person can also change things there.
- **Personal permissions** — extra permissions for one person on top of their set.
- **News** (`news.manage`) — writing, publishing and deleting the website's news posts. Super Admins have it; give it to others in their set.
- **Careers** (`careers.manage`) — job openings and the Careers page background. Super Admins have it.
- **HR** (`hr.manage`) — the HR portal (hr.abiye.site): employees, onboarding, leave and terminations, plus the HR pages of staff, couriers and shop users in the admin portal. Super Admins have it; give it to the HR team's set. The HR portal itself needs the person's own HR password (My account → HR portal password); a session opened with it can only use the HR portal.
- **Approve changes** (`changes.approve`) — approve or send back Normal and Emergency changes (`CHG-`) in the service portal. Nobody approves their own change. Super Admins have it.
- **Portal sign-ins** (`portal_access.manage`) — create, reset, unlock and remove HR and Service portal passwords (System → Portal sign-ins). Engineering and the Super Admin have it; nobody sets their own portal password.

## Special roles

- **Manager** — besides what the set allows, managers get **My team** for the people they manage (Manager field on the HR profile): live board, changing their status, approving timesheets, performance. Managers also have **Team chat: create channels and groups** by default (team leads).

- **Super Admin** — everything, at operations.abiye.site only, with two-step login. Some sections are Super Admin only: Excel exports, Terms & agreements, Online payment, SMS verification, HR portal setup (ticket templates), delivery prices and commission.
- **Couriers and shop users** (Courier / Business apps) sign in without an authenticator app: password, then a 6-digit code (SMS or email) on a new phone, remembered for 30 days. Office staff keep the authenticator.
- **Couriers and shop users** — they never use the admin portal; they use their own apps. Their permission sets are fixed by their type.

## Good practice

- Give the smallest set that lets someone do their job.
- Use **View** for people who only need to look (for example audit or reporting).
- Removing a permission takes effect on their next page.
- Every change to permissions is in the [Activity log](/admin/activity).
