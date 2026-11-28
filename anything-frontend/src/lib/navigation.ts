/**
 * Decides the header's left control from the URL alone: the burger on every
 * menu destination and on the direct detail page of one, a back arrow on
 * everything deeper or secondary (create forms, settings, sub-pages of a
 * detail). Kept in one place so pages can't drift apart the way they did when
 * each set its own arrow.
 */

/** Pages the drawer links to, plus the account page reached from its footer. */
const MENU_PATHS = new Set([
  "/",
  "/lists",
  "/notes",
  "/recipes",
  "/food-plans",
  "/bills",
  "/renovation",
  "/inventory",
  "/households",
  "/notifications",
  "/shopping-lists",
  "/profile",
  "/admin/invite",
  "/admin/search-index",
]);

/** A section's own detail page (`/lists/12`, `/inventory/boxes/3`) keeps the burger. */
const MENU_DETAIL_PATTERNS = [
  /^\/(lists|notes|recipes|food-plans|bills|renovation|households|shopping-lists)\/\d+$/,
  /^\/inventory\/(items|boxes|places)\/\d+$/,
];

/**
 * URL segments that group pages but have no page of their own, so the parent
 * of `/renovation/1/rooms/5` is `/renovation/1`, not a 404 at `.../rooms`.
 */
const NON_PAGE_PATTERNS = [
  /^\/inventory\/(items|boxes|places)$/,
  /^\/renovation\/\d+\/rooms$/,
  /^\/households\/\d+\/(lists|recipes)$/,
  /^\/admin\/recipes$/,
];

function trimTrailingSlash(pathname: string): string {
  return pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
}

function parentOf(pathname: string): string {
  const cut = pathname.lastIndexOf("/");
  return cut <= 0 ? "/" : pathname.slice(0, cut);
}

/**
 * The fallback href for the header's back arrow, or `null` when the page shows
 * the burger instead. The href is only used when there is no in-app history to
 * go back through (see `useSmartBack`).
 */
export function backHrefFor(rawPathname: string): string | null {
  const pathname = trimTrailingSlash(rawPathname);
  if (MENU_PATHS.has(pathname)) return null;
  if (MENU_DETAIL_PATTERNS.some((p) => p.test(pathname))) return null;

  let parent = parentOf(pathname);
  while (NON_PAGE_PATTERNS.some((p) => p.test(parent))) {
    parent = parentOf(parent);
  }
  return parent;
}
