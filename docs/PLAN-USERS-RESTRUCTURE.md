# Plan: Users section, shop promotions, order feedback, Excel everywhere (owner document 19.12)

Owner answers (19 Dec): keep in-store history · one "Payouts due" list under Users · shop discounts need Abiye approval ·
order feedback goes to Abiye (and the shop sees feedback on its sales).

## Part 1 — Smaller items (done: migration 0147)
1. **Remove In-store sales**: the admin page, menu entry, recording action and `orders.manage` link go. Past in-store
   sales stay in Orders, Analytics and Sales reports (marked "In store"). The database function is revoked (no new ones).
2. **Knowledge base categories**: a managed list (English / Amharic name, order, on/off) under Knowledge base →
   Categories; articles pick a category from the list; the customer Knowledge base groups by it.
3. **Order feedback**: on a completed order the customer gives stars (1–5) + a comment → **Send**. One per order,
   editable for 7 days. Admin: Reviews → "Order feedback" tab (filter by stars / shop / date). Shop: Business app →
   "Customer feedback" (feedback on orders with its items; customer name hidden). Product reviews stay as they are.

## Part 2 — Users section (admin portal re-organised) (done, no migration)
- New menu group **Users**: Customers · Staff · Couriers · Shops · Shop users — each a list with account status
  (active / pending / deactivated) and an **Add new** tab. Plus **Payouts due** (who is owed; open → pay in their account)
  and **Expiring documents** (every document type, every account).
- **Every account page** has the same tabs where they apply, each shown only with the right permission:
  Profile · Orders / Deliveries / Shop orders · **Payments & billing** (courier: earnings, payouts; shop: earnings,
  payouts, commission, licences, invoices) · **Documents** · **HR** (staff, couriers) · Support · Devices · Activity · Manage.
- **Shop account**: every shop setting editable by admin (details, city, pickup/selling, commission, opening hours,
  map, team, products link, Telegram).
- **Shops & marketplace** keeps: Product approvals, Applications, **Marketplace** (default commission, extra stop %,
  selling on/off). Vehicles move to Delivery → Vehicles.
- Removed from the menu (old links open the new place): App users, Partner shops, Billing, Shop & courier payments,
  HR, Documents & vehicles, Signed-in users stays under Security.

## Part 3 — Shops promote their products (done: migration 0148)
- Business app → **Promotions**: the shop creates a promo code for its own products (% or ETB off, start/end dates).
  Status: waiting for approval → approved (live) / rejected with reason / ended. A discount without a code is the
  product's sale price (already in My products, with Abiye's product approval).
- Abiye staff approve under Promotions → "Shop promotions". The discount comes off the **shop's share** (Abiye's
  commission is on the discounted price). Prices are checked in `create_order` as now (never the browser).

## Part 4 — Excel everywhere ✅ (0149)
- Owner's choice: all Excel files are made on **Reports → Excel exports** (not a button on every page): one export per
  feature/service, grouped like the admin menu.
- **One account / one shop — everything**: enter a User ID (or choose a shop) → one workbook, one sheet per section
  (a customer: profile, orders, items, payments, refunds, wallet, discounts, feedback, reviews, tickets, sign-ins,
  devices, activity; couriers, shop users and staff get their deliveries/earnings, shop, HR, documents, permissions).

Each part: migration (if any) + db tests + e2e, then the owner pastes the SQL.
