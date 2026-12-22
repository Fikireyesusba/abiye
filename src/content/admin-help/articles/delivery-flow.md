How an order gets from the shops to the customer: shop acceptance, courier ringing, distance and pick-up shops.

![Couriers & delivery: orders waiting for a courier and couriers on duty](delivery-dispatch)

## Customers choose a pick-up point

Home delivery is switched off. At checkout the customer taps one of the **pick-up points** (partner shops marked "Pickup point"), shown as cards with the city, distance and delivery price; the chosen card opens its address, opening hours, phone and map link. "Use my current location" sorts the cards by distance on the customer's phone, marks the nearest and chooses it (the location is never sent to us).

## How the delivery price is calculated

- **By distance** (when switched on by the Super Admin): base + price per km × distance from the farthest selling shop to the pick-up shop, between a minimum and maximum. The distance is a straight line × the **road factor** (default 1.3).
- **By city** (when distance pricing is off, or a shop has no saved location): the pick-up shop's city price.
- Then: the discount for bigger purchases, free delivery above an amount, and an extra % for each extra shop stop.

## Couriers

1. A courier taps **Start work** in the courier app. The phone's location is required; without it they cannot work. The app plays the going-online sound; **Go off duty** plays the going-offline sound ([App sounds](help:app-sounds)).
2. While on duty the phone sends its location about once a minute. If location is turned off, the app is blocked until it is back on.
3. Changing phones: the new phone takes over as soon as it sends its location (the courier opens the app on it).

## Who is rung

When **every shop has packed** its part (pressed **Packed** in the Business app), couriers are rung **one at a time**. Accepting the order is not enough — no courier is rung while a shop is still preparing:

1. Only couriers on duty, with a fresh location, **within the ring distance** (default 10 km) of a shop the order is collected from.
2. Free couriers first, then couriers idle for a long time, then the **nearest** to the shop.
3. The courier's phone rings (the new-delivery ringtone). Each courier has a few minutes (ring time) to accept. Declined or not answered → the next courier.
4. Nobody left → the order waits in **Waiting for a courier** (Couriers & delivery → Dispatch) and the delivery Telegram group is told.

Change these numbers in Couriers & delivery → Dispatch ([how](help:couriers-delivery)).

## Collect and hand over

- Once a courier accepts, Google Maps opens by itself with directions to the shop. Back in the app, Home shows the route to the next shop to collect from (then to the pick-up shop) and a **Navigate** button to open Google Maps again.

- At each selling shop, the courier tells the shop a 4-digit code.
- At the pick-up shop, the courier and the shop enter each other's PIN.
- The customer collects with their own PIN.
- Too many wrong PINs lock the order: staff **Unlock** it on the order page.

## Watching deliveries

- [Couriers & delivery](/admin/couriers) → **Map** shows couriers on duty, shops, and each courier's road to the shop.
- [Delivery monitor](/admin/delivery-monitor) lists late and locked deliveries and sends alerts.
