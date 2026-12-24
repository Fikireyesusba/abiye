The service portal is where every ticket lives: staff incidents, requests and changes, and the tickets from customers, couriers and shops. It has its own address (service.abiye.site) and its own menu. In the admin portal, **Service portal** in the menu opens it.

![Service portal dashboard](service-dashboard)

## Signing in

- Same email as the admin portal, but its **own Service portal password**, then a **6-digit code sent to the work email**, then the 6-digit authenticator code. Nobody sets their own: Engineering or a Super Admin creates, resets, unlocks and removes it on **System → Portal sign-ins** in the admin portal.
- **3 wrong passwords within 10 minutes lock it.** A ticket for the technical team is opened in the person's name; its number is shown on the sign-in page.
- Signing in to the service portal does **not** sign you out of the admin portal, and the other way round.
- The service portal has no **Help** button; this help stays in the admin portal.
- Until `SERVICE_HOST` is set in Vercel, the portal opens at **/service** on the admin addresses.
- The old admin addresses (Support tickets, Ticket queues, Internal requests) still work: they forward to the service portal.

## Record types and numbers

| Type | Number | Who opens it | Use it for |
|---|---|---|---|
| **Incident** | `INC-001234` | Staff only | Something is broken or not working as it should. |
| **Request** | `REQ-001234` | Staff, customers, couriers, shops | Asking for something: a device, access, information, a payout change. Every customer, courier and shop ticket is a request. |
| **Change** | `CHG-001234` | Staff only | A planned change to a system. |

- Old numbers (`IT-…`, `T-…`) are kept. The record shows "was IT-1005", and the search box finds old numbers too.
- Type a number in the search box at the top to open the record directly.
- A customer's request that turns out to be a broken system: on the ticket, use **Raise an incident**. The incident and the request are linked both ways.

## Creating a record

**Create new** (in the menu) → choose Incident, Request or Change. The Incidents, Requests and Changes lists have no "New" button.

- **Every record:** short description, description, assignment group (leave empty and the service desk assigns it).
- **Incident and change:** affected service, **impact** and **urgency**. The priority comes from both:

| Impact \ Urgency | High | Medium | Low |
|---|---|---|---|
| Critical | P1 | P2 | P3 |
| High | P2 | P3 | P4 |
| Moderate / Low | P3 | P4 | P4 |

- Resolution targets: **P1 4 hours, P2 8 hours, P3 3 days, P4 5 days.** Past the target, the list shows **Overdue** in red and the dashboard counts it.
- **Change:** change type (Standard, Normal, Emergency), risk, planned start and end (Warsaw time), and an implementation plan, a back-out plan and a test plan (all required).

![New change](service-new-change)

## The requester card

Every record shows who asked: name, type (staff, customer, courier, shop user), User ID, job title, department and manager for staff, the shop for shop users, orders for customers, email and phone, and their other tickets.

## Resolving and closing

A record can only be resolved or closed with a **resolution code** and **resolution notes** (at least 10 characters). Resolved and Closed are no longer in the plain status list.

- Codes: Solved (permanently), Solved (workaround), Information provided, Request fulfilled, Not reproducible, Duplicate, No action needed, Cancelled.
- For customer, courier and shop tickets the notes are **sent to the requester** as the answer.
- **Resolved:** the requester can still reopen it. **Closed:** final.
- Reopening a record clears its resolution.
- A requester who closes their own ticket gets "Closed by the requester". Tickets closed by the system get "Closed automatically".

## Changes

Assess → Authorize → Scheduled → Implement → Review → Closed.

- **Standard** changes skip Authorize (they are pre-approved).
- **Normal** and **Emergency** changes wait at Authorize for a **change approver**: someone with **Approve changes** (changes.approve) on their permission set or own permissions, who did not open the change. They see them on **Change approvals**. **Approve change** moves it to Scheduled; **Send back** (a reason is required) returns it to Assess.
- After Review, close it with Successful, Successful with issues or Unsuccessful (backed out). It can be closed as **Cancelled** at any step before that.

## Lists

**Incidents**, **Requests** and **Changes** each have tabs: Open, Resolved & closed, Everything; and All, Assigned to me, Unassigned, Opened by me. Customer tickets also stay in **Ticket queues** and **Customer tickets**.

## Calendar

**Calendar** in the menu: a month view that every employee sees (also in the HR portal under Me → Calendar).

- **Changes** — every planned change (`CHG-`) on its planned dates, with its phase; click it to open the change.
- **Events** — meetings, maintenance, releases, trainings, outages. **Add an event**: title, type, start and end (or **All day**), place and notes. Only whoever added an event (or the Super Admin) can edit or delete it.
- **Away** — approved leave: only the name and the days, never the reason.
- Use the filter (All, Changes, Events, Away), the arrows to change month, and **Today**. Click a day to see everything on it.

## Team chat

**Team chat** at the top of the menu opens Abiye Chat inside the service portal: channels, groups and direct messages (see **Team chat**). Everyone on the office staff can sign in to the service portal for the chat, also without ticket work — they then see only **Team chat**. Its menu item shows how many messages are unread, and a short tone plays when a colleague writes (switch it off in the chat side bar).
