"use server";
import { z } from "zod";
import { getCollectShop, getDeliveryZones, getHouseShopId, getMarketplaceExtraStopPct, getPartnerShops, getPickupShopFees, getProductsByIds, type CollectShop, type DeliveryZone, type PartnerShop } from "@/lib/catalog/queries";
import { getSiteSettings } from "@/lib/catalog/settings";
import { publicImageUrl } from "@/lib/storage";

export interface CartProductView {
  id: string;
  slug: string;
  name_en: string;
  name_am: string;
  price_etb: number;
  sale_price_etb: number | null;
  unit_price_etb: number;
  available: number | null; // null = not stock-tracked
  imageUrl: string | null;
  department: string;
  /** Marketplace shop selling it (null = Abiye). */
  shopId: string | null;
}

export interface CartDetails {
  products: CartProductView[];
  zones: DeliveryZone[];
  /** Pick-up shops where the customer can collect the order (fee for this cart; location for "near me"). */
  partnerShops: PartnerShop[];
  pickupEnabled: boolean;
  deliveryEnabled: boolean;
  freeDeliveryThresholdEtb: number | null;
  /** Lower delivery fee for many items (Super Admin). */
  deliveryDiscounts: { min_amount_etb: number; percent: number }[];
  /** Each extra pickup stop (our office / each shop) adds this % of the delivery price. */
  extraStopPct: number;
  /** Every item comes from this one marketplace shop: the customer may collect there (free, no courier). */
  collectShop: CollectShop | null;
}

const inputSchema = z.object({
  productIds: z.array(z.guid()).max(50),
});

/** Fresh catalog data for the cart page. Read-only; anything missing is no longer for sale. */
export async function getCartDetails(input: unknown): Promise<CartDetails> {
  const { productIds: ids } = inputSchema.parse(input);
  const [products, zones, settings, allPartnerShops, extraStopPct, houseShop, fees] = await Promise.all([
    getProductsByIds([...new Set(ids)]),
    getDeliveryZones(),
    getSiteSettings(),
    getPartnerShops().catch(() => [] as PartnerShop[]),
    getMarketplaceExtraStopPct(),
    getHouseShopId(),
    getPickupShopFees([...new Set(ids)]),
  ]);
  // Pick-up shops priced for this cart: by distance from the selling shop(s) when the Super Admin switched it on.
  const partnerShops = allPartnerShops.map((s) => {
    const f = fees.get(s.id);
    return f ? { ...s, fee_etb: f.fee, km: f.km } : s;
  });
  // "Collect at the shop": only when every item is sold by the same marketplace shop (no Abiye items).
  const shopIds = new Set(products.map((p) => (p.shop_id && p.shop_id !== houseShop ? p.shop_id : "")));
  const only = shopIds.size === 1 ? [...shopIds][0] : "";
  const collectShop = only ? await getCollectShop(only) : null;
  return {
    collectShop,
    products: products.map((p) => ({
      id: p.id,
      slug: p.slug,
      name_en: p.name_en,
      name_am: p.name_am,
      price_etb: p.price_etb,
      sale_price_etb: p.sale_price_etb,
      unit_price_etb: p.effective_price_etb,
      available: p.track_inventory ? p.stock_quantity : null,
      imageUrl: publicImageUrl("product-images", p.images[0]?.storage_path),
      department: p.category.department,
      // Abiye's own products (house shop) are not marketplace items: no extra pickup stop.
      shopId: p.shop_id && p.shop_id !== houseShop ? p.shop_id : null,
    })),
    zones,
    partnerShops,
    pickupEnabled: settings.delivery.pickup_enabled,
    // Home delivery only when it is switched on AND at least one delivery city is active.
    deliveryEnabled: settings.delivery.delivery_enabled && zones.length > 0,
    freeDeliveryThresholdEtb: settings.delivery.free_delivery_threshold_etb,
    deliveryDiscounts: settings.delivery.delivery_discounts ?? [],
    extraStopPct,
  };
}
