How money comes in, who earns what, and how everybody is paid. Only people with the matching permissions see these numbers.

![Payouts due: what each shop and courier is owed](money-payouts)

## Money in

- **Bank transfer** — the customer transfers the exact total to one of the bank accounts in [Settings](/admin/settings) → Bank accounts, then uploads the receipt. Staff verify it in [Payments](/admin/payments).
- **Online payment** — through the provider set in [Online payment](/admin/online-payment) (telebirr, CBE Birr, cards…). Confirmed automatically when the provider confirms the exact amount.
- **Wallet balance** — customers top up by bank transfer ([Wallet](/admin/wallet), verified like payments) and pay whole orders from the balance.

## What an order contains

- **Products** — each item at the price when ordered (sale price if any).
- **Delivery fee** — calculated by the system: the distance price (base + per km) or the pick-up shop's city price; reduced by the delivery discount for bigger purchases; free above the free-delivery amount; extra shops in one order add a percentage per extra stop. See [Couriers & delivery](help:couriers-delivery).
- **Discount** — a promo code, checked by the system.

## Who earns what

- **Shops** — their products' price minus Abiye's **commission** (default in [Marketplace](/admin/marketplace), or a shop's own %). A shop's own promo code comes off its share; the commission is on the price after the discount.
- **Couriers** — the full delivery fee minus **Abiye's delivery commission** (Delivery settings). Several orders in one trip follow the **Trip pay** rule.
- **Pick-up shops** — a **handling fee** per order collected at their shop (set on the shop).
- **Abiye** — commissions, plus sales of its own products.

The commission % is fixed on each order when it is placed: changing it later does not change old orders.

## Paying shops and couriers

1. Earnings collect during the pay period.
2. On pay day, [Payouts due](/admin/finance) lists who is owed, to which bank account.
3. Finance sends the money and records the payment on the person's page (Payments). They see it in their app.
4. **Bonus or deduction** — recorded with a reason; it is added to or taken from the next payout.
5. A changed bank account is highlighted: check it before paying.

## Refunds

On the order page, **Refunds (money back)**: the amount, the reason, how the money goes back (bank transfer, online payment, or the customer's wallet balance), and optionally take the amount back from the shop that sold it. Revenue goes down by the refund and the customer gets an email.

> Money numbers appear in [Sales reports](/admin/reports) and [Analytics](/admin/analytics). Sales count when the payment is verified.
