/** Short phone-notification texts for customer events, per device language. Plain text (no HTML). */
import { formatETB, toSantim } from "@/lib/money";

export interface PushMessage {
  title: string;
  body: string;
  url: string;
  tag: string;
}

type Locale = "en" | "am";
const money = (v: unknown, l: Locale) => (v === undefined || v === null ? "" : formatETB(toSantim(Number(v)), l));

export function buildPush(event: string, p: Record<string, unknown>, locale: Locale, business: string): PushMessage | null {
  const n = String(p.order_number ?? "");
  const order = typeof p.order_id === "string" ? `/order-success/${p.order_id}` : null;
  const am = locale === "am";
  const total = money(p.total_etb, locale);
  const m = (en: [string, string], amh: [string, string], url: string | null): PushMessage | null =>
    url ? { title: am ? amh[0] : en[0], body: am ? amh[1] : en[1], url, tag: `${event}:${n}` } : null;

  switch (event) {
    // Courier app: new delivery / ready for pickup (title and body come from the courier notification).
    case "courier_alert":
      return { title: String(p.title ?? "New delivery"), body: String(p.body ?? ""), url: "/courier", tag: `courier:${String(p.notification_id ?? "")}` };
    case "customer_order_placed":
      return m([`Order ${n} placed`, `Please pay ${total} by bank transfer and upload your receipt.`],
        [`ትዕዛዝ ${n} ገብቷል`, `እባክዎ ${total} በባንክ ያስተላልፉ እና ደረሰኝ ይጫኑ።`], order);
    case "customer_order_confirmed":
      return m([`Payment received ✓`, `Order ${n} is confirmed. We are preparing it.`],
        [`ክፍያ ተረጋግጧል ✓`, `ትዕዛዝ ${n} ጸድቋል። እያዘጋጀን ነው።`], order);
    case "customer_order_payment_rejected":
      return m([`Payment not verified — order cancelled`, `Order ${n}${p.note ? `: ${String(p.note).slice(0, 80)}` : " was cancelled."}`],
        [`ክፍያ አልተረጋገጠም — ትዕዛዝ ተሰርዟል`, `ትዕዛዝ ${n}${p.note ? `፦ ${String(p.note).slice(0, 80)}` : " ተሰርዟል።"}`], order);
    case "customer_order_refunded":
      return m([`Refund for order ${n}`, `We refunded ${money(p.amount_etb, "en")}.`], [`ተመላሽ ገንዘብ`, `ለትዕዛዝ ${n} ገንዘብ መልሰናል።`], order);
    case "customer_order_ready_for_pickup":
      return m([`Ready for pickup`, `Order ${n} is ready at our shop.`], [`ለመውሰድ ዝግጁ ነው`, `ትዕዛዝ ${n} በሱቃችን ዝግጁ ነው።`], order);
    case "customer_order_out_for_delivery":
      return m([`On its way 🚚`, `Order ${n} is out for delivery. Your delivery PIN is on your order page.`], [`በመንገድ ላይ ነው 🚚`, `ትዕዛዝ ${n} እየደረሰ ነው። የማድረሻ ፒንዎ በትዕዛዝ ገጽዎ ላይ ነው።`], order);
    case "customer_order_completed":
      return m([`Order ${n} completed`, `Thank you for shopping with ${business}!`], [`ትዕዛዝ ${n} ተጠናቋል`, `ከ${business} ስለገዙ እናመሰግናለን!`], order);
    case "customer_order_accepted":
      return m([`Order ${n} accepted ✓`, `The shop accepted your order and is preparing it. A courier is being arranged.`],
        [`ትዕዛዝ ${n} ተቀብሏል ✓`, `ሱቁ ትዕዛዝዎን ተቀብሎ እያዘጋጀ ነው። መልእክተኛ እየተመደበ ነው።`], order);
    case "customer_order_courier": {
      const who = String(p.courier_name ?? "").trim();
      return m([`Courier assigned`, `${who || "An Abiye courier"} will deliver order ${n}.`],
        [`መልእክተኛ ተመድቧል`, `ትዕዛዝ ${n}ን ${who || "የአቢዬ መልእክተኛ"} ያደርሳል።`], order);
    }
    case "customer_order_cancelled": {
      const note = p.note ? String(p.note).slice(0, 100) : "";
      return m([`Order ${n} cancelled`, note ? `${note} You will be refunded if you paid.` : `Contact us if you already paid.`],
        [`ትዕዛዝ ${n} ተሰርዟል`, note ? `${note} ከከፈሉ ገንዘብዎ ይመለሳል።` : `አስቀድመው ከፍለው ከሆነ ያግኙን።`], order);
    }
    case "customer_order_expired":
      return m([`Order ${n} expired`, `We did not receive the payment in time. You can order again.`], [`ትዕዛዝ ${n} ጊዜው አልፏል`, `ክፍያው በጊዜው አልደረሰም። እንደገና ማዘዝ ይችላሉ።`], order);
    case "customer_ticket_update":
      return {
        title: am ? `የድጋፍ ጥያቄ ${String(p.number)}` : `Support ticket ${String(p.number)}`,
        body: p.message ? String(p.message).slice(0, 100) : (am ? "ሁኔታው ተቀይሯል።" : `Status: ${String(p.status ?? "").replaceAll("_", " ")}`),
        url: `/support/${String(p.ticket_id)}`,
        tag: `${event}:${p.number}`,
      };
    case "customer_topup_verified":
      return { title: am ? "ቀሪ ሂሳብ ተሞልቷል ✓" : "Balance topped up ✓", body: am ? `+${money(p.amount_etb, locale)} — ቀሪ ሂሳብ ${money(p.balance_etb, locale)}` : `+${money(p.amount_etb, locale)} — balance ${money(p.balance_etb, locale)}`, url: "/account/wallet", tag: `${event}:${p.topup_number}` };
    case "customer_topup_rejected":
      return { title: am ? "የመሙላት ጥያቄ አልተረጋገጠም" : "Top-up not verified", body: String(p.note ?? (am ? "እባክዎ ደረሰኙን ያረጋግጡ።" : "Please check the receipt.")).slice(0, 100), url: "/account/wallet", tag: `${event}:${p.topup_number}` };
    case "customer_promo_gift": {
      const off = p.discount_type === "percent" ? `${Number(p.discount_value)}%` : money(p.discount_value, locale);
      return {
        title: am ? `ለእርስዎ ብቻ፦ ${off} ቅናሽ 🎁` : `A discount just for you: ${off} off 🎁`,
        body: am ? `ኮድ ${String(p.code)} — በክፍያ ጊዜ ያስገቡ።` : `Code ${String(p.code)} — enter it at checkout.`,
        url: "/account/offers",
        tag: `${event}:${p.code}`,
      };
    }
    case "customer_identity_approved": {
      // Selfie / ID document approved (0152); the link opens the right app (customer site, courier app or Business app).
      const base = p.app === "courier" ? "/courier" : p.app === "shop" ? "/business" : "";
      const selfie = p.part === "selfie";
      if (p.verified) {
        const next = p.app === "courier" ? ["You can go on duty and take deliveries.", "አሁን ሥራ መጀመር እና ማድረስ ይችላሉ።"]
          : p.app === "shop" ? ["You can use Abiye Business again.", "አቢዬ ቢዝነስን እንደገና መጠቀም ይችላሉ።"] : ["You can order again.", "አሁን ማዘዝ ይችላሉ።"];
        return { title: am ? "ማንነትዎ ተረጋግጧል ✓" : "Identity verified ✓", body: am ? `ሰልፊዎ እና መታወቂያዎ ጸድቀዋል። ${next[1]}` : `Your selfie and ID document are approved. ${next[0]}`,
          url: base || "/", tag: `${event}:${String(p.check_id ?? "")}` };
      }
      const other = selfie ? ["ID document", "መታወቂያ ሰነድዎን"] : ["selfie", "ሰልፊዎን"];
      const body = p.other_status === "pending"
        ? (am ? `${other[1]} አሁንም እያረጋገጥን ነው።` : `We are still checking your ${other[0]}.`)
        : (am ? `አሁን ${other[1]} ይላኩ።` : `Now send your ${other[0]} to finish.`);
      return { title: am ? (selfie ? "ሰልፊዎ ጸድቋል ✓" : "መታወቂያ ሰነድዎ ጸድቋል ✓") : (selfie ? "Selfie approved ✓" : "ID document approved ✓"), body,
        url: `${base || "/account"}/verification`, tag: `${event}:${String(p.check_id ?? "")}` };
    }
    case "customer_identity_rejected": {
      // Selfie / ID document not accepted (0153): the reason (shortened) and "send a new one".
      const base = p.app === "courier" ? "/courier" : p.app === "shop" ? "/business" : "/account";
      const selfie = p.part === "selfie";
      const note = String(p.note ?? "").trim();
      const why = note ? (note.length > 90 ? `${note.slice(0, 89)}…` : note) : "";
      return {
        title: am ? (selfie ? "ሰልፊዎ አልተቀበለም" : "መታወቂያ ሰነድዎ አልተቀበለም") : (selfie ? "Selfie not accepted" : "ID document not accepted"),
        body: am ? `${why ? `ምክንያት፦ ${why}። ` : ""}እባክዎ አዲስ ${selfie ? "ሰልፊ" : "መታወቂያ ሰነድ"} ይላኩ።`
          : `${why ? `Reason: ${why}. ` : ""}Please send a new ${selfie ? "selfie" : "ID document"}.`,
        url: `${base}/verification`, tag: `${event}:${String(p.check_id ?? "")}`,
      };
    }
    case "customer_back_in_stock":
      return typeof p.slug === "string"
        ? { title: am ? "እንደገና ተገኝቷል" : "Back in stock", body: am ? `${String(p.name_am || p.name)} አሁን ይገኛል።` : `${String(p.name)} is available again.`, url: `/products/${encodeURIComponent(p.slug)}`, tag: `${event}:${p.slug}` }
        : null;
    default:
      return null;
  }
}
