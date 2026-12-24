import { useEffect, useRef } from 'react'
import { footerMenus, isSignInMenu } from '../../menuRoles.js'
import { Link } from '../../router.jsx'
import { ADDRESS, EMAIL, EMAIL_URL, PHONE, PHONE_URL, SITE_NAME, WHATSAPP_URL } from '../../siteInfo.js'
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
        <div className="site-footer-brand-col">
          <strong className="site-footer-brand">{SITE_NAME}</strong>
          <i className="site-footer-tag">Feel Like Home...</i>
          <p>Experience comfort, luxury and warm hospitality at our homestays, with cars and tours to match.</p>
        </div>
        {links.length > 0 && (
          <nav aria-label="Footer" className="site-footer-links">
            <h2>Quick Links</h2>
            <ul>{links.map((m) => <li key={m.menu_id}><MenuLink menu={m} path={path} plain /></li>)}</ul>
          </nav>
        )}
        <div className="site-footer-contact">
          <h2>Contact Us</h2>
          <ul>
            <li><a href={PHONE_URL}>{PHONE}</a></li>
            <li><a href={EMAIL_URL}>{EMAIL}</a></li>
            <li><a href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer">WhatsApp</a></li>
            <li>{ADDRESS}</li>
          </ul>
        </div>
        <div className="site-footer-plan">
          <h2>Plan Your Trip</h2>
          <p>Tell us where and when. We reply with options and a price.</p>
          <Link to="/request-a-quote" className="lux-btn lux-btn-gold lux-btn-sm">Request a Quote</Link>
        </div>
      </div>
      <p className="site-footer-copy">&copy; {new Date().getFullYear()} {SITE_NAME}. All Rights Reserved.</p>
    </footer>
  )
}

// Every public page: the navigation bar, the page, the footer and the floating contact buttons.
export default function SiteLayout({ menus, loading, error, path, search = '', children }) {
  // After a link is followed the keyboard and screen reader user starts at the new page, not on the old link:
  // focus moves to the main region when the address changes, the query string too ("?service=car" shows
  // another form), but not on the first visit.
  const account = useAccount(`${path}${search}`)
  const main = useRef(null)
  const address = `${path}${search}`
  const shown = useRef(address)
  useEffect(() => {
    if (shown.current === address) return
    shown.current = address
    main.current?.focus({ preventScroll: true })
  }, [address])

  return (
    <div className="site">
      <a className="site-skip" href="#site-main">Skip to the page</a>
      <SiteHeader menus={menus} loading={loading} error={error} path={path} account={account} />
      <main id="site-main" ref={main} tabIndex={-1}>{children}</main>
      <SiteFooter menus={menus} path={path} account={account} />
      <FloatingContact />
    </div>
  )
}
