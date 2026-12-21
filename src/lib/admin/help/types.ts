import type { AdminGroup, Permission } from "@/lib/auth/permissions";

/** One admin help article (`src/content/admin-help/manifest.json` + `articles/<slug>.md`). */
export interface HelpArticleMeta {
  slug: string;
  title: string;
  /** Menu group it sits under in the help center; "How it works" = system overviews. */
  group: AdminGroup | "How it works";
  /** The menu section it explains (an `ADMIN_ROUTES` href). Visible to whoever can open that section. */
  route?: string;
  /** Other addresses that open this article from the Help button (pages reached from the section). */
  also?: string[];
  /** Overview articles without a route: who may read it (any staff when missing). */
  anyOf?: Permission[];
  summary: string;
  /** Code this article describes: when any of it changes, the article must be reviewed (tests/unit/admin-help.test.ts). */
  sources: string[];
  /** Screenshots taken by `npm run help:screens` (admin address path, optional click before the shot). */
  shots: { name: string; path: string; click?: string }[];
}
