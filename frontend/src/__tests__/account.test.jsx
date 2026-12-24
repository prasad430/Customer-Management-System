// The signed-in account in the public navigation bar: Login and Register give way to the person's
// name and an account dropdown, and come back on sign-out. Fake in-memory API, no network.
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { saveSession } from '../auth.js'
import Root from '../Root.jsx'

const TOKENS = { asha: 'asha-token', owner: 'owner-token' }
const KEY = 'ssHomeStayAdminSession'

const verdict = (pass, text) => ({ pass, message: () => text })
expect.extend({
  toBeInTheDocument: (el) => verdict(Boolean(el?.isConnected), 'expected the element to be in the document'),
  toHaveAttribute: (el, name, value) => verdict(el.getAttribute(name) === value, `expected ${name}="${value}", got ${el.getAttribute(name)}`),
})

const menu = (n, name, url, extra = {}) => ({
  menu_id: `m${n}`, tenant_id: 't', menu_name: name, menu_url: url, display_order: n, status: 'active',
  style: 'link', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', ...extra,
})

let api
const reply = (status, body) => new Response(body === undefined ? null : JSON.stringify(body), { status })
const who = (name) => ({ username: name, name, role: name === 'owner' ? 'admin' : 'user', roles: [name === 'owner' ? 'admin' : 'user'], tenant_id: 't' })

async function fakeFetch(url, options = {}) {
  const { pathname } = new URL(url)
  const auth = (options.headers || {}).Authorization
  api.calls.push({ pathname, auth })
  const name = Object.keys(TOKENS).find((n) => auth === `Bearer ${TOKENS[n]}`)
  if (pathname === '/api/auth/login') {
    const { username } = JSON.parse(options.body)
    return reply(200, { access_token: TOKENS[username], ...who(username), expires_in: 3600, token_type: 'bearer' })
  }
  if (pathname === '/api/auth/logout') return reply(204)
  if (pathname === '/api/auth/me') {
    if (api.down) throw new TypeError('network down')
    return api.refused || !name ? reply(401, { detail: 'Please sign in again.' }) : reply(200, who(name))
  }
  if (pathname === '/api/menus') return reply(200, api.menus)
  return reply(403, { detail: 'Only administrators can do this.' })
}

beforeEach(() => {
  api = {
    calls: [], refused: false, down: false,
    menus: [
      menu(1, 'About Us', '/about-us'), menu(2, 'Location', '/location'),
      menu(3, 'Shimla', '/shimla', { parent_menu_id: 'm2' }),
      menu(4, 'Book Now', '/book-now', { style: 'primary' }),
      menu(5, 'Login', '/admin'), menu(6, 'Register', '/register'),
    ],
  }
  vi.stubGlobal('fetch', fakeFetch)
  sessionStorage.clear()
  window.scrollTo = () => {}
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const go = (path) => window.history.pushState({}, '', path)
const signedInAs = (name) => sessionStorage.setItem(KEY, JSON.stringify({ access_token: TOKENS[name], ...who(name) }))
const nav = () => screen.getByRole('navigation', { name: 'Main' })
const inNav = () => within(nav())
const ready = () => waitFor(() => expect(inNav().queryByRole('link', { name: 'About Us' })).not.toBeNull())
const accountButton = (name) => inNav().queryByRole('button', { name: `${name} account menu` })
const link = (name) => inNav().queryByRole('link', { name })
const open = async (path = '/') => {
  go(path)
  const user = userEvent.setup()
  const view = render(<Root />)
  await ready()
  return { user, view }
}
const expectVisitor = () => {
  expect(link('Login')).toHaveAttribute('href', '/admin')
  expect(link('Register')).toHaveAttribute('href', '/register')
  expect(inNav().queryByRole('button', { name: /account menu/ })).toBeNull()
}
const expectAccount = (name) => {
  expect(accountButton(name)).toBeInTheDocument()
  expect(accountButton(name).textContent).toBe(name)
  expect(link('Login')).toBeNull()
  expect(link('Register')).toBeNull()
}

test('logged out: Login and Register, and no account menu', async () => {
  await open()
  expectVisitor()
  expect(api.calls.some((c) => c.pathname === '/api/auth/me')).toBe(false)
})

test('logged out, logged in, logged out again', async () => {
  await open()
  expectVisitor()
  cleanup()

  go('/admin')
  const typist = userEvent.setup()
  render(<Root />)
  await typist.type(await screen.findByLabelText('Email or username'), 'asha')
  await typist.type(screen.getByLabelText('Password'), 'any password at all')
  await typist.click(screen.getByRole('button', { name: 'Sign in' }))
  await waitFor(() => expect(window.location.pathname).toBe('/account'))
  await ready()
  expectAccount('asha') // at once, with no second sign-in

  await typist.click(accountButton('asha'))
  await typist.click(link('My Profile'))
  expect(window.location.pathname).toBe('/account')
  await typist.click(accountButton('asha'))
  await typist.click(inNav().getByRole('button', { name: 'Logout' }))

  await waitFor(expectVisitor)
  expect(sessionStorage.getItem(KEY)).toBeNull()
  expect(screen.getByText('You are not signed in.')).toBeInTheDocument() // the page agrees with the bar
  expect(api.calls.some((c) => c.pathname === '/api/auth/logout' && c.auth === `Bearer ${TOKENS.asha}`)).toBe(true)
})

test('the account stays while moving between pages and after a reload', async () => {
  signedInAs('asha')
  const { user, view } = await open()
  expectAccount('asha')
  await user.click(link('About Us'))
  expectAccount('asha')
  view.unmount() // what a refresh does: everything is read again from the tab's storage
  render(<Root />)
  await ready()
  expectAccount('asha')
})

test('the dropdown has My Profile and Logout, no bookings and nothing for administrators', async () => {
  signedInAs('asha')
  const { user } = await open()
  await user.click(accountButton('asha'))
  expect(accountButton('asha')).toHaveAttribute('aria-expanded', 'true')
  expect(link('My Profile')).toHaveAttribute('href', '/account')
  expect(inNav().getByRole('button', { name: 'Logout' })).toBeInTheDocument()
  expect(link('My Bookings')).toBeNull()
  expect(link('Admin Dashboard')).toBeNull()
})

test('works from the keyboard: arrows move to Logout, Escape closes', async () => {
  signedInAs('asha')
  const { user } = await open()
  accountButton('asha').focus()
  await user.keyboard('{ArrowUp}')
  expect(document.activeElement.textContent).toBe('Logout')
  await user.keyboard('{Escape}')
  expect(accountButton('asha')).toHaveAttribute('aria-expanded', 'false')
  expect(document.activeElement).toBe(accountButton('asha'))
})

test('an administrator also gets the way back to the dashboard', async () => {
  signedInAs('owner')
  const { user } = await open()
  expectAccount('owner')
  await user.click(accountButton('owner'))
  expect(link('Admin Dashboard')).toHaveAttribute('href', '/admin')
})

test('the hero and the footer stop offering Login and Register, and the other menus stay', async () => {
  api.menus[5].style = 'primary' // a Register button would be on the home page too
  signedInAs('asha')
  const { user } = await open()
  expect(screen.queryByRole('link', { name: 'Register' })).toBeNull()
  expect(screen.queryByRole('link', { name: 'Login' })).toBeNull()
  expect(screen.getAllByRole('link', { name: 'Book Now' }).length).toBeGreaterThan(1)
  await user.click(inNav().getByRole('button', { name: 'Location submenu' }))
  expect(link('Shimla')).toHaveAttribute('href', '/shimla')
})

test('a token the server refuses brings Login and Register back', async () => {
  api.refused = true
  signedInAs('asha')
  await open()
  await waitFor(expectVisitor)
  expect(sessionStorage.getItem(KEY)).toBeNull()
})

test('a server that cannot be reached for the check leaves the account in place', async () => {
  api.down = true
  signedInAs('asha')
  await open()
  await waitFor(() => expect(api.calls.some((c) => c.pathname === '/api/auth/me')).toBe(true))
  expectAccount('asha')
})

test('signing in or out anywhere redraws the bar without a reload', async () => {
  await open()
  act(() => saveSession({ access_token: TOKENS.asha, ...who('asha') }))
  expectAccount('asha')
})
