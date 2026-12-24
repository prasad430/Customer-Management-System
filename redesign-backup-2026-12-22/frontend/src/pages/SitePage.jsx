import { useEffect } from 'react'
import ItemPage from '../components/site/ItemPage.jsx'
import SiteLayout from '../components/site/SiteLayout.jsx'
import { BookingLux, QuoteLux } from '../components/site/lux/BookingPages.jsx'
import { CAR_PAGES, CarsLux } from '../components/site/lux/CarPages.jsx'
import { listingFor } from '../components/site/lux/cms.js'
import {
  CAR_ALIASES, carCategoryBySlug, destinationBySlug, serviceBySlug, tourBySlug,
} from '../components/site/lux/data.js'
import HomeLux from '../components/site/lux/HomeLux.jsx'
import { AboutLux, LocationDetail, LocationsLux } from '../components/site/lux/PlacePages.jsx'
import { ServiceDetail, ServicesLux, ToursLux, TourDetail } from '../components/site/lux/TourServicePages.jsx'
import {
  AccountPage, DestinationPage, ForgotPasswordPage, LoadingPage,
  NotFoundPage, RegisterPage, ServiceItemPage, SubmenuPage, UnavailablePage,
} from '../components/site/pages.jsx'
import { useContent, useLookup } from '../components/site/useContent.js'
import { useMenus } from '../components/site/useMenus.js'
import { routeOf } from '../menuRoles.js'
import { listingAt, isListing, pageOf, sectionById } from '../sections.js'
import { SITE_NAME } from '../siteInfo.js'
import { replace } from '../router.jsx'
import { canonicalRoute, normalizeRoute, resolveRoute, subPageOf } from '../siteRoutes.js'

// What the page is called: the menu's own name when a menu leads here, so renaming the menu
// renames the page.
const DEFAULT_TITLES = { about: 'About Us', locations: 'Locations', car: 'Cars', tour: 'Tours', services: 'Services',
  book: 'Book Now', quote: 'Request a Quote', register: 'Register', account: 'My account', forgot: 'Forgot password' }
// Submenus of these pages are kinds of that service, not places to stay.
const SERVICE_OF = { '/car': 'car', '/cars': 'car', '/tour': 'tour', '/tours': 'tour' }

// The pages the luxury design draws itself, one level down: a place, a car service, a tour, a service,
// or a kind of booking. null when the address is not one of them (a listing or a menu may own it).
function premiumPage({ group, name }) {
  if (group === 'locations') { const dest = destinationBySlug(name); return dest && { page: 'place', dest } }
  if (group === 'cars') { const cat = carCategoryBySlug(CAR_ALIASES[name] ?? name); return cat && { page: 'carcat', cat } }
  if (group === 'tours') { const tour = tourBySlug(name); return tour && { page: 'tourdetail', tour, yields: true } }
  if (group === 'services') { const service = serviceBySlug(name); return service && { page: 'servicedetail', service, yields: true } }
  if (group === 'book-now' && ['stay', 'car', 'tour'].includes(name)) return { page: 'book', mode: name }
  return null
}
// a legacy menu address such as /self-drive-cars or /shimla names one of the same pages
const lastSegment = (url) => normalizeRoute(url).split('/').filter(Boolean).at(-1) ?? ''

// Every public address. The navigation bar and footer come from the menus on every page, and the
// text and pictures from the published content. `preview` ({ section, pageKey, item }) is the
// administrator's look at a page, or at one listing, with its unpublished changes.
export default function SitePage({ path, search = '', preview = null }) {
  const { menus, loading, error, reload } = useMenus()
  const sub = preview ? null : subPageOf(path)
  const premium = sub && premiumPage(sub)
  let route = resolveRoute(path, menus, { loading, error })
  if (preview && (route.page === 'notfound' || route.page === 'unavailable')) {
    // the page is not on the website yet (no menu leads to it, or the menu is inactive)
    const name = sectionById(preview.section)?.name ?? 'Preview'
    route = { page: 'destination', menu: { menu_id: preview.pageKey, menu_name: name, menu_url: path } }
  }
  const managed = preview ?? (route.page === 'loading' ? null : pageOf(path, menus)) // which content it shows
  const loaded = useContent(managed?.section ?? null, Boolean(preview))
  // a page made from a name in the address has the blocks written for its own menu, if there is one;
  // the section's main page blocks are not repeated on every place and car service
  const own = managed?.pageKey || !premium || !['place', 'carcat'].includes(premium.page)
  const content = {
    blocks: own ? loaded.blocks : loaded.blocks.filter(isListing), ready: loaded.ready,
    pageKey: managed?.pageKey ?? '', preview: Boolean(preview),
  }

  // the listing whose page this is, if any
  const unknown = !preview && route.page === 'notfound' && !managed
  const found = useLookup(unknown ? path : null)
  const item = preview ? preview.item ?? null : found.item ?? listingAt(path, loaded.blocks)
  // the page waits for the menus and the content, so a listing's text does not replace the sample text
  // after it is shown, and the page does not flash up and give way to "Loading…"
  if (premium && (route.page === 'loading' || (managed && !loaded.ready))) route = { page: 'loading' }
  else if (premium && !premium.yields) route = { ...route, page: premium.page }
  else if (item) route = { ...route, page: 'item' }
  else if (premium) route = { ...route, page: premium.page }
  else if (route.page === 'notfound' && !(loaded.ready && found.ready)) route = { page: 'loading' }
  const title = item?.title ?? premium?.dest?.name ?? premium?.cat?.name ?? premium?.tour?.title ?? premium?.service?.title
    ?? route.menu?.menu_name ?? DEFAULT_TITLES[route.page] ?? route.page

  // an older address of a page that has a proper one: show the page at the proper address
  const proper = canonicalRoute(path)
  useEffect(() => {
    if (!preview && ['place', 'carcat', 'locations', 'car', 'tour', 'about', 'services', 'destination'].includes(route.page)) {
      if (proper !== normalizeRoute(path) && proper !== '/') replace(`${proper}${search}`)
    }
  }, [proper, path, search, route.page, preview])

  const heading = {
    home: SITE_NAME, loading: SITE_NAME, unavailable: SITE_NAME, notfound: 'Page not found',
  }[route.page] ?? title
  useEffect(() => {
    // the heading is the site name itself on these pages: never "SS Home Stay · SS Home Stay"
    document.title = heading === SITE_NAME ? SITE_NAME : `${heading} · ${SITE_NAME}`
  }, [heading])

  const submenus = route.menu ? menus.filter((m) => m.parent_menu_id === route.menu.menu_id) : []
  const parentRoute = routeOf(menus.find((m) => m.menu_id === route.menu?.parent_menu_id))
  const service = SERVICE_OF[parentRoute]
  const places = loaded.blocks.filter((b) => isListing(b) && b.section_name === 'location')

  let page
  switch (route.page) {
    case 'item': page = <ItemPage item={item} content={content} menus={menus} />; break
    case 'home': page = <HomeLux content={content} />; break
    case 'about': page = <AboutLux title={title} content={content} />; break
    case 'locations': page = <LocationsLux title={title} content={content} />; break
    case 'place': page = <LocationDetail dest={premium.dest} listing={listingFor(places, premium.dest.slug)} content={content} />; break
    case 'car': page = <CarsLux title={title} content={content} extra={submenus.filter((m) => !carCategoryBySlug(CAR_ALIASES[lastSegment(m.menu_url)] ?? lastSegment(m.menu_url)))} />; break
    case 'carcat': { const Car = CAR_PAGES[premium.cat.slug]; page = <Car content={content} />; break }
    case 'tour': page = <ToursLux title={title} content={content} />; break
    case 'tourdetail': page = <TourDetail tour={premium.tour} />; break
    case 'services': page = <ServicesLux title={title} content={content} />; break
    case 'servicedetail': page = <ServiceDetail service={premium.service} />; break
    case 'book': page = <BookingLux mode={premium?.mode ?? 'stay'} title={title} search={search} content={premium && premium.mode !== 'stay' ? { blocks: [], ready: true, pageKey: '' } : content} />; break
    case 'quote': page = <QuoteLux title={title} search={search} content={content} />; break
    case 'register': page = <RegisterPage title={title} />; break
    case 'forgot': page = <ForgotPasswordPage title={title} />; break
    case 'account': page = <AccountPage title={title} />; break
    case 'destination': {
      const slug = lastSegment(route.menu.menu_url)
      const dest = !submenus.length && !service && destinationBySlug(slug)
      const cat = service === 'car' && carCategoryBySlug(CAR_ALIASES[slug] ?? slug)
      if (dest) page = <LocationDetail dest={dest} listing={listingFor(places, dest.slug)} content={content} />
      else if (cat) { const Car = CAR_PAGES[cat.slug]; page = <Car content={content} /> }
      else if (submenus.length) page = <SubmenuPage menu={route.menu} submenus={submenus} content={content} />
      else if (service) page = <ServiceItemPage menu={route.menu} kind={service} content={content} />
      else page = <DestinationPage menu={route.menu} content={content} />
      break
    }
    case 'loading': page = <LoadingPage />; break
    case 'unavailable': page = <UnavailablePage onRetry={reload} />; break
    default: page = <NotFoundPage path={path} />
  }

  return (
    <SiteLayout menus={menus} loading={loading} error={error} path={path} search={search}>
      {/* a new key per address, so a form starts fresh and the page scrolls and focuses afresh */}
      <div key={`${route.page}:${path}${search}`}>{page}</div>
    </SiteLayout>
  )
}
