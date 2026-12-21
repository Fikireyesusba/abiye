Every order moves through the same steps. The status tells you where it is and who must act next.

![An order's page: status, payment, items, shops and courier](lifecycle-order)

## The steps

1. **Awaiting payment** — the customer placed the order. The items are reserved (stock goes down) for the payment window (Delivery settings → Payment window).
2. **Payment to verify** — the customer uploaded a bank receipt. Staff with *Payments: verify* open [Payments](/admin/payments), compare the receipt with the bank, and **Verify** or **Reject** (with a reason the customer sees). A rejected customer can upload a new receipt.
3. **Expired** — no payment arrived in time. The reserved items go back to stock automatically.
4. **Paid (confirmed)** — the payment is verified. From here the shops and couriers start (see below).
5. **Being prepared (processing)** — the shops accept and pack. Abiye's own items are packed by staff ("Start preparing" → "Packed — hand to courier").
6. **On the way (out for delivery)** — the courier has collected everything.
7. **At the pick-up shop (ready for pickup)** — the courier handed it to the pick-up shop. Both sides enter each other's PIN.
8. **Completed** — the customer collected it with their PIN.
9. **Cancelled** — by the customer (before payment), by staff, or by a shop. If it was paid, a refund is needed ([Money](help:money-flow)).

Online payment and wallet payments skip step 2: the order is paid as soon as the provider confirms the exact amount, or the balance is taken.

## After payment: shops and couriers

1. Each shop in the order gets its part in the Business app and must **accept** it within the time set in [Couriers & delivery](/admin/couriers) → Dispatch → Order timing (default 6 hours). A shop that has not accepted in time is reported to the delivery Telegram group.
2. When **every shop has packed** its part (accepting is not enough), couriers are rung one at a time ([Delivery](help:delivery-flow)). Orders with only Abiye's items start ringing at payment.
3. The courier collects from each shop with a 4-digit code, then hands over at the pick-up shop.
4. If nobody accepts, the order appears in **Waiting for a courier** on [Couriers & delivery](/admin/couriers), where you can assign a courier or ring again.

### Collect at the seller's shop

When every item comes from one shop in the customer's city, the customer can collect it at that shop: free, no courier. The shop packs it and gives it after the customer's PIN.

## What staff can do on an order

- **Verify / Reject payment** (Payments: verify).
- **Accept for the shop** — if a shop cannot use the app.
- **Ring couriers again**, **Change courier**, **Unlock** a courier after too many wrong PINs.
- **Cancel order** — with a reason; stock goes back.
- **Refund** — record money given back ([Money](help:money-flow)).
- **History & internal notes** — every status change, who did it, and notes only staff see.
