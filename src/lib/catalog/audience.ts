/** Who a product is for (optional). Women / Men filters also show Unisex; Kids shows kids' products. */
export const AUDIENCES = ["women", "men", "unisex", "kids"] as const;
export type Audience = (typeof AUDIENCES)[number];
/** The customer filter chips (Unisex is not a chip: it shows under Women and under Men). */
export const AUDIENCE_FILTERS = ["women", "men", "kids"] as const;
export type AudienceFilter = (typeof AUDIENCE_FILTERS)[number];
export const isAudienceFilter = (v: unknown): v is AudienceFilter => AUDIENCE_FILTERS.includes(v as AudienceFilter);
/** Staff and shop forms (English; the Business app translates these through its dictionary). */
export const AUDIENCE_LABEL: Record<Audience, string> = {
  women: "Women", men: "Men", unisex: "Unisex (women and men)", kids: "Kids",
};
/** Which product values match a customer filter. */
export const audienceMatches = (f: AudienceFilter): Audience[] => (f === "kids" ? ["kids"] : [f, "unisex"]);
