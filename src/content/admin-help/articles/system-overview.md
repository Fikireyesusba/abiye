Abiye is one website with several parts. Each part has its own address and its own people. This article explains the parts and how they work together.

![The admin dashboard: the first page after signing in](overview-dashboard)

## The parts of Abiye

- **The shop (www.abiyemart.com)** — customers browse products, order, pay and follow their orders. It also works as an app on the phone's home screen Visitors who are not signed in also see the latest [News](/admin/news). Everyone can open the Careers page with the open jobs (posted in the HR portal → [Careers](help:careers)).
- **The courier app (courier.abiyemart.com)** — couriers start work, accept deliveries, collect from shops and hand over with a PIN.
- **The Business app (business.abiyemart.com)** — partner shops accept and pack orders, add products, see their sales and pay.
- **The HR portal (hr.abiyemart.com)** — the HR team keeps every employee (photo, role / title, level, department, manager, working hours, LinkedIn), onboards new people and records leave and terminations. These send onboarding / offboarding tickets to Engineering and switch sign-in access off and on by date. The Super Admin manages who may use it and the ticket templates (**System → HR portal**). HR also sees every employee's weekly **timesheet** there, posts company news, assigns training courses (link + questions) and gives the final answer on leave requests. Every employee uses it too: news, their courses, their leave requests (manager first, then HR) and their own details and documents. It signs in with the same email and password, with its own session: signing in there does not sign anyone out of the other portals.
- **Employees sign in with their work email** — the work email on their HR profile is their sign-in email. Only a Super Admin changes it, under **All employees** (which also holds access, lock, password and two-step login). Everything else about a person is in the HR portal.
- **The service portal (service.abiyemart.com)** — every ticket: staff **incidents** (`INC-`), **requests** (`REQ-`, also every customer, courier and shop ticket) and **changes** (`CHG-`, with plans and approval). Incidents and changes need the affected service, impact and urgency, which set the priority and the resolution target. Nothing is resolved or closed without a resolution code and notes. Same password as the admin portal, its own sessions.
- **One password, separate sessions** — the Admin (operations), OCS, HR and Service portals all use the person's work email and one password. Each portal keeps its own session, so someone can be signed in to their admin portal, the HR portal and the Service portal at the same time; a new sign-in to a portal on another device ends only the older session of that portal. Both the HR and Service portals have a **Calendar** (events, planned changes, who is away) that every employee sees.
- **Timesheets and My team** — every employee's week is built from their duty time; they add corrections and submit it, their manager approves it in **My team** (where managers also see their agents live and their performance).
- **The admin portal (operations.abiyemart.com for Super Admins, ocs.abiyemart.com for other staff)** — everything you manage: orders, payments, people, settings.
- **Team chat (Abiye Chat)** — channels, groups and direct messages for the office staff, only in the service portal (**Team chat** in its menu, not in the admin portal; text only, no files). Team leads create channels and groups; the Super Admin manages them. **Directory** lists everyone on office staff with their work contact card from the HR record (see **Team chat**).
- **The help centers** — public how-to articles for customers (`/kb`), couriers (`/help/courier`) and shops (`/help/business`). They open in the phone's browser, outside the apps. You write them in [Knowledge base & Fiki](/admin/knowledge-base).

Each address only opens its own part. A Super Admin cannot sign in at the staff address, and staff cannot sign in at the Super Admin address.

## Who does what

1. A **customer** places an order and pays by bank transfer (or online payment, or their wallet balance).
2. **Staff** check the payment and verify it. Nothing is paid until a person with the right permission verifies it.
3. Each **shop** whose products are in the order is alerted with a sound in the Business app, accepts the order and packs the items.
4. Once every shop has packed, a **courier** near the shop is rung, accepts, is routed to the shop in the app, collects from every shop, and brings the order to the customer's **pick-up shop**.
5. The **customer** collects the order at the pick-up shop with their 4-digit PIN.
6. Abiye keeps its **commission**; the shops and couriers are paid their share on pay day ([Payouts due](/admin/finance)).

Read more: [An order from start to finish](help:order-lifecycle) · [Money](help:money-flow) · [Delivery](help:delivery-flow).

## The admin portal

- **Menu (left)** — grouped by area. You only see the sections your permission set allows. Red numbers are things waiting for you (payments to verify, tickets, approvals).
- **Search and filters on every list** — **Search this list…** finds rows with a word that *starts with* what you type (`fan` finds “Fantaf Shop”, `10051` finds ET-10051). Next to it: dropdowns for columns such as **Status**, **Type**, **City**, **Shop** or **Payment** (card lists such as Account approvals or Applications get them from their labels), and **From / To** dates when the rows show a date. **Clear** removes them all; “x of y shown” tells how many rows are left. These work on the rows already on the page; pages that search the whole database (Orders, Users, Activity log…) keep their own search and filters above.
- **Scrolling (laptop)** — the top bar and the menu stay in place. On list pages (Orders, Products, Customers…) the title, filters and column names stay too: the list fills the rest of the screen and scrolls on its own. Other pages scroll below the top bar. The portal uses the full width of the screen. On phones the whole page scrolls as before.
- **Search (top)** — finds pages, orders, products, people, shops and tickets — only what you may see.
- **Help (top right)** — opens the help for the page you are on.
- **Shift timer and status menu (top right)** — the timer shows how long you have been on duty in this shift (on phones only the status button is shown, to keep the top bar on one line). In the status menu, staff who prepare orders or answer tickets choose **Available (on duty)** when they work, **Break**, **Meeting** or **Lunch** for a pause (no new orders are given to them meanwhile; support tickets are never given out automatically — queue members take them from their queue), **Off duty** at the end, or **Log out** (the only sign-out button in the portal). Their time is kept per day (Duty board → Working hours; Excel for the Super Admin).
- **Lock screen** — hides the portal until you type your PIN. Your duty status stays as it is.
- You are signed out automatically after a period without activity.

> Everything that changes money, stock or a status is checked again by the database. A person can only do what their permissions allow, even if they open an address directly.

## Safety rules that always apply

- Prices, totals and delivery fees are always calculated by the system, never taken from the customer's browser.
- Every important change is written to the [Activity log](/admin/activity) with who did it.
- Office staff (Super Admins included) sign in to the admin, HR and Service portals in three steps: work email + password, a 6-digit code sent to the work email (valid 10 minutes, **Send a new code** after a minute), then the authenticator code. Without the emailed code the authenticator alone opens nothing.
- Couriers and Business app users sign in with email or phone number + password. (Biometric login is set up in the app's Settings for later; sign-in does not ask for it yet.)
- Excel downloads are for the Super Admin only.

## Dates

Every date in Abiye — the admin portal, the customer website, the courier and Business apps, emails, Telegram and Excel — is written **day.month.year**, e.g. **22.09.2026** (with time **22.09.2026, 14:05**, Warsaw time). Date boxes accept 22.09.2026 (also 22/09/2026); the calendar button opens a calendar.
