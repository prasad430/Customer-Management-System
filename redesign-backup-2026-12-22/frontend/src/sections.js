// The parts of the public website whose content is managed, and which of them a page belongs to.
import { routeOf } from './menuRoles.js'
import { BUILT_IN_PAGES, canonicalRoute, normalizeRoute } from './siteRoutes.js'

// `item`: what a sub-page of this section is called.
export const SECTIONS = [
  { id: 'home', name: 'Home', route: '/' },
  { id: 'about', name: 'About Us', route: '/about-us', aliases: ['/about'] },
  { id: 'location', name: 'Location', route: '/location', item: 'location', aliases: ['/locations'] },
  { id: 'car', name: 'Car', route: '/car', item: 'car service', aliases: ['/cars'] },
  { id: 'tour', name: 'Tour', route: '/tour', aliases: ['/tours'] },
  { id: 'services', name: 'Services', route: '/services', aliases: ['/service'] }, // either address is this page
  { id: 'book', name: 'Book Now', route: '/book-now' },
  { id: 'quote', name: 'Request a Quote', route: '/request-a-quote' },
]
export const sectionById = (id) => SECTIONS.find((s) => s.id === id)
// Whether an address (already normalised) is this section's main page.
const leadsTo = (section, route) => section.route === route || Boolean(section.aliases?.includes(route))
// The main menu that leads to a section's main page, if there is one.
export const menuOf = (section, menus) => menus.find((m) => !m.parent_menu_id && leadsTo(section, routeOf(m)))

export const BLOCK_TYPES = [
  { value: 'hero', label: 'Page heading', hint: 'The top of the page: heading, introduction and main pictures.' },
  { value: 'text', label: 'Text and images', hint: 'A further part of the page.' },
  { value: 'banner', label: 'Promotional banner', hint: 'A picture across the page with a heading and a button.' },
  { value: 'card', label: 'Card', hint: 'A featured property, tour package or service. Cards stand side by side.' },
] // listings ("item") have their own form
// The sections that hold listings: items with a card in the section's grid and a page of their own.
export const LISTINGS = {
  location: {
    prefix: 'locations', noun: 'location', add: 'Add New Location', inMenu: true,
    fields: [{ key: 'address', label: 'Address / location information' }],
  },
  car: {
    prefix: 'cars', noun: 'car', add: 'Add New Car', inMenu: true,
    fields: [
      { key: 'category', label: 'Vehicle category' },
      { key: 'seats', label: 'Seating capacity', type: 'number' },
      { key: 'availability', label: 'Availability', options: [['', 'Not shown'], ['available', 'Available'], ['unavailable', 'Unavailable']] },
    ],
  },
  tour: {
    prefix: 'tours', noun: 'tour package', add: 'Add New Tour Package', inMenu: false,
    fields: [{ key: 'destination', label: 'Destination' }, { key: 'duration', label: 'Duration' }],
  },
  services: { prefix: 'services', noun: 'service', add: 'Add New Service', inMenu: false, fields: [] },
}
export const isListing = (block) => block.section_type === 'item'

// { section, slug } for an address of the form /locations/<slug>, /cars/<slug>, ...
export function listingAddress(path) {
  const [, prefix, slug] = normalizeRoute(path).match(/^\/([^/]+)\/([^/]+)$/) ?? []
  const section = Object.keys(LISTINGS).find((key) => LISTINGS[key].prefix === prefix)
  return section ? { section, slug } : null
}

// The listing whose page is at this address: its own address, or /<prefix>/<slug>.
export function listingAt(path, blocks) {
  const here = normalizeRoute(path)
  const items = blocks.filter(isListing)
  const address = listingAddress(path)
  return items.find((i) => i.url.startsWith('/') && normalizeRoute(i.url) === here)
    ?? items.find((i) => address && i.section_name === address.section && i.slug === address.slug)
    ?? null
}

export const blockTypeLabel = (value) => BLOCK_TYPES.find((t) => t.value === value)?.label ?? value

// The menu that leads to an address, by its own address or by the proper one (a menu at /shimla leads to
// /locations/shimla too: the page is shown, and its content kept, at the proper address).
const menuAt = (here, menus) => menus.find((m) => routeOf(m) === here)
  ?? menus.find((m) => routeOf(m) && canonicalRoute(routeOf(m)) === here)

// { section, pageKey } for a public address, or null for a page that has no managed content.
// pageKey is '' for a section's main page and the menu's id for a page of its own menu.
export function pageOf(path, menus) {
  const here = normalizeRoute(path)
  if (here === '/customers' || here === '/admin' || here.startsWith('/admin/')) return null
  const own = SECTIONS.find((s) => leadsTo(s, here))
  if (own) return { section: own.id, pageKey: '' }
  if (BUILT_IN_PAGES[here]) return null
  const listing = listingAddress(here)
  if (listing) {
    // a menu may also lead to a listing's page: then the page has that menu's blocks too
    const linked = menuAt(here, menus)
    return { section: listing.section, pageKey: linked?.menu_id ?? '' }
  }
  const menu = menuAt(here, menus)
  if (!menu) return null
  const parent = menus.find((m) => m.menu_id === menu.parent_menu_id)
  const under = parent && SECTIONS.find((s) => leadsTo(s, routeOf(parent)) && s.id !== 'home')
  return { section: under?.id ?? 'location', pageKey: menu.menu_id } // any other place is a location
}

// The menus that are sub-pages of a section, in the order given.
export function subPages(sectionId, menus) {
  return menus.filter((m) => {
    const route = routeOf(m)
    if (!route) return false
    const page = pageOf(route, menus)
    return page?.section === sectionId && page.pageKey === m.menu_id
  })
}

// The public address of a page. A page whose menu is not on the website (inactive, or deleted) gets
// an address that no page has, so it is never mistaken for the section's main page.
export function pathOf(sectionId, pageKey, menus) {
  if (!pageKey) {
    const section = sectionById(sectionId)
    if (!section) return '/'
    const menu = menuOf(section, menus)
    return (menu && routeOf(menu)) || section.route
  }
  const menu = menus.find((m) => m.menu_id === pageKey)
  return (menu && routeOf(menu)) || `/unlisted-page/${encodeURIComponent(pageKey)}`
}
