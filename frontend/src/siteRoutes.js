import { isInternalUrl } from './safeUrl.js'

// Pages that exist whatever the menus say. A menu may point at any of these addresses
// (the admin form suggests them), and they always open.
export const BUILT_IN_PAGES = {
  '/': 'home',
  '/about-us': 'about',
  '/car': 'car',
  '/tour': 'tour',
  '/book-now': 'book',
  '/request-a-quote': 'quote',
  '/register': 'register',
  '/forgot-password': 'forgot',
  '/account': 'account',
}

// Addresses that are one page written two ways: the Services menu is stored as "/Service" (and a menu
// written "/services" is just as valid), so either address opens it and marks its menu as current.
const SAME_PAGE = { '/services': '/service' }

// A route without its query, hash, trailing slash or capitals: "/Shimla/?x=1" is "/shimla".
// Percent-encoding is undone first, so "/café" (a menu) and "/caf%C3%A9" (the address bar) are the same route.
export function normalizeRoute(url) {
  const route = url.split(/[?#]/)[0].replace(/\/+$/, '') || '/'
  let decoded = route
  try { decoded = decodeURI(route) } catch { /* not valid percent-encoding: compare it as written */ }
  const lower = decoded.toLowerCase()
  return SAME_PAGE[lower] ?? lower
}

// Which page a website address shows.
//   a built-in page, or the address of an active menu  -> that page
//   still loading the menus                             -> 'loading' (no flash of "not found")
//   menus cannot be loaded                              -> 'unavailable'
//   anything else                                       -> 'notfound'
// An inactive or deleted menu is not in `menus`, so its address is "not found".
export function resolveRoute(path, menus, { loading = false, error = null } = {}) {
  const here = normalizeRoute(path)
  const menu = menus.find((m) => isInternalUrl(m.menu_url) && normalizeRoute(m.menu_url) === here)
  if (BUILT_IN_PAGES[here]) return { page: BUILT_IN_PAGES[here], menu }
  if (menu) return { page: 'destination', menu }
  if (loading && !menus.length) return { page: 'loading' }
  if (error && !menus.length) return { page: 'unavailable' }
  return { page: 'notfound' }
}
