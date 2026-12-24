// What a menu is for, worked out from the menu records themselves. The hero, the footer and the
// pages share these rules, so no menu entry is ever written into the website's code.
import { buildTree } from './menuTree.js'
import { BUILT_IN_PAGES, normalizeRoute } from './siteRoutes.js'
import { isInternalUrl } from './safeUrl.js'

export const routeOf = (menu) => (menu && isInternalUrl(menu.menu_url) ? normalizeRoute(menu.menu_url) : null)

// The entries that only make sense to somebody who is not signed in (Login and Register): told apart
// by where they lead, so renaming them changes nothing.
const SIGN_IN_ROUTES = ['/admin', '/register']
export const isSignInMenu = (menu) => SIGN_IN_ROUTES.includes(routeOf(menu))

// The entries offered as buttons on the home page: the main menus drawn as buttons, and the About
// page. "Home" is never one of them: the visitor is already there.
export function isHeroButton(menu) {
  const route = routeOf(menu)
  return !menu.parent_menu_id && route !== '/' && (menu.style !== 'link' || route === '/about-us')
}

// The footer's links: the plain main menus that are not hero buttons. A menu that only groups others
// (it has submenus and no page of its own, like "Location") is replaced by those submenus.
export function footerMenus(menus) {
  return buildTree(menus)
    .filter((m) => m.style === 'link' && !isHeroButton(m))
    .flatMap((m) => (m.children.length && !BUILT_IN_PAGES[routeOf(m)] ? m.children : [m]))
}
