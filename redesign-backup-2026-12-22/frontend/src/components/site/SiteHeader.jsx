import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import * as api from '../../api.js'
import {
  CarIcon, ChevronIcon, GridIcon, LogoutIcon, MailFilledIcon, PhoneIcon, PinIcon, UserIcon,
} from '../../Icons.jsx'
import { isSignInMenu, routeOf } from '../../menuRoles.js'
import { buildTree } from '../../menuTree.js'
import { Link } from '../../router.jsx'
import { classifyUrl } from '../../safeUrl.js'
import { EMAIL, EMAIL_URL, PHONE, PHONE_URL, SITE_NAME } from '../../siteInfo.js'
import { canonicalRoute, normalizeRoute } from '../../siteRoutes.js'

function Logo() {
  return (
    <Link to="/" className="site-logo" aria-label={`${SITE_NAME}, home`}>
      <svg viewBox="0 0 48 48" width="46" height="46" aria-hidden="true">
        <path d="M24 3 3 21h6.500v22h29V21H45Z" fill="#F5B82E" />
        <path d="M24 8.500 9 21.500h30Z" fill="#071B38" opacity="0.14" />
        <text x="24" y="37" textAnchor="middle" fontSize="19" fontWeight="800" fill="#071B38" fontFamily="inherit">SS</text>
      </svg>
      <span className="site-logo-text"><b>SS Home Stay</b><i>Feel Like Home...</i></span>
    </Link>
  )
}

// One entry of the navigation bar, drawn from a menu record sent by the server.
// `plain` draws it as an ordinary link whatever its style (used in dropdowns and the footer).
export function MenuLink({ menu, path, plain = false, before = null, after = null }) {
  const className = `site-link site-link-${plain ? 'link' : menu.style}`
  const content = <>{before}<span>{menu.menu_name}</span>{after}</>
  const kind = classifyUrl(menu.menu_url)
  // an address that is neither a route of this site nor http(s) is never linked: the name is shown as text
  if (kind === 'unsafe') return <span className="site-link-text">{content}</span>
  if (kind === 'external') {
    return <a className={className} href={menu.menu_url} target="_blank" rel="noopener noreferrer">{content}</a>
  }
  const here = canonicalRoute(menu.menu_url) === canonicalRoute(path)
  return (
    <Link className={className} to={menu.menu_url} aria-current={here ? 'page' : undefined}>
      {content}
    </Link>
  )
}

// Decoration for the entries of a dropdown, chosen by the address of the menu they sit under, so
// that new places and new car services get the same look without any change here.
const SUBMENU_LOOK = {
  '/location': { Icon: PinIcon, chevron: true },
  '/car': { Icon: CarIcon, chevron: false },
}
const PHONE_LAYOUT = '(max-width: 900px)' // the same width as in site.css
const HOVER_CLOSE_MS = 180

// A button of the navigation bar that shows and hides a list under it.
// It opens on mouse hover, or "pinned" by a click, tap or key press, so that it stays open while the
// pointer is elsewhere. Escape, a click outside, tabbing away or choosing an entry closes it. With a
// keyboard: Enter or Space toggles, the arrow keys, Home and End move through the entries.
function Dropdown({ id, label, look, face, active, open, pressing, onOpen, onClose, children }) {
  const box = useRef(null)
  const list = useRef(null)
  const timer = useRef(null)
  const wanted = useRef(null) // which entry to focus once the list is showing
  const [flip, setFlip] = useState(false)
  const listId = `submenu-${id}`

  const links = () => [...list.current.querySelectorAll('a, button')]
  const stopTimer = () => clearTimeout(timer.current)
  useEffect(() => stopTimer, [])

  useLayoutEffect(() => {
    if (!open) { setFlip(false); return }
    // a list that would leave the right side of the window hangs from the other edge of its menu
    if (list.current.getBoundingClientRect().right > document.documentElement.clientWidth - 8
      && document.documentElement.clientWidth > 0) setFlip(true)
    if (wanted.current !== null) links().at(wanted.current)?.focus()
    wanted.current = null
  }, [open])

  const onPointerEnter = (event) => {
    if (event.pointerType !== 'mouse' || window.matchMedia?.(PHONE_LAYOUT).matches) return
    stopTimer()
    onOpen(false)
  }
  // a short wait, so that a pointer cutting a corner on its way to the list does not lose it
  const onPointerLeave = (event) => {
    if (event.pointerType !== 'mouse') return
    stopTimer()
    timer.current = setTimeout(() => onClose({ onlyHover: true }), HOVER_CLOSE_MS)
  }
  const onKeyDown = (event) => {
    const onButton = event.target.classList.contains('site-sub-toggle')
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
    if (onButton) {
      if (!step) return
      event.preventDefault()
      if (open) links().at(step > 0 ? 0 : -1)?.focus()
      else wanted.current = step > 0 ? 0 : -1
      onOpen(true)
      return
    }
    const all = links()
    const at = all.indexOf(event.target)
    const next = step ? (at + step + all.length) % all.length : { Home: 0, End: all.length - 1 }[event.key]
    if (next === undefined) return
    event.preventDefault()
    all[next]?.focus()
  }
  // The keyboard moved focus somewhere else. A press of the mouse or a finger is left to the click that
  // follows: closing already would, on a phone, move the other menus away from under the finger.
  const onBlur = (event) => {
    if (!pressing.current && event.relatedTarget && !box.current.contains(event.relatedTarget)) onClose()
  }

  return (
    <li ref={box} data-menu={id} className={open ? 'site-has-sub open' : 'site-has-sub'} onBlur={onBlur}
      onKeyDown={onKeyDown} onPointerEnter={onPointerEnter} onPointerLeave={onPointerLeave}>
      <button type="button" aria-expanded={open} aria-controls={listId} aria-label={label}
        className={`site-link site-link-${look} site-sub-toggle${active ? ' active' : ''}`}
        onClick={() => { stopTimer(); onOpen(true, { toggle: true }) }}>
        {face}
        <svg viewBox="0 0 12 8" width="11" height="7" aria-hidden="true"><path d="m1 1.5 5 5 5-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
      <ul id={listId} ref={list} className={flip ? 'site-submenu flip' : 'site-submenu'}
        onClick={(event) => { if (event.target.closest('a, button')) onClose() }}>
        {children}
      </ul>
    </li>
  )
}

// A main menu that has submenus.
function MenuDropdown({ menu, path, ...state }) {
  const { Icon, chevron } = SUBMENU_LOOK[routeOf(menu)] ?? {}
  const active = [menu, ...menu.children].some((m) => routeOf(m) && canonicalRoute(m.menu_url) === canonicalRoute(path))
  return (
    <Dropdown id={menu.menu_id} label={`${menu.menu_name} submenu`} look={menu.style} active={active}
      face={<span>{menu.menu_name}</span>} {...state}>
      {menu.children.map((child) => (
        <li key={child.menu_id}>
          <MenuLink menu={child} path={path} plain
            before={Icon && <Icon size={16} />}
            after={chevron && <span className="site-sub-chevron"><ChevronIcon size={13} /></span>} />
        </li>
      ))}
    </Dropdown>
  )
}

const ACCOUNT = '@account' // the account dropdown's id: no menu can have it (menu ids have no "@")

// Who is signed in, in the place where Login and Register were.
// There is no "My Bookings": enquiries are not tied to accounts, so there is nothing to list.
function AccountDropdown({ account, path, ...state }) {
  const name = account.name || account.username
  const here = normalizeRoute(path)
  const entry = (to, Icon, text) => (
    <li>
      <Link className="site-link site-link-link" to={to} aria-current={here === to ? 'page' : undefined}>
        <Icon size={16} /><span>{text}</span>
      </Link>
    </li>
  )
  return (
    <Dropdown id={ACCOUNT} label={`${name} account menu`} look="link" active={here === '/account'}
      face={<><UserIcon size={18} /><span className="site-account-name" title={name}>{name}</span></>} {...state}>
      {entry('/account', UserIcon, 'My Profile')}
      {account.role === 'admin' && entry('/admin', GridIcon, 'Admin Dashboard')}
      <li>
        <button type="button" className="site-link site-link-link" onClick={() => api.endSession()}>
          <LogoutIcon size={16} /><span>Logout</span>
        </button>
      </li>
    </Dropdown>
  )
}

// The bar's entries. A visitor sees the menus as they are. For a signed-in account the entries that
// lead to signing in or registering give way to one account entry, where the first of them was.
function navEntries(menus, account) {
  if (!account) return buildTree(menus)
  const tree = buildTree(menus.filter((m) => !isSignInMenu(m)))
  const first = buildTree(menus).findIndex(isSignInMenu)
  const at = first === -1 ? tree.length : first
  return [...tree.slice(0, at), { menu_id: ACCOUNT }, ...tree.slice(at)]
}

export default function SiteHeader({ menus, loading, error, path, account = null }) {
  const [open, setOpen] = useState(false)
  const [drop, setDrop] = useState(null) // the one dropdown that is showing: { id, pinned }
  const nav = useRef(null)
  useEffect(() => { setOpen(false); setDrop(null) }, [path]) // menus close once a link is used
  useEffect(() => { if (!account) setDrop((now) => (now?.id === ACCOUNT ? null : now)) }, [account])
  const entries = useMemo(() => navEntries(menus, account), [menus, account])

  // true from a press until its click: tells a focus change made by pointer from one made by keyboard
  const pressing = useRef(false)
  useEffect(() => {
    const press = () => { pressing.current = true }
    const done = () => { pressing.current = false }
    const events = [['pointerdown', press], ['click', done], ['keydown', done]]
    events.forEach(([name, handler]) => document.addEventListener(name, handler, true))
    return () => events.forEach(([name, handler]) => document.removeEventListener(name, handler, true))
  }, [])

  useEffect(() => {
    if (!drop) return undefined
    const item = () => nav.current?.querySelector(`li[data-menu="${drop.id}"]`)
    // a press on any dropdown is that dropdown's business (its click replaces the one showing)
    const outside = (event) => { if (!event.target.closest?.('.site-has-sub')) setDrop(null) }
    const escape = (event) => {
      if (event.key !== 'Escape') return
      if (item()?.contains(document.activeElement)) item().querySelector('.site-sub-toggle').focus()
      setDrop(null)
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [drop])

  // pin: a deliberate opening (click, key). toggle: the same button again closes what it pinned.
  const openDrop = (id) => (pin, { toggle = false } = {}) => setDrop((now) => {
    const same = now?.id === id
    if (toggle && same && now.pinned) return null
    return { id, pinned: pin || (same && now.pinned) }
  })
  const closeDrop = (id) => ({ onlyHover = false } = {}) => setDrop((now) =>
    (now?.id !== id || (onlyHover && now.pinned) ? now : null))

  return (
    <>
      <div className="site-topbar">
        <a href={PHONE_URL}><PhoneIcon size={15} />{PHONE}</a>
        <a href={EMAIL_URL}><MailFilledIcon size={15} />{EMAIL}</a>
      </div>
      <header className="site-header">
        <Logo />
        <button
          type="button" className="site-menu-toggle" aria-expanded={open} aria-controls="site-nav"
          onClick={() => setOpen((v) => !v)}
        >
          {open ? 'Close' : 'Menu'}
        </button>
        <nav ref={nav} id="site-nav" className={open ? 'site-nav open' : 'site-nav'} aria-label="Main"
          onClick={(event) => { if (event.target.closest('a')) setOpen(false) }}>
          {loading && !menus.length && <span className="site-nav-note" role="status">Loading menu…</span>}
          {!loading && error && !menus.length && <span className="site-nav-note" role="alert">Menu unavailable</span>}
          <ul>
            {entries.map((m) => {
              const state = {
                open: drop?.id === m.menu_id, pressing, onOpen: openDrop(m.menu_id), onClose: closeDrop(m.menu_id),
              }
              if (m.menu_id === ACCOUNT) return <AccountDropdown key={ACCOUNT} account={account} path={path} {...state} />
              return m.children.length
                ? <MenuDropdown key={m.menu_id} menu={m} path={path} {...state} />
                : <li key={m.menu_id}><MenuLink menu={m} path={path} /></li>
            })}
          </ul>
        </nav>
      </header>
    </>
  )
}
