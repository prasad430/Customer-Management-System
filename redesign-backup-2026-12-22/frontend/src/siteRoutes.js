import { CAR_ALIASES, carCategoryBySlug, destinationBySlug } from './components/site/lux/data.js'
import { isInternalUrl } from './safeUrl.js'

// Pages that exist whatever the menus say. A menu may point at any of these addresses
// (the admin form suggests them), and they always open.
export const BUILT_IN_PAGES = {
  '/': 'home',
  '/about-us': 'about',
  '/about': 'about',
  '/locations': 'locations',
  '/location': 'locations',
  '/car': 'car',
  '/cars': 'car',
  '/tour': 'tour',
  '/tours': 'tour',
  '/services': 'services',
  '/service': 'services',
  '/book-now': 'book',
  '/request-a-quote': 'quote',
  '/register': 'register',
  '/forgot-password': 'forgot',
  '/account': 'account',
}

// A route without its query, hash, trailing slash or capitals: "/Shimla/?x=1" is "/shimla".
// Percent-encoding is undone first, so "/café" (a menu) and "/caf%C3%A9" (the address bar) are the same route.
export function normalizeRoute(url) {
  const route = url.split(/[?#]/)[0].replace(/\/+$/, '') || '/'
  let decoded = route
  try { decoded = decodeURI(route) } catch { /* not valid percent-encoding: compare it as written */ }
  return decoded.toLowerCase()
}

// Which page a website address shows.
//   a built-in page, or the address of an active menu  -> that page
//   still loading the menus                             -> 'loading' (no flash of "not found")
//   menus cannot be loaded                              -> 'unavailable'
//   anything else                                       -> 'notfound'
// An inactive or deleted menu is not in `menus`, so its address is "not found".
// Pages one level down: /locations/shimla, /cars/self-drive, /tours/goa-tour, /services/car-rental, /book-now/car.
// The page decides whether the name exists (a listing from Content Management may own it).
const SUB_PAGES = new Set(['locations', 'cars', 'tours', 'services', 'book-now'])
export function subPageOf(path) {
  const [, group, name] = normalizeRoute(path).match(/^\/([^/]+)\/([^/]+)$/) ?? []
  return group && SUB_PAGES.has(group) ? { group, name } : null
}

export function resolveRoute(path, menus, { loading = false, error = null } = {}) {
  const here = normalizeRoute(path)
  const menu = menus.find((m) => isInternalUrl(m.menu_url) && normalizeRoute(m.menu_url) === here)
  if (BUILT_IN_PAGES[here]) return { page: BUILT_IN_PAGES[here], menu }
  if (menu) return { page: 'destination', menu }
  if (loading && !menus.length) return { page: 'loading' }
  if (error && !menus.length) return { page: 'unavailable' }
  return { page: 'notfound' }
}

// The one address a page is known by. Older menus point at /about-us, /shimla or /self-drive-cars; those
// open the same pages as /about, /locations/shimla and /cars/self-drive, and the address bar is
// changed to the proper one, so every page has one address and the menu of either kind is "current".
const SECTION_ADDRESS = { '/about-us': '/about', '/location': '/locations', '/car': '/cars', '/tour': '/tours', '/service': '/services' }
export function canonicalRoute(url) {
  const route = normalizeRoute(url)
  if (SECTION_ADDRESS[route]) return SECTION_ADDRESS[route]
  const [, name] = route.match(/^\/([^/]+)$/) ?? []
  if (name && destinationBySlug(name)) return `/locations/${name}`
  const category = name && carCategoryBySlug(CAR_ALIASES[name] ?? name)
  if (category) return `/cars/${category.slug}`
  const [, group, rest] = route.match(/^\/(cars)\/([^/]+)$/) ?? []
  const alias = group && CAR_ALIASES[rest]
  return alias ? `/cars/${alias}` : route
}
