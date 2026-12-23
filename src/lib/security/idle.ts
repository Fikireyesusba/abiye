/** Inactivity sign-out (minutes). Shared by the proxy (server check) and the browser timer. */
// Courier and Business apps (agents on the road): signed out only after 48 hours without use.
// Admin portal (internal employees): 3 hours. Lock the screen with your PIN when you step away.
// Customers (website / customer app): 30 days without use.
export const IDLE_MINUTES = { admin: 3 * 60, customer: 30 * 24 * 60, courier: 48 * 60 } as const;
/** How long the activity cookies live: longer than the longest limit, so a visit after the limit still counts as idle. */
export const ACTIVE_COOKIE_DAYS = 60;
/** "20 minutes" / "3 hours" for messages. */
export const idleLabel = (minutes: number) =>
  minutes >= 60 && minutes % 60 === 0 ? `${minutes / 60} hour${minutes === 60 ? "" : "s"}` : `${minutes} minutes`;
/** Last real user activity (ms since epoch), written by the browser timer; readable by the proxy. */
export const ACTIVE_COOKIE = "abiye_active";
/** Session the activity cookie belongs to (set by the proxy, httpOnly). A new sign-in starts fresh. */
export const SESSION_COOKIE = "abiye_sid";
