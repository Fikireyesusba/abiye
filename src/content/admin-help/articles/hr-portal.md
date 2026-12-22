The HR portal is a separate website for the HR team (hr.abiye.site). This page is for the Super Admin: it shows the portal's address and who may use it, and holds the ticket templates the portal sends to Engineering.

![HR portal](hr-portal)

- **Address** — the HR portal's own address. Until `HR_HOST` is set in Vercel, the portal opens at **/hr** on the admin addresses.
- **Who can use it** — everyone whose permission set (or own permissions) includes **HR** (hr.manage). Change this on **Permission sets**. People without it see "No access to HR" in the portal.
- **Ticket templates for Engineering** — one each for **Onboarding**, **Offboarding (termination)**, **Leave starts** and **Back from leave**. Press **Edit**, change the **Title**, **Ticket text** or **Priority**, then **Save template**.
  - Placeholders such as `{name}`, `{job_title}`, `{department}`, `{manager}`, `{start_date}` or `{last_day}` are filled in with the employee's details.
  - Untick **Create this ticket** to stop that ticket being created.

## What the HR portal does

- **People** — every employee as a card: photo, name, role / title, level, department, manager, status. There are tabs (Everyone, Onboarding, On leave, Leaving, Left), a search box and filters.
- **Employee page** — about, employment type and dates, working hours, contact details, LinkedIn, direct reports, the sign-in account (User ID) and the history.
- **Onboard** — HR enters the new person, their start / end date and the type of employment (Permanent, Temporary, Contract, Intern). An onboarding ticket goes to Engineering, who create the sign-in account. HR then links it by User ID.
- **Leave** (maternity, sick …) — access is switched off from the first day and switched on again when the leave ends or HR presses **Back from leave today**.
- **Terminate employment** — an offboarding ticket goes to Engineering at once. The sign-in account is switched off on the last working day. A Super Admin's own access is never switched off by HR.
- Dates are checked every hour, so starts, leave ends and last days take effect automatically.
