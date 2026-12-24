// Behaviour tests for the dynamic menus: the public navigation bar and the admin page,
// against a fake in-memory API that enforces the same rules as the real one (no network).
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import Root from '../Root.jsx'
import { REFRESH_MS } from '../components/site/useMenus.js'
import { validateMenu } from '../menuValidation.js'

const TOKEN = 'good-token'

// The few DOM matchers used here, so no extra test package is needed.
const verdict = (pass, text) => ({ pass, message: () => text })
expect.extend({
  toBeInTheDocument: (el) => verdict(Boolean(el?.isConnected), 'expected the element to be in the document'),
  toHaveClass: (el, name) => verdict(el.classList.contains(name), `expected class "${name}" on <${el.tagName}> (has "${el.className}")`),
  toHaveAttribute: (el, name, value) => verdict(
    value === undefined ? el.hasAttribute(name) : el.getAttribute(name) === value,
    `expected attribute ${name}${value === undefined ? '' : `="${value}"`}, got ${el.getAttribute(name)}`),
  toHaveTextContent: (el, text) => verdict(el.textContent.includes(text), `expected text "${text}" in "${el.textContent}"`),
  toHaveValue: (el, value) => verdict(el.value === value, `expected value "${value}", got "${el.value}"`),
  toBeEnabled: (el) => verdict(!el.disabled, 'expected the element to be enabled'),
  toHaveFocus: (el) => verdict(document.activeElement === el, 'expected the element to have focus'),
})

const menu = (n, name, url, extra = {}) => ({
  menu_id: `id${n}`, tenant_id: 't', menu_name: name, menu_url: url, display_order: n,
  status: 'active', style: 'link', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
  ...extra,
})

let api

const reply = (status, body) => new Response(body === undefined ? null : JSON.stringify(body), { status })
const sorted = (list) => [...list].sort((a, b) => a.display_order - b.display_order)

async function fakeFetch(url, options = {}) {
  const { pathname } = new URL(url)
  const method = options.method || 'GET'
  const headers = options.headers || {}
  const body = options.body ? JSON.parse(options.body) : null
  api.calls.push({ method, pathname, auth: headers.Authorization, search: new URL(url).search })
  if (api.down) throw new TypeError('network down')

  if (pathname === '/api/auth/login') {
    return body.password === 'right-password'
      ? reply(200, { access_token: TOKEN, username: body.username, role: 'admin', tenant_id: 't', expires_in: 3600, token_type: 'bearer' })
      : reply(401, { detail: 'Incorrect username or password.' })
  }

  if (pathname === '/api/auth/logout') {
    api.loggedOut = headers.Authorization === `Bearer ${TOKEN}`
    return reply(204)
  }

  const signedIn = headers.Authorization === `Bearer ${TOKEN}`
  if (headers.Authorization && !signedIn) return reply(401, { detail: 'Your session has expired. Please sign in again.' })

  const id = pathname.split('/')[3]
  const isPublic = (m) => m.status === 'active'
    && (!m.parent_menu_id || api.menus.some((p) => p.menu_id === m.parent_menu_id && isPublic(p)))
  if (method === 'GET' && !id) return reply(200, sorted(signedIn ? api.menus : api.menus.filter(isPublic)))
  if (!signedIn) return reply(401, { detail: 'Sign in as an administrator to do this.' })
  if (api.fail) return reply(502, { detail: api.fail })

  if (method === 'POST') {
    const created = menu(api.menus.length + 100, body.menu_name, body.menu_url, {
      display_order: body.display_order ?? 99, status: body.status, style: body.style,
      parent_menu_id: body.parent_menu_id ?? null,
    })
    api.menus.push(created)
    return reply(201, created)
  }
  const found = api.menus.find((m) => m.menu_id === id)
  if (!found) return reply(404, { detail: `Menu '${id}' not found.` })
  if (method === 'PUT') return reply(200, Object.assign(found, body))
  const kids = api.menus.filter((m) => m.parent_menu_id === found.menu_id)
  if (kids.length && new URL(url).searchParams.get('cascade') !== 'true') {
    return reply(409, { detail: `Menu '${found.menu_name}' has submenus. Delete them first.` })
  }
  api.menus = api.menus.filter((m) => m !== found && m.parent_menu_id !== found.menu_id)
  return reply(204)
}

beforeEach(() => {
  api = {
    calls: [], down: false, fail: null,
    menus: [
      menu(1, 'About Us', '/about-us'),
      menu(2, 'Shimla', '/shimla'),
      menu(3, 'Secret', '/secret', { status: 'inactive' }),
      menu(4, 'Book Now', '/book-now', { style: 'primary' }),
      menu(5, 'Partner', 'https://partner.example.com/deals'),
    ],
  }
  vi.stubGlobal('fetch', fakeFetch)
  sessionStorage.clear()
  window.scrollTo = () => {}
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const go = (path) => window.history.pushState({}, '', path)
const nav = () => screen.getByRole('navigation', { name: 'Main' })
// The navigation bar only: the footer repeats the same links.
const inNav = async (name) => within(await screen.findByRole('navigation', { name: 'Main' })).findByRole('link', { name })
const navNames = () => within(nav()).queryAllByRole('link').map((a) => a.textContent)

async function signIn(user, password = 'right-password') {
  await user.type(await screen.findByLabelText('Email or username'), 'owner')
  await user.type(screen.getByLabelText('Password'), password)
  await user.click(screen.getByRole('button', { name: 'Sign in' }))
}

async function openAdmin() {
  go('/admin')
  const user = userEvent.setup()
  render(<Root />)
  await signIn(user)
  await screen.findByRole('region', { name: 'Menus' })
  return user
}

const rowOf = (name) => screen.getByText(name, { selector: 'td span' }).closest('tr')

// ------------------------------------------------------------------ public website

describe('website navigation', () => {
  test('shows exactly the active menus from the API, in the API order', async () => {
    go('/')
    render(<Root />)
    await waitFor(() => expect(navNames()).toContain('About Us'))
    expect(navNames()).toEqual(['About Us', 'Shimla', 'Book Now', 'Partner'])
    expect(screen.queryByText('Secret')).toBeNull()
  })

  test('has no menu of its own: an empty API gives an empty bar', async () => {
    api.menus = []
    go('/')
    render(<Root />)
    await waitFor(() => expect(api.calls.length).toBeGreaterThan(0))
    await waitFor(() => expect(screen.queryByText('Loading menu…')).toBeNull())
    expect(navNames()).toEqual([])
    expect(screen.queryByText('About Us')).toBeNull()
  })

  test('asks for menus without any token', async () => {
    sessionStorage.setItem('ssHomeStayAdminSession', JSON.stringify({ access_token: TOKEN, role: 'admin' }))
    go('/')
    render(<Root />)
    await inNav('About Us')
    // (the sign-in itself is checked with /api/auth/me, which does carry the token)
    expect(api.calls.filter((c) => c.pathname === '/api/menus').every((c) => c.auth === undefined)).toBe(true)
  })

  test('draws each style and opens external addresses safely in a new tab', async () => {
    go('/')
    render(<Root />)
    await inNav('Shimla')
    const bar = within(nav())
    expect(bar.getByRole('link', { name: 'Book Now' })).toHaveClass('site-link-primary')
    expect(bar.getByRole('link', { name: 'About Us' })).toHaveClass('site-link-link')
    const partner = bar.getByRole('link', { name: 'Partner' })
    expect(partner).toHaveAttribute('href', 'https://partner.example.com/deals')
    expect(partner).toHaveAttribute('target', '_blank')
    expect(partner.getAttribute('rel')).toContain('noopener')
  })

  test('the home page hero offers the two ways in, whatever the menus are', async () => {
    go('/')
    render(<Root />)
    await inNav('Shimla')
    const hero = screen.getByRole('region', { name: 'SS Home Stay' })
    expect(within(hero).getAllByRole('link').map((a) => a.textContent)).toEqual(['Book Now', 'Request a Quote'])
  })

  test('picks up an admin change by itself, and drops a deleted or deactivated menu', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    go('/')
    render(<Root />)
    await inNav('Shimla')

    api.menus.push(menu(6, 'Hyderabad', '/hyderabad'))
    api.menus = api.menus.filter((m) => m.menu_name !== 'Shimla')
    api.menus.find((m) => m.menu_name === 'About Us').status = 'inactive'
    await act(() => vi.advanceTimersByTimeAsync(REFRESH_MS + 100))

    await waitFor(() => expect(navNames()).toEqual(['Book Now', 'Partner', 'Hyderabad']))
  })

  test('keeps the bar on screen when a refresh fails', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    go('/')
    render(<Root />)
    await inNav('Shimla')
    api.down = true
    await act(() => vi.advanceTimersByTimeAsync(REFRESH_MS + 100))
    expect(within(nav()).getByRole('link', { name: 'Shimla' })).toBeInTheDocument()
  })

  test('says so when the menu cannot be loaded at all', async () => {
    api.down = true
    go('/')
    render(<Root />)
    expect(await screen.findByText('Menu unavailable')).toBeInTheDocument()
  })

  test('a menu link changes the page without reloading, and marks the current one', async () => {
    const user = userEvent.setup()
    go('/')
    render(<Root />)
    await user.click(await inNav('Shimla'))
    // /shimla is the older address of the page: it is shown at its proper one, and the menu stays current
    await waitFor(() => expect(window.location.pathname).toBe('/locations/shimla'))
    expect(await screen.findByRole('heading', { name: 'Shimla' })).toBeInTheDocument()
    expect(within(nav()).getByRole('link', { name: 'Shimla' })).toHaveAttribute('aria-current', 'page')
  })

  test('an unknown route is a "not found" page that keeps the navigation', async () => {
    go('/nowhere')
    render(<Root />)
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument()
    await waitFor(() => expect(navNames()).toContain('About Us'))
    expect(document.title).toBe('Page not found \u00b7 SS Home Stay')
  })

  test('the home search carries the destination and dates to the booking form, and refuses a wrong date order', async () => {
    const user = userEvent.setup()
    go('/')
    render(<Root />)
    await inNav('Shimla')
    const search = screen.getByRole('search', { name: 'Find a stay' })
    await user.selectOptions(within(search).getByLabelText(/Destination/), 'Shimla')
    const day = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10) }
    await user.type(within(search).getByLabelText(/Check-in/), day(10))
    await user.type(within(search).getByLabelText(/Check-out/), day(8))
    fireEvent.submit(search) // the browser's own date check would stop a click first
    expect(await within(search).findByRole('alert')).toHaveTextContent('Check-out must be after check-in.')
    expect(window.location.pathname).toBe('/')
    await user.clear(within(search).getByLabelText(/Check-out/))
    await user.type(within(search).getByLabelText(/Check-out/), day(12))
    await user.click(within(search).getByRole('button', { name: /Search stays/ }))
    await waitFor(() => expect(window.location.pathname).toBe('/book-now'))
    const sent = new URLSearchParams(window.location.search)
    expect(sent.get('destination')).toBe('Shimla')
    expect(sent.get('check_in')).toBe(day(10))
    expect(sent.get('check_out')).toBe(day(12))
    expect(await screen.findByLabelText('Where would you like to stay?')).toHaveValue('Shimla')
  })

  test('the phone menu button opens and closes the list', async () => {
    const user = userEvent.setup()
    go('/')
    render(<Root />)
    await inNav('Shimla')
    const toggle = screen.getByRole('button', { name: 'Menu' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await user.click(toggle)
    expect(screen.getByRole('button', { name: 'Close' })).toHaveAttribute('aria-expanded', 'true')
  })
})

// ------------------------------------------------------------------ admin sign-in

describe('admin sign-in', () => {
  test('shows the form first and never loads menus for a stranger', async () => {
    go('/admin')
    render(<Root />)
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    expect(api.calls).toEqual([])
    expect(screen.queryByText('Menu Management')).toBeNull()
  })

  test('a wrong password shows the server message and stays on the form', async () => {
    go('/admin')
    const user = userEvent.setup()
    render(<Root />)
    await signIn(user, 'wrong')
    expect(await screen.findByRole('alert')).toHaveTextContent('Incorrect username or password.')
    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    expect(sessionStorage.length).toBe(0)
  })

  test('empty fields are caught before any request', async () => {
    go('/admin')
    const user = userEvent.setup()
    render(<Root />)
    await user.click(await screen.findByRole('button', { name: 'Sign in' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Enter your email or username and your password.')
    expect(api.calls).toEqual([])
  })

  test('signing in shows every menu, inactive ones too, sent with the token', async () => {
    await openAdmin()
    expect(screen.getByText('Signed in as')).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'Menus' })).getAllByRole('row')).toHaveLength(6) // header + 5
    expect(within(rowOf('Secret')).getByText('Inactive')).toBeInTheDocument()
    expect(api.calls.find((c) => c.pathname === '/api/menus').auth).toBe(`Bearer ${TOKEN}`)
  })

  test('a session already stored goes straight to the list, and sign out removes it and revokes the token', async () => {
    sessionStorage.setItem('ssHomeStayAdminSession', JSON.stringify({ access_token: TOKEN, username: 'owner', role: 'admin' }))
    go('/admin')
    const user = userEvent.setup()
    render(<Root />)
    await screen.findByRole('region', { name: 'Menus' })
    await user.click(screen.getByRole('button', { name: 'Sign out' }))
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    expect(sessionStorage.length).toBe(0)
    await waitFor(() => expect(api.loggedOut).toBe(true)) // the server was told, so the token is dead
  })

  test('an expired token sends the person back to sign in with an explanation', async () => {
    sessionStorage.setItem('ssHomeStayAdminSession', JSON.stringify({ access_token: 'stale', username: 'owner', role: 'admin' }))
    go('/admin')
    render(<Root />)
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('session has expired')
    expect(sessionStorage.length).toBe(0)
  })
})

// ------------------------------------------------------------------ admin menu management

describe('menu management', () => {
  test('adds a menu', async () => {
    const user = await openAdmin()
    await user.click(screen.getByRole('button', { name: 'Add Parent Menu' }))
    const dialog = screen.getByRole('dialog', { name: 'Add parent menu' })
    await user.type(within(dialog).getByLabelText('Menu name'), '  Chandigarh ')
    await user.type(within(dialog).getByLabelText('URL or route'), '/chandigarh')
    await user.type(within(dialog).getByLabelText('Display order'), '7')
    await user.selectOptions(within(dialog).getByLabelText('Appearance'), 'accent')
    await user.click(within(dialog).getByRole('button', { name: 'Add menu' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(await screen.findByText("Menu 'Chandigarh' added.")).toBeInTheDocument()
    expect(within(rowOf('Chandigarh')).getByText('/chandigarh')).toBeInTheDocument()
    expect(api.menus.at(-1)).toMatchObject({ menu_name: 'Chandigarh', display_order: 7, style: 'accent', status: 'active' })
  })

  test('refuses bad input in the form and sends nothing', async () => {
    const user = await openAdmin()
    const before = api.calls.length
    await user.click(screen.getByRole('button', { name: 'Add Parent Menu' }))
    const dialog = screen.getByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Add menu' }))
    expect(within(dialog).getByText('Enter a menu name.')).toBeInTheDocument()
    expect(within(dialog).getByText(/Enter a URL or route/)).toBeInTheDocument()

    await user.type(within(dialog).getByLabelText('Menu name'), 'X')
    await user.type(within(dialog).getByLabelText('URL or route'), 'javascript:alert(1)')
    await user.click(within(dialog).getByRole('button', { name: 'Add menu' }))
    expect(within(dialog).getByText(/Start with \//)).toBeInTheDocument()
    expect(api.calls.length).toBe(before)
  })

  test('shows a server refusal inside the form and keeps what was typed', async () => {
    const user = await openAdmin()
    api.fail = 'AWS is busy. Please try again.'
    await user.click(screen.getByRole('button', { name: 'Add Parent Menu' }))
    const dialog = screen.getByRole('dialog')
    await user.type(within(dialog).getByLabelText('Menu name'), 'Tour')
    await user.type(within(dialog).getByLabelText('URL or route'), '/tour')
    await user.click(within(dialog).getByRole('button', { name: 'Add menu' }))
    expect(await within(dialog).findByText('AWS is busy. Please try again.')).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Menu name')).toHaveValue('Tour')
    expect(within(dialog).getByRole('button', { name: 'Add menu' })).toBeEnabled()
  })

  test('edits name, URL, order and status', async () => {
    const user = await openAdmin()
    await user.click(within(rowOf('Shimla')).getByRole('button', { name: 'Edit Shimla' }))
    const dialog = screen.getByRole('dialog', { name: 'Edit menu' })
    expect(within(dialog).getByLabelText('Menu name')).toHaveValue('Shimla')
    await user.clear(within(dialog).getByLabelText('Menu name'))
    await user.type(within(dialog).getByLabelText('Menu name'), 'Shimla Hills')
    await user.clear(within(dialog).getByLabelText('URL or route'))
    await user.type(within(dialog).getByLabelText('URL or route'), '/shimla-hills')
    await user.clear(within(dialog).getByLabelText('Display order'))
    await user.type(within(dialog).getByLabelText('Display order'), '0')
    await user.selectOptions(within(dialog).getByLabelText('Status'), 'inactive')
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }))

    expect(await screen.findByText("Menu 'Shimla Hills' updated.")).toBeInTheDocument()
    expect(api.menus.find((m) => m.menu_id === 'id2')).toMatchObject(
      { menu_name: 'Shimla Hills', menu_url: '/shimla-hills', display_order: 0, status: 'inactive' })
    expect(within(rowOf('Shimla Hills')).getByText('Inactive')).toBeInTheDocument()
  })

  test('activates and deactivates with one click', async () => {
    const user = await openAdmin()
    await user.click(within(rowOf('Secret')).getByRole('button', { name: 'Activate Secret' }))
    expect(await screen.findByText("Menu 'Secret' is now active.")).toBeInTheDocument()
    expect(api.menus.find((m) => m.menu_name === 'Secret').status).toBe('active')
    await user.click(within(rowOf('About Us')).getByRole('button', { name: 'Deactivate About Us' }))
    await waitFor(() => expect(api.menus.find((m) => m.menu_name === 'About Us').status).toBe('inactive'))
  })

  test('asks before deleting; Cancel keeps the menu, Delete removes it', async () => {
    const user = await openAdmin()
    await user.click(within(rowOf('Partner')).getByRole('button', { name: 'Delete Partner' }))
    const dialog = screen.getByRole('alertdialog', { name: 'Delete this menu?' })
    expect(dialog).toHaveTextContent('Partner')
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(api.menus.some((m) => m.menu_name === 'Partner')).toBe(true)
    expect(api.calls.some((c) => c.method === 'DELETE')).toBe(false)

    await user.click(within(rowOf('Partner')).getByRole('button', { name: 'Delete Partner' }))
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete menu' }))
    expect(await screen.findByText("Menu 'Partner' deleted.")).toBeInTheDocument()
    expect(api.menus.some((m) => m.menu_name === 'Partner')).toBe(false)
    await waitFor(() => expect(screen.queryByText('Partner', { selector: 'td span' })).toBeNull())
  })

  test('Escape closes a dialog without changing anything', async () => {
    const user = await openAdmin()
    await user.click(screen.getByRole('button', { name: 'Add Parent Menu' }))
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('button', { name: 'Add Parent Menu' })).toHaveFocus()
  })

  test('filters by status and by search text', async () => {
    const user = await openAdmin()
    await user.click(screen.getByRole('button', { name: 'Inactive' }))
    expect(screen.queryByText('About Us', { selector: 'td span' })).toBeNull()
    expect(screen.getByText('Secret', { selector: 'td span' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'All' }))
    await user.type(screen.getByRole('searchbox', { name: 'Search menus' }), 'partner.example')
    expect(screen.getAllByRole('row')).toHaveLength(2)
  })

  test('shows how many menus are live and an empty state', async () => {
    const user = await openAdmin()
    expect(screen.getByText('5 main menus · 0 submenus · 4 active')).toBeInTheDocument()
    for (const m of [...api.menus]) {
      await user.click(within(rowOf(m.menu_name)).getByRole('button', { name: `Delete ${m.menu_name}` }))
      await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete menu' }))
      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    }
    expect(await screen.findByText(/No menus yet/)).toBeInTheDocument()
  })

  test('a failed load can be retried', async () => {
    sessionStorage.setItem('ssHomeStayAdminSession', JSON.stringify({ access_token: TOKEN, username: 'owner', role: 'admin' }))
    api.down = true
    go('/admin')
    const user = userEvent.setup()
    render(<Root />)
    expect(await screen.findByText('Cannot reach the server. Is the backend running?')).toBeInTheDocument()
    api.down = false
    await user.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByRole('region', { name: 'Menus' })).toBeInTheDocument()
  })

  test('an expired token while saving returns to the sign-in form', async () => {
    const user = await openAdmin()
    sessionStorage.setItem('ssHomeStayAdminSession', JSON.stringify({ access_token: 'stale', role: 'admin' }))
    await user.click(within(rowOf('Partner')).getByRole('button', { name: 'Deactivate Partner' }))
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    expect(api.menus.find((m) => m.menu_name === 'Partner').status).toBe('active')
  })
})

// ------------------------------------------------------------------ the form rules

describe('validateMenu', () => {
  const ok = { menu_name: ' Car  Rental ', menu_url: ' /car ', display_order: ' 3 ', status: 'active', style: 'link' }

  test('cleans good input', () => {
    expect(validateMenu(ok)).toEqual({
      errors: {}, data: { menu_name: 'Car Rental', menu_url: '/car', display_order: 3, status: 'active', style: 'link', parent_menu_id: null },
    })
  })

  test('an empty order means "last"', () => {
    expect(validateMenu({ ...ok, display_order: '' }).data.display_order).toBeNull()
  })

  test.each([
    ['menu_name', { menu_name: '   ' }],
    ['menu_name', { menu_name: 'x'.repeat(61) }],
    ['menu_url', { menu_url: '' }],
    ['menu_url', { menu_url: 'about' }],
    ['menu_url', { menu_url: 'javascript:alert(1)' }],
    ['menu_url', { menu_url: '//evil.example' }],
    ['menu_url', { menu_url: '/a b' }],
    ['menu_url', { menu_url: 'ftp://x.example' }],
    ['display_order', { display_order: '-1' }],
    ['display_order', { display_order: '1.5' }],
    ['display_order', { display_order: '10000' }],
    ['display_order', { display_order: 'first' }],
  ])('rejects bad %s', (field, change) => {
    expect(validateMenu({ ...ok, ...change }).errors[field]).toBeTruthy()
  })

  test.each(['/', '/a/b?x=1#top', 'https://example.com', 'http://example.com/a'])('accepts %s', (url) => {
    expect(validateMenu({ ...ok, menu_url: url }).errors).toEqual({})
  })
})

// ------------------------------------------------------------------ main menus and submenus

const withSubmenus = () => {
  api.menus = [
    menu(1, 'About Us', '/about-us'),
    menu(2, 'Destinations', '/destinations'),
    menu(3, 'Shimla', '/shimla', { parent_menu_id: 'id2', display_order: 1 }),
    menu(4, 'Manali', '/manali', { parent_menu_id: 'id2', display_order: 2 }),
    menu(5, 'Goa', '/goa', { parent_menu_id: 'id2', display_order: 3, status: 'inactive' }),
    menu(6, 'Closed', '/closed', { status: 'inactive' }),
    menu(7, 'Hidden Child', '/hidden-child', { parent_menu_id: 'id6', display_order: 1 }),
  ]
}

describe('website navigation with submenus', () => {
  const openSite = async () => {
    withSubmenus()
    const user = userEvent.setup()
    go('/')
    render(<Root />)
    await within(await screen.findByRole('navigation', { name: 'Main' })).findByRole('button', { name: 'Destinations submenu' })
    return user
  }
  const toggle = () => within(nav()).getByRole('button', { name: 'Destinations submenu' })
  const listed = () => within(toggle().closest('li').querySelector('ul')).getAllByRole('link')
  const open = () => toggle().getAttribute('aria-expanded')

  test('a menu with active submenus is a dropdown button; one without stays a plain link', async () => {
    await openSite()
    const bar = within(nav())
    expect(toggle()).toHaveAttribute('aria-expanded', 'false')
    expect(toggle()).toHaveTextContent('Destinations')
    expect(bar.queryByRole('link', { name: 'Destinations' })).toBeNull()
    expect(bar.queryByRole('button', { name: 'About Us submenu' })).toBeNull()
    expect(bar.getByRole('link', { name: 'About Us' })).toHaveAttribute('href', '/about-us')
  })

  test('lists only the active submenus, in order, under their parent', async () => {
    await openSite()
    expect(listed().map((a) => a.textContent)).toEqual(['Shimla', 'Manali'])
  })

  test('an inactive menu hides itself and its submenus, even active ones', async () => {
    await openSite()
    expect(screen.queryByText('Closed')).toBeNull()
    expect(screen.queryByText('Hidden Child')).toBeNull()
    expect(screen.queryByText('Goa')).toBeNull()
  })

  test('a click opens and pins the list, a second click closes it', async () => {
    const user = await openSite()
    await user.click(toggle())
    expect(open()).toBe('true')
    await user.unhover(toggle())
    await new Promise((done) => setTimeout(done, 300))
    expect(open()).toBe('true')
    await user.click(toggle())
    expect(open()).toBe('false')
  })

  test('hovering with a mouse opens the list and leaving closes it', async () => {
    const user = await openSite()
    await user.hover(toggle())
    expect(open()).toBe('true')
    await user.unhover(toggle())
    await waitFor(() => expect(open()).toBe('false'))
  })

  test('only one dropdown is open at a time', async () => {
    api.menus = []
    withSubmenus()
    api.menus.push(menu(8, 'Car', '/car'), menu(9, 'Luxury Cars', '/luxury-cars', { parent_menu_id: 'id8' }))
    const user = userEvent.setup()
    go('/')
    render(<Root />)
    const car = await within(await screen.findByRole('navigation', { name: 'Main' })).findByRole('button', { name: 'Car submenu' })
    await user.click(toggle())
    await user.click(car)
    expect(car).toHaveAttribute('aria-expanded', 'true')
    expect(open()).toBe('false')
  })

  test('the keyboard opens the list, moves through it, and Escape returns to the button', async () => {
    const user = await openSite()
    toggle().focus()
    expect(open()).toBe('false') // focus alone opens nothing
    await user.keyboard('{Enter}')
    expect(open()).toBe('true')
    await user.keyboard('{ArrowDown}')
    expect(listed()[0]).toHaveFocus()
    await user.keyboard('{ArrowDown}')
    expect(listed()[1]).toHaveFocus()
    await user.keyboard('{ArrowDown}')
    expect(listed()[0]).toHaveFocus()
    await user.keyboard('{End}')
    expect(listed()[1]).toHaveFocus()
    await user.keyboard('{Escape}')
    expect(open()).toBe('false')
    expect(toggle()).toHaveFocus()
    await user.keyboard('{ArrowUp}')
    expect(open()).toBe('true')
    expect(listed()[1]).toHaveFocus()
  })

  test('tabbing out of the list closes it', async () => {
    const user = await openSite()
    await user.click(toggle())
    listed()[1].focus()
    await user.tab()
    expect(open()).toBe('false')
  })

  test('clicking elsewhere closes the list', async () => {
    const user = await openSite()
    await user.click(toggle())
    await user.click(document.body)
    expect(open()).toBe('false')
  })

  test('choosing a submenu goes to its page and closes the list', async () => {
    const user = await openSite()
    await user.click(toggle())
    await user.click(within(nav()).getByRole('link', { name: 'Manali' }))
    expect(window.location.pathname).toBe('/manali')
    expect(await screen.findByRole('heading', { level: 1, name: 'Manali' })).toBeInTheDocument()
    expect(open()).toBe('false')
    expect(toggle()).toHaveClass('active') // the parent shows where the visitor is
  })

  test('submenus are not repeated as hero buttons, and the footer lists those of a grouping menu', async () => {
    await openSite()
    api.menus.find((m) => m.menu_name === 'Manali').style = 'primary'
    const hero = screen.getByRole('region', { name: 'SS Home Stay' })
    expect(within(hero).queryAllByRole('link').map((a) => a.textContent)).toEqual(['Book Now', 'Request a Quote'])
    const footer = within(screen.getByRole('contentinfo')).getByRole('navigation', { name: 'Footer' })
    expect(within(footer).getAllByRole('link').map((a) => a.textContent)).toEqual(['About Us', 'Shimla', 'Manali'])
  })

  test('a Home menu is in the bar but not among the hero buttons', async () => {
    api.menus.unshift(menu(0, 'Home', '/', { style: 'accent' }))
    go('/')
    render(<Root />)
    expect(await inNav('Home')).toHaveAttribute('aria-current', 'page')
    const hero = screen.getByRole('region', { name: 'SS Home Stay' })
    expect(within(hero).getAllByRole('link').map((a) => a.textContent)).toEqual(['Book Now', 'Request a Quote'])
  })

  test('the address of a grouping menu lists its submenus', async () => {
    withSubmenus()
    go('/destinations')
    render(<Root />)
    const list = await screen.findByRole('navigation', { name: 'Destinations' })
    expect(within(list).getAllByRole('link').map((a) => a.textContent)).toEqual(['Shimla', 'Manali'])
  })

  test('a submenu of Car is a car service: its page asks for a car quote', async () => {
    api.menus = [menu(1, 'Car', '/car'), menu(2, 'Luxury Cars', '/luxury-cars', { parent_menu_id: 'id1' })]
    go('/luxury-cars')
    render(<Root />)
    await waitFor(() => expect(window.location.pathname).toBe('/cars/luxury-cars')) // its proper address
    expect(await screen.findByRole('heading', { level: 1, name: 'Luxury Cars' })).toBeInTheDocument()
    expect(screen.getByLabelText('I would like a quote for')).toHaveValue('car')
    expect(screen.getByRole('button', { name: 'Send luxury car enquiry' })).toBeInTheDocument()
  })
})

describe('menu management: main menus and submenus', () => {
  const openTree = async () => {
    withSubmenus()
    return openAdmin()
  }

  test('shows the hierarchy: submenus indented under their parent, with counts', async () => {
    await openTree()
    const rows = within(screen.getByRole('region', { name: 'Menus' })).getAllByRole('row').slice(1)
    expect(rows.map((r) => r.dataset.level)).toEqual(['1', '1', '2', '2', '2', '1', '2'])
    expect(rowOf('Destinations')).toHaveTextContent('3 submenus')
    expect(within(rowOf('Goa')).getByText('Inactive')).toBeInTheDocument()
    expect(screen.getByText('3 main menus · 4 submenus · 5 active')).toBeInTheDocument()
  })

  test('a main menu can be folded and unfolded, and all at once', async () => {
    const user = await openTree()
    const fold = screen.getByRole('button', { name: 'Collapse Destinations' })
    expect(fold).toHaveAttribute('aria-expanded', 'true')
    await user.click(fold)
    expect(screen.queryByText('Shimla', { selector: 'td span' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Expand Destinations' })).toHaveAttribute('aria-expanded', 'false')
    await user.click(screen.getByRole('button', { name: 'Expand Destinations' }))
    expect(screen.getByText('Shimla', { selector: 'td span' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Collapse all' }))
    expect(screen.queryByText('Manali', { selector: 'td span' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Expand all' }))
    expect(screen.getByText('Manali', { selector: 'td span' })).toBeInTheDocument()
  })

  test('adds a main menu through "Add Parent Menu" without any parent field', async () => {
    const user = await openTree()
    await user.click(screen.getByRole('button', { name: 'Add Parent Menu' }))
    const dialog = screen.getByRole('dialog', { name: 'Add parent menu' })
    expect(within(dialog).queryByLabelText(/Parent menu/)).toBeNull()
    await user.type(within(dialog).getByLabelText('Menu name'), 'Gallery')
    await user.type(within(dialog).getByLabelText('URL or route'), '/gallery')
    await user.click(within(dialog).getByRole('button', { name: 'Add menu' }))
    expect(await screen.findByText("Menu 'Gallery' added.")).toBeInTheDocument()
    expect(api.menus.at(-1)).toMatchObject({ menu_name: 'Gallery', parent_menu_id: null })
  })

  test('adds a submenu: the parent dropdown lists main menus only and is required', async () => {
    const user = await openTree()
    await user.click(screen.getByRole('button', { name: 'Add Submenu' }))
    const dialog = screen.getByRole('dialog', { name: 'Add submenu' })
    const parent = within(dialog).getByLabelText('Parent menu')
    expect(within(parent).getAllByRole('option').map((o) => o.textContent))
      .toEqual(['Choose a parent menu…', 'About Us', 'Destinations', 'Closed (inactive)'])

    await user.type(within(dialog).getByLabelText('Submenu name'), 'Kullu')
    await user.type(within(dialog).getByLabelText('URL or route'), '/kullu')
    const before = api.calls.length
    await user.click(within(dialog).getByRole('button', { name: 'Add submenu' }))
    expect(within(dialog).getByText('Choose the menu this submenu belongs under.')).toBeInTheDocument()
    expect(api.calls.length).toBe(before)

    await user.selectOptions(parent, 'id2')
    await user.click(within(dialog).getByRole('button', { name: 'Add submenu' }))
    expect(await screen.findByText("Submenu 'Kullu' added.")).toBeInTheDocument()
    expect(api.menus.at(-1)).toMatchObject({ menu_name: 'Kullu', parent_menu_id: 'id2' })
  })

  test('"Add submenu" on a row preselects that parent', async () => {
    const user = await openTree()
    await user.click(within(rowOf('About Us')).getByRole('button', { name: 'Add submenu to About Us' }))
    const dialog = screen.getByRole('dialog', { name: 'Add submenu' })
    expect(within(dialog).getByLabelText('Parent menu')).toHaveValue('id1')
  })

  test('submenus have no "Add submenu" button of their own (two levels only)', async () => {
    await openTree()
    expect(within(rowOf('Shimla')).queryByRole('button', { name: /Add submenu/ })).toBeNull()
  })

  test('Add Submenu is disabled until a main menu exists', async () => {
    api.menus = []
    sessionStorage.setItem('ssHomeStayAdminSession', JSON.stringify({ access_token: TOKEN, username: 'owner', role: 'admin' }))
    go('/admin')
    render(<Root />)
    expect(await screen.findByText(/No menus yet/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add Submenu' }).disabled).toBe(true)
  })

  test('edits a submenu and moves it to another parent, or back to the top level', async () => {
    const user = await openTree()
    await user.click(within(rowOf('Shimla')).getByRole('button', { name: 'Edit Shimla' }))
    let dialog = screen.getByRole('dialog', { name: 'Edit submenu' })
    expect(within(dialog).getByLabelText('Parent menu')).toHaveValue('id2')
    await user.selectOptions(within(dialog).getByLabelText('Parent menu'), 'id1')
    await user.click(within(dialog).getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByText("Submenu 'Shimla' updated.")).toBeInTheDocument()
    expect(api.menus.find((m) => m.menu_name === 'Shimla').parent_menu_id).toBe('id1')

    await user.click(within(rowOf('Shimla')).getByRole('button', { name: 'Edit Shimla' }))
    dialog = screen.getByRole('dialog', { name: 'Edit submenu' })
    await user.selectOptions(within(dialog).getByLabelText('Parent menu'), '')
    expect(within(dialog).getByRole('button', { name: 'Save changes' })).toBeEnabled()
  })

  test('a main menu with submenus cannot be moved under another menu', async () => {
    const user = await openTree()
    await user.click(within(rowOf('Destinations')).getByRole('button', { name: 'Edit Destinations' }))
    const dialog = screen.getByRole('dialog', { name: 'Edit menu' })
    expect(within(dialog).queryByLabelText(/Parent menu/)).toBeNull()
    expect(dialog).toHaveTextContent('This menu has submenus, so it stays a main menu.')
  })

  test('deleting a menu with submenus names them, then removes everything with cascade', async () => {
    const user = await openTree()
    await user.click(within(rowOf('Destinations')).getByRole('button', { name: 'Delete Destinations' }))
    const dialog = screen.getByRole('alertdialog', { name: 'Delete this menu?' })
    expect(dialog).toHaveTextContent('Its 3 submenus (Shimla, Manali, Goa) will be deleted with it.')
    await user.click(within(dialog).getByRole('button', { name: 'Delete menu' }))
    expect(await screen.findByText("Menu 'Destinations' deleted.")).toBeInTheDocument()
    expect(api.calls.find((c) => c.method === 'DELETE').search).toBe('?cascade=true')
    expect(api.menus.map((m) => m.menu_name)).toEqual(['About Us', 'Closed', 'Hidden Child'])
  })

  test('deleting a submenu leaves its parent and siblings, without cascade', async () => {
    const user = await openTree()
    await user.click(within(rowOf('Manali')).getByRole('button', { name: 'Delete Manali' }))
    const dialog = screen.getByRole('alertdialog', { name: 'Delete this submenu?' })
    await user.click(within(dialog).getByRole('button', { name: 'Delete submenu' }))
    expect(await screen.findByText("Submenu 'Manali' deleted.")).toBeInTheDocument()
    expect(api.calls.find((c) => c.method === 'DELETE').search).toBe('')
    expect(api.menus.map((m) => m.menu_name)).toContain('Shimla')
    expect(api.menus.map((m) => m.menu_name)).not.toContain('Manali')
  })

  test('a submenu can be activated and deactivated like a menu', async () => {
    const user = await openTree()
    await user.click(within(rowOf('Goa')).getByRole('button', { name: 'Activate Goa' }))
    expect(await screen.findByText("Submenu 'Goa' is now active.")).toBeInTheDocument()
    expect(api.menus.find((m) => m.menu_name === 'Goa').status).toBe('active')
  })

  test('searching shows the matching submenu together with its parent, unfolded', async () => {
    const user = await openTree()
    await user.click(screen.getByRole('button', { name: 'Collapse Destinations' }))
    await user.type(screen.getByRole('searchbox', { name: 'Search menus' }), 'manali')
    expect(screen.getByText('Manali', { selector: 'td span' })).toBeInTheDocument()
    expect(screen.getByText('Destinations', { selector: 'td span' })).toBeInTheDocument()
    expect(screen.queryByText('Shimla', { selector: 'td span' })).toBeNull()
  })

  test('a server refusal of the parent is shown in the form', async () => {
    const user = await openTree()
    api.fail = 'A submenu cannot have its own submenus.'
    await user.click(screen.getByRole('button', { name: 'Add Submenu' }))
    const dialog = screen.getByRole('dialog')
    await user.selectOptions(within(dialog).getByLabelText('Parent menu'), 'id1')
    await user.type(within(dialog).getByLabelText('Submenu name'), 'Deep')
    await user.type(within(dialog).getByLabelText('URL or route'), '/deep')
    await user.click(within(dialog).getByRole('button', { name: 'Add submenu' }))
    expect(await within(dialog).findByText('A submenu cannot have its own submenus.')).toBeInTheDocument()
  })
})
