The HR portal is a separate website (hr.abiyemart.com) for the HR team and, since 0178, for every employee (their own news, courses, leave and details). This page is for the Super Admin: it shows the portal's address and who may use it, and holds the ticket templates the portal sends to Engineering.

![HR portal](hr-portal)

- **Address** — the HR portal's own address. Until `HR_HOST` is set in Vercel, the portal opens at **/hr** on the admin addresses.
- **Who can use it** — every employee whose employee record is linked to their sign-in (User ID) gets the employee pages. The HR pages need **HR** (hr.manage) in their permission set (or own permissions); change this on **Permission sets**. Anyone else sees "No access to HR".
- **Sign-ins** — the HR portal signs in with the same email and password as every other portal (Admin, OCS, Service), then a **6-digit code sent to the work email**, then the 6-digit authenticator code.
- **Ticket templates for Engineering** — one each for **Onboarding**, **Offboarding (termination)**, **Leave starts** and **Back from leave**. Press **Edit**, change the **Title**, **Ticket text** or **Priority**, then **Save template**.
  - Placeholders such as `{name}`, `{job_title}`, `{department}`, `{manager}`, `{start_date}` or `{last_day}` are filled in with the employee's details.
  - Untick **Create this ticket** to stop that ticket being created.

## Signing in

- Same email and password as the admin portal, but its **own session**: signing in or out here does not sign anyone in or out of the Admin, OCS or Service portal, so a person can be signed in to all of them at once. Signing in to the HR portal on a new device ends only their older HR portal session.
- Signing in to the HR portal does **not** sign you out of the admin portal, and the other way round. Signing in to the HR portal on another computer ends your older HR portal session (one device at a time, as in the admin portal).
- **3 wrong passwords lock the account** (in any portal), as for the admin portal: a Super Admin or the security team opens it under **Security → Locked accounts**, or the person sets a new password with **Password reset**.
- A reset or removal signs the person out of the HR portal everywhere.
- The HR portal has no **Help** button; this help stays in the admin portal.

## What the HR portal does

- **People** — every employee as a card: photo, name, role / title, level, department, manager, status. There are tabs (Everyone, Onboarding, On leave, Leaving, Left), a search box and filters.
- **Employee page** — about, employment type and dates, working hours, contact details, LinkedIn, direct reports, emergency contact, the sign-in account (User ID), **Personal details** (date of birth, sex), **Documents** (Fayda, contract, CV… with expiry dates) and the history. The emergency contact (name and phone) is changed with the other details under **Edit details**. (These moved here from the admin portal's Staff section, now **All employees**.)
- **Work email = sign-in email** — employees sign in with their work email. Once the person has a sign-in account, the work email is read only here; only a Super Admin changes it (admin portal → All employees). Name and department saved here are also used by the account.
- **Departments** — add, rename or remove departments and see who is in each. Choose a person's department on their page (**Edit details**). Removing a department keeps everyone's access.
- **Onboard** — HR enters the new person with their **work email**, their start / end date and the type of employment (Permanent, Temporary, Contract, Intern). An onboarding ticket goes to Engineering, who create the sign-in account **with that work email** — it is then linked to the HR profile by itself. (With another email, HR links it by User ID.)
- **Leave** (maternity, sick …) — access is switched off from the first day and switched on again when the leave ends or HR presses **Back from leave today**.
- **Terminate employment** — an offboarding ticket goes to Engineering at once. The sign-in account is switched off on the last working day. A Super Admin's own access is never switched off by HR.
- Dates are checked every hour, so starts, leave ends and last days take effect automatically.

## For every employee (Me)

- **Home** — company news from HR (pinned first). Some news asks **I have read this**; HR sees who confirmed. The cards show courses to do and, for managers, leave requests to approve.
- **My learning** — courses HR assigned. Open one, press **Start training** (the training opens in a new tab), then answer the questions, tick **I confirm that I completed this training myself** and press **Submit and complete**. The score must reach the course's pass mark; a wrong answer shows how many were right and the person can try again (up to 10 times).
- **Leave** — ask for a **Holiday**, **Day off**, **Sick leave**, **Unpaid leave** or **Other** (Other needs a reason). Only working days (Monday–Friday) count; one day can be a half day. Holidays and days off cannot start in the past; sick leave can be up to 30 days back. Requests may not overlap.
  - The request goes to the person's **manager** first (the manager set on their employee record), then to **HR**. With no manager it goes straight to HR.
  - The person sees their yearly allowance, days used and days left, and can **Cancel** a request that is waiting, or an approved one that has not started.
  - Managers see a **My team** tab with their people's requests: **Approve** sends it to HR; **Not approve** needs a reason. Nobody decides on their own request.
- **Calendar** — the same month calendar as the service portal: events, planned changes and who is away (name and days only). Anyone can add an event; only its author changes it.
- **My details** — the person's employee record (read only; HR changes it) and **My documents** (contract, ID …), each opened with a short download link. Only their own documents are listed.

## For HR

- **Leave requests** — **Waiting for HR** holds requests the manager approved (or with no manager). **Approve** or **Not approve** (a reason is needed). HR can also decide a request that is still waiting for the manager. **Allowances** sets each employee's holiday days a year (20 by default).
- **Courses** — **New course**: title, the training link (https), description, minutes, the pass mark and questions. Each question has its answers (one per line) and the number of the right answer. With no questions the person only confirms completion. Open a course to **Assign** it to people (with an optional due date), see each person's status, score and attempts, **Remove** an unfinished one, edit it or **Archive** it. Employees never see which answer is right.
- **News** — write a post with an optional link, **Pin to the top**, **Employees must confirm they read it**, and an optional publish time (Warsaw time) to schedule it. Posts can be edited or deleted; the list shows how many confirmed they read it.

## Careers

**Careers** (job openings and the website's Careers page) is in the HR portal menu for people with the **careers.manage** permission, with or without the HR permission. See [Careers](help:careers).
