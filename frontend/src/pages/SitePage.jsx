import { useEffect } from 'react'
import ItemPage from '../components/site/ItemPage.jsx'
import SiteLayout from '../components/site/SiteLayout.jsx'
import {
  AboutPage, AccountPage, BookingPage, DestinationPage, ForgotPasswordPage, HomePage, LoadingPage,
  DestinationLanding, LocationsPage, NotFoundPage, QuotePage, RegisterPage, ServiceItemPage, ServicePage, ServicesPage, SubmenuPage, UnavailablePage,
} from '../components/site/pages.jsx'
import { categoryOfMenu } from '../components/site/Cars.jsx'
import { DESTINATIONS } from '../components/site/Locations.jsx'
import { useContent, useLookup } from '../components/site/useContent.js'
import { withFallback } from '../components/site/fallbackMenus.js'
import { useMenus } from '../components/site/useMenus.js'
import { routeOf } from '../menuRoles.js'
import { listingAt, pageOf, sectionById } from '../sections.js'
import { SITE_NAME } from '../siteInfo.js'
import { normalizeRoute, resolveRoute } from '../siteRoutes.js'

// What the page is called: the menu's own name when a menu leads here, so renaming the menu
// renames the page.
const DEFAULT_TITLES = { about: 'About Us', car: 'Car', tour: 'Tour', book: 'Book Now', quote: 'Request a Quote',
  register: 'Register', account: 'My account', forgot: 'Forgot password' }
// Submenus of these pages are kinds of that service, not places to stay.
const SERVICE_OF = { '/car': 'car', '/tour': 'tour' }

// Every public address. The navigation bar and footer come from the menus on every page, and the
// text and pictures from the published content. `preview` ({ section, pageKey, item }) is the
// administrator's look at a page, or at one listing, with its unpublished changes.
export default function SitePage({ path, search = '', preview = null }) {
  const { menus, loading, error, reload } = useMenus()
  let route = resolveRoute(path, menus, { loading, error })
  if (preview && (route.page === 'notfound' || route.page === 'unavailable')) {
    // the page is not on the website yet (no menu leads to it, or the menu is inactive)
    const name = sectionById(preview.section)?.name ?? 'Preview'
    route = { page: 'destination', menu: { menu_id: preview.pageKey, menu_name: name, menu_url: path } }
  }
  const managed = preview ?? (route.page === 'loading' ? null : pageOf(path, menus)) // which content it shows
  const loaded = useContent(managed?.section ?? null, Boolean(preview))
  const content = { blocks: loaded.blocks, ready: loaded.ready, pageKey: managed?.pageKey ?? '', preview: Boolean(preview) }

  // the listing whose page this is, if any
  const unknown = !preview && route.page === 'notfound' && !managed
  const found = useLookup(unknown ? path : null)
  const item = preview ? preview.item ?? null : found.item ?? listingAt(path, loaded.blocks)
  const service = SERVICE_OF[routeOf(menus.find((m) => m.menu_id === route.menu?.parent_menu_id))]
  // a Car menu of a category (Car Rental, Self Drive Cars, ...) is the Car page with that category open,
  // even though a listing of the same name and address stands for it in Content Management
  const carCategory = !preview && service === 'car' && route.menu && categoryOfMenu(route.menu)
  // the menu of one of the five destinations is its landing page, even though a listing of the same
  // name and address stands for it in Content Management
  const city = !preview && route.menu && route.page !== 'loading' && route.page !== 'unavailable'
    && DESTINATIONS.find((d) => d.route === normalizeRoute(route.menu.menu_url))
  const landing = Boolean(city)
  if (landing) route = { ...route, page: 'destination' }
  else if (item && !carCategory) route = { ...route, page: 'item' }
  else if (route.page === 'notfound' && !(loaded.ready && found.ready)) route = { page: 'loading' }
  const title = (landing ? null : item?.title) ?? route.menu?.menu_name ?? DEFAULT_TITLES[route.page] ?? route.page

  const heading = {
    home: SITE_NAME, loading: SITE_NAME, unavailable: SITE_NAME, notfound: 'Page not found',
  }[route.page] ?? title
  useEffect(() => {
    // the heading is the site name itself on these pages: never "SS Home Stay · SS Home Stay"
    document.title = heading === SITE_NAME ? SITE_NAME : `${heading} · ${SITE_NAME}`
  }, [heading])

  const submenus = route.menu ? menus.filter((m) => m.parent_menu_id === route.menu.menu_id) : []

  let page
  switch (route.page) {
    case 'item': page = <ItemPage item={item} content={content} menus={menus} />; break
    case 'home': page = <HomePage menus={withFallback(menus, error)} content={content} />; break
    case 'about': page = <AboutPage title={title} content={content} />; break
    case 'car': page = <ServicePage kind="car" title={title} submenus={submenus} content={content} />; break
    case 'tour': page = <ServicePage kind="tour" title={title} submenus={submenus} content={content} />; break
    case 'book': page = <BookingPage title={title} search={search} content={content} />; break
    case 'quote': page = <QuotePage title={title} search={search} content={content} />; break
    case 'register': page = <RegisterPage title={title} />; break
    case 'forgot': page = <ForgotPasswordPage title={title} />; break
    case 'account': page = <AccountPage title={title} />; break
    case 'destination':
      if (landing) { page = <DestinationLanding menu={route.menu} content={content} menus={menus} entry={item} />; break }
      if (managed?.section === 'services' && !managed.pageKey) page = <ServicesPage title={title} submenus={submenus} menus={menus} content={content} />
      else if (managed?.section === 'location' && !managed.pageKey) page = <LocationsPage title={title} submenus={submenus} menus={menus} search={search} content={content} />
      else if (submenus.length) page = <SubmenuPage menu={route.menu} submenus={submenus} content={content} />
      else if (service) page = <ServiceItemPage menu={route.menu} kind={service} content={content} menus={menus} />
      else page = <DestinationPage menu={route.menu} content={content} />
      break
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
