import { useEffect, useRef } from 'react'
import { footerMenus, isSignInMenu } from '../../menuRoles.js'
import { isListingMenu } from '../../sections.js'
import { EMAIL, EMAIL_URL, PHONE, PHONE_URL, SITE_NAME, SOCIAL_LINKS, WHATSAPP_URL } from '../../siteInfo.js'
import { withFallback } from './fallbackMenus.js'
import SiteHeader, { MenuLink } from './SiteHeader.jsx'
import { useAccount } from './useAccount.js'

function PhoneGlyph() {
  return (
    <svg viewBox="0 0 24 24" width="26" height="26" fill="currentColor" aria-hidden="true">
      <path d="M6.6 10.8a15 15 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.6a1 1 0 0 1-.25 1Z" />
    </svg>
  )
}

function ChatGlyph() {
  return (
    <svg viewBox="0 0 24 24" width="28" height="28" fill="currentColor" aria-hidden="true">
      <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm5.2 14c-.2.6-1.2 1.2-1.7 1.2-.4.1-1 .1-3.2-.8-2.7-1.2-4.4-4-4.5-4.2-.1-.2-1-1.3-1-2.5s.6-1.8.9-2.1c.2-.2.5-.3.7-.3h.5c.2 0 .4 0 .6.5l.8 2c.1.2.1.4 0 .5l-.3.5-.4.4c-.1.2-.3.3-.1.6.2.3.7 1.2 1.5 1.9 1 .9 1.900 1.200 2.200 1.300.3.1.4.1.6-.1l.8-1c.2-.3.4-.2.6-.1l1.900.9c.3.1.5.2.5.3.1.2.1.7-.1 1.200Z" />
    </svg>
  )
}

const SOCIAL_PATHS = {
  facebook: 'M13.5 22v-8.2h2.8l.5-3.3h-3.3V8.4c0-.9.4-1.7 1.8-1.7h1.6V3.800c-.3 0-1.300-.2-2.400-.2-2.500 0-4.100 1.500-4.100 4.200v2.700H7.600v3.300h2.800V22h3.100Z',
  twitter: 'M17.800 3h3l-6.500 7.500L22 21h-6l-4.700-6.100L5.900 21h-3l7-8L2.500 3h6.100l4.200 5.600L17.800 3Zm-1 16.200h1.700L7.800 4.700H6l10.800 14.500Z',
  instagram: 'M7.800 2h8.400A5.800 5.800 0 0 1 22 7.800v8.400a5.800 5.800 0 0 1-5.800 5.800H7.800A5.800 5.800 0 0 1 2 16.200V7.800A5.800 5.800 0 0 1 7.800 2Zm-.2 2A3.600 3.600 0 0 0 4 7.600v8.800A3.600 3.600 0 0 0 7.600 20h8.800a3.600 3.600 0 0 0 3.600-3.600V7.600A3.600 3.600 0 0 0 16.400 4H7.600ZM12 7a5 5 0 1 1 0 10 5 5 0 0 1 0-10Zm0 2a3 3 0 1 0 0 6 3 3 0 0 0 0-6Zm5.300-3.400a1.200 1.200 0 1 1 0 2.400 1.200 1.200 0 0 1 0-2.400Z',
  youtube: 'M21.600 7.200a2.500 2.500 0 0 0-1.800-1.800C18.200 5 12 5 12 5s-6.200 0-7.800.4A2.500 2.500 0 0 0 2.400 7.200C2 8.800 2 12 2 12s0 3.200.4 4.800a2.500 2.500 0 0 0 1.800 1.800C5.800 19 12 19 12 19s6.200 0 7.800-.4a2.500 2.500 0 0 0 1.800-1.800c.4-1.600.4-4.800.4-4.800s0-3.200-.4-4.800ZM10 15V9l5.200 3-5.200 3Z',
}

function SocialLinks() {
  const links = SOCIAL_LINKS.filter((l) => l.url)
  if (!links.length) return null
  return (
    <ul className="site-social" aria-label="Social media">
      {links.map((l) => (
        <li key={l.id}>
          <a href={l.url} target="_blank" rel="noopener noreferrer" aria-label={`${SITE_NAME} on ${l.name}`}>
            <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><path d={SOCIAL_PATHS[l.id]} /></svg>
          </a>
        </li>
      ))}
    </ul>
  )
}

// The call and WhatsApp buttons that float at the corner of every public page.
function FloatingContact() {
  return (
    <div className="site-float">
      <a className="site-float-call" href={PHONE_URL} aria-label={`Call ${SITE_NAME}`}><PhoneGlyph /></a>
      <a className="site-float-chat" href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer"
        aria-label={`Chat with ${SITE_NAME} on WhatsApp`}><ChatGlyph /></a>
    </div>
  )
}

// The same navigation again, from the same menus, so every page ends where it started.
function SiteFooter({ menus, path, account }) {
  const links = footerMenus(menus).filter((m) => !(account && isSignInMenu(m)))
  return (
    <footer className="site-footer">
      <div className="site-footer-inner">
        <div>
          <strong className="site-footer-brand">{SITE_NAME}</strong>
          <p><a href={PHONE_URL}>{PHONE}</a><br /><a href={EMAIL_URL}>{EMAIL}</a></p>
        </div>
        {links.length > 0 && (
          <nav aria-label="Footer">
            <ul>{links.map((m) => <li key={m.menu_id}><MenuLink menu={m} path={path} plain /></li>)}</ul>
          </nav>
        )}
        <SocialLinks />
      </div>
      <p className="site-footer-copy">&copy; {new Date().getFullYear()} {SITE_NAME}</p>
    </footer>
  )
}

// Every public page: the navigation bar, the page, the footer and the floating contact buttons.
export default function SiteLayout({ menus, loading, error, path, search = '', children }) {
  // After a link is followed the keyboard and screen reader user starts at the new page, not on the old link:
  // focus moves to the main region when the address changes, the query string too ("?service=car" shows
  // another form), but not on the first visit.
  const account = useAccount(`${path}${search}`)
  // the standard navigation while the server cannot be reached; a car's or a location's own page is not an entry of it
  const shown = withFallback(menus, error).filter((m) => !isListingMenu(m))
  const main = useRef(null)
  const address = `${path}${search}`
  const seen = useRef(address)
  useEffect(() => {
    if (seen.current === address) return
    seen.current = address
    main.current?.focus({ preventScroll: true })
  }, [address])

  return (
    <div className="site">
      <a className="site-skip" href="#site-main">Skip to the page</a>
      <SiteHeader menus={shown} loading={loading} error={error} path={path} account={account} />
      <main id="site-main" ref={main} tabIndex={-1}>{children}</main>
      <SiteFooter menus={shown} path={path} account={account} />
      <FloatingContact />
    </div>
  )
}
