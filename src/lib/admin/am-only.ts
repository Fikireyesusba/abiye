/** Amharic box default: empty when it only holds the English copy (saved when the box was left empty). Safe in client components. */
export function amOnly(en?: string | null, am?: string | null): string {
  return am && am !== en ? am : "";
}
