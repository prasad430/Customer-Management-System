// Website pages, route rules, enquiry forms, the customer sign-in gate and the Enquiries admin page,
// against a fake in-memory API (no network).
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import Root from '../Root.jsx'
import { todayISO, validateInquiry } from '../inquiryValidation.js'
import { normalizeRoute, resolveRoute } from '../siteRoutes.js'

const TOKEN = 'good-token'

const verdict = (pass, text) => ({ pass, message: () => text })
expect.extend({
  toBeInTheDocument: (el) => verdict(Boolean(el?.isConnected), 'expected the element to be in the document'),
  toHaveValue: (el, value) => verdict(el.value === value, `expected value "${value}", got "${el.value}"`),
  toHaveAttribute: (el, name, value) => verdict(el.getAttribute(name) === value, `expected ${name}="${value}", got ${el.getAttribute(name)}`),
})

const menu = (n, name, url, extra = {}) => ({
  menu_id: `m${n}`, tenant_id: 't', menu_name: name, menu_url: url, display_order: n, status: 'active',
  style: 'link', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', ...extra,
})
const enquiry = (n, extra = {}) => ({
  inquiry_id: `q${n}`, tenant_id: 't', kind: 'booking', name: `Guest ${n}`, email: `g${n}@example.com`,
  phone: '9990364345', destination: 'Shimla', service: 'stay', check_in: '2030-01-10', check_out: '2030-01-12',
  guests: 2, message: 'Quiet room please', status: 'new', created_at: '2026-05-01T10:00:00Z',
  updated_at: '2026-05-01T10:00:00Z', ...extra,
})

let api
const reply = (status, body) => new Response(body === undefined ? null : JSON.stringify(body), { status })

async function fakeFetch(url, options = {}) {
  const { pathname } = new URL(url)
  const method = options.method || 'GET'
  const auth = (options.headers || {}).Authorization
  const body = options.body && typeof options.body === 'string' ? JSON.parse(options.body) : null
  api.calls.push({ method, pathname, auth })
  if (api.down) throw new TypeError('network down')

  if (pathname === '/api/auth/login') {
    return body.password === 'right-password'
      ? reply(200, { access_token: TOKEN, username: body.username, role: 'admin', tenant_id: 't', expires_in: 3600, token_type: 'bearer' })
      : reply(401, { detail: 'Incorrect username or password.' })
  }
  if (pathname === '/api/auth/logout') return reply(204)
  if (pathname === '/api/menus') return reply(200, api.menus.filter((m) => m.status === 'active'))
  if (pathname === '/api/inquiries' && method === 'POST') {
    if (api.sendFails) return reply(502, { detail: 'AWS is busy. Please try again.' })
    api.sent.push(body)
    return reply(201, { reference: 'AB12CD34', message: 'Thank you. We have your request and will contact you soon.' })
  }

  if (auth !== `Bearer ${TOKEN}` || api.expired) return reply(401, { detail: 'Your session has expired. Please sign in again.' })
  if (pathname === '/customers') return reply(200, { customers: api.customers, next_token: null })
  if (pathname === '/api/inquiries') return reply(200, api.inquiries)
  const id = pathname.split('/')[3]
  const found = api.inquiries.find((i) => i.inquiry_id === id)
  if (!found) return reply(404, { detail: `Enquiry '${id}' not found.` })
  if (method === 'PUT') return reply(200, Object.assign(found, body))
  api.inquiries = api.inquiries.filter((i) => i !== found)
  return reply(204)
}

beforeEach(() => {
  api = {
    calls: [], down: false, sendFails: false, expired: false, sent: [],
    menus: [
      menu(1, 'About Us', '/about-us'), menu(2, 'Shimla', '/shimla'), menu(3, 'Goa', '/goa-trip'),
      menu(4, 'Hidden', '/hidden', { status: 'inactive' }), menu(5, 'Book Now', '/book-now', { style: 'primary' }),
    ],
    customers: [{ id: 'c1', name: 'Alice Customer', email: 'a@example.com', mobile: '9876543210', image_key: null, image_url: null }],
    inquiries: [enquiry(1), enquiry(2, { kind: 'quote', service: 'car', destination: null, check_in: null, check_out: null, guests: null, message: 'Airport pickup', name: 'Guest 2' })],
  }
  vi.stubGlobal('fetch', fakeFetch)
  sessionStorage.clear()
  window.scrollTo = () => {}
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const go = (path) => window.history.pushState({}, '', path)
const signedIn = () => sessionStorage.setItem('ssHomeStayAdminSession', JSON.stringify({ access_token: TOKEN, username: 'owner', role: 'admin' }))
const main = () => screen.getByRole('main')

// ------------------------------------------------------------------ route rules

describe('resolveRoute', () => {
  const menus = [menu(1, 'Shimla', '/shimla'), menu(2, 'Goa', '/Goa-Trip/?x=1'), menu(3, 'Partner', 'https://partner.example.com')]

  test('built-in pages always open, with or without menus', () => {
    for (const [path, page] of [['/', 'home'], ['/about-us', 'about'], ['/car', 'car'], ['/tour', 'tour'],
      ['/book-now', 'book'], ['/request-a-quote', 'quote']]) {
      expect(resolveRoute(path, []).page).toBe(page)
    }
  })
  test('the address of an active menu is a destination page, whatever its capitals or query', () => {
    expect(resolveRoute('/shimla', menus)).toMatchObject({ page: 'destination', menu: { menu_name: 'Shimla' } })
    expect(resolveRoute('/goa-trip', menus).page).toBe('destination')
    expect(resolveRoute('/GOA-trip', menus).page).toBe('destination')
  })
  test('a menu may take over the name of a built-in page', () => {
    expect(resolveRoute('/book-now', [menu(1, 'Reserve', '/book-now')])).toMatchObject({ page: 'book', menu: { menu_name: 'Reserve' } })
  })
  test('anything else is not found, and an external menu is never a route', () => {
    expect(resolveRoute('/nowhere', menus).page).toBe('notfound')
    expect(resolveRoute('/', menus).page).toBe('home')
    expect(resolveRoute('/partner', menus).page).toBe('notfound')
  })
  test('while loading nothing is "not found" yet, and a dead server is "unavailable"', () => {
    expect(resolveRoute('/shimla', [], { loading: true }).page).toBe('loading')
    expect(resolveRoute('/shimla', [], { error: 'down' }).page).toBe('unavailable')
    expect(resolveRoute('/about-us', [], { error: 'down' }).page).toBe('about')
  })
  test('normalizeRoute', () => {
    expect(normalizeRoute('/A/b/?q=1#x')).toBe('/a/b')
    expect(normalizeRoute('/')).toBe('/')
  })
})

// ------------------------------------------------------------------ enquiry rules

describe('validateInquiry', () => {
  const booking = { name: ' Asha  Rao ', email: 'a@b.co', phone: '+91 99903 64345', destination: 'Shimla',
    check_in: '2030-05-01', check_out: '2030-05-04', guests: '3', message: '', website: '' }

  test('cleans a good booking', () => {
    const { errors, data } = validateInquiry('booking', booking, '2030-01-01')
    expect(errors).toEqual({})
    expect(data).toMatchObject({ kind: 'booking', name: 'Asha Rao', service: 'stay', guests: 3, message: null, website: null })
  })
  test.each([
    ['name', { name: ' ' }], ['email', { email: 'nope' }], ['phone', { phone: '12' }], ['phone', { phone: 'call me' }],
    ['destination', { destination: '' }], ['check_in', { check_in: '' }], ['check_in', { check_in: '2029-12-31' }],
    ['check_out', { check_out: '2030-05-01' }], ['guests', { guests: '0' }], ['guests', { guests: '51' }],
    ['message', { message: 'x'.repeat(1001) }],
  ])('rejects a bad %s', (field, change) => {
    expect(validateInquiry('booking', { ...booking, ...change }, '2030-01-01').errors[field]).toBeTruthy()
  })
  test('a booking may start today', () => {
    expect(validateInquiry('booking', { ...booking, check_in: '2030-01-01', check_out: '2030-01-02' }, '2030-01-01').errors).toEqual({})
  })
  test('a quote needs a service and a few words, but no dates', () => {
    const quote = { ...booking, service: 'car', check_in: '', check_out: '', message: 'Airport pickup' }
    expect(validateInquiry('quote', quote).errors).toEqual({})
    expect(validateInquiry('quote', { ...quote, service: '' }).errors.service).toBeTruthy()
    expect(validateInquiry('quote', { ...quote, message: 'hi' }).errors.message).toBeTruthy()
    expect(validateInquiry('quote', { ...quote, check_in: '2030-05-04', check_out: '2030-05-01' }).errors.check_out).toBeTruthy()
  })
  test('dates must be within two years and a stay at most a year', () => {
    const ok = validateInquiry('booking', { ...booking, check_in: '2031-12-30', check_out: '2031-12-31' }, '2030-01-01')
    expect(ok.errors).toEqual({})                                                    // 728 days ahead
    expect(validateInquiry('booking', { ...booking, check_in: '2032-01-02', check_out: '2032-01-03' }, '2030-01-01').errors.check_in).toBeTruthy()
    expect(validateInquiry('booking', { ...booking, check_in: '2030-02-01', check_out: '2032-03-01' }, '2030-01-01').errors.check_out).toBeTruthy()
    expect(validateInquiry('booking', { ...booking, check_in: '2030-02-01', check_out: '2031-02-01' }, '2030-01-01').errors).toEqual({}) // 365 nights
    expect(validateInquiry('booking', { ...booking, check_in: '2030-02-01', check_out: '2031-02-02' }, '2030-01-01').errors.check_out).toBeTruthy()
    expect(validateInquiry('quote', { ...booking, service: 'car', message: 'Airport pickup', check_in: '9999-01-01', check_out: '9999-01-02' }, '2030-01-01').errors.check_in).toBeTruthy()
  })
  test('todayISO uses the local calendar', () => {
    expect(todayISO(new Date(2030, 0, 5, 23, 59))).toBe('2030-01-05')
  })
})

// ------------------------------------------------------------------ public pages

describe('website pages', () => {
  test('a menu address shows a destination page with the place and links to book', async () => {
    go('/shimla')
    render(<Root />)
    expect(await screen.findByRole('heading', { level: 1, name: 'Shimla' })).toBeInTheDocument()
    await waitFor(() => expect(window.location.pathname).toBe('/locations/shimla'))
    expect(within(main()).getByText(/capital of Himachal Pradesh/)).toBeInTheDocument()
    expect(within(main()).getAllByRole('link', { name: 'Book Your Stay' })[0]).toHaveAttribute('href', '/book-now?destination=Shimla')
    await waitFor(() => expect(document.title).toBe('Shimla \u00b7 SS Home Stay')) // set just after the heading
  })

  test('a destination the admin invented gets a general page', async () => {
    go('/goa-trip')
    render(<Root />)
    expect(await screen.findByRole('heading', { level: 1, name: 'Goa' })).toBeInTheDocument()
    expect(within(main()).getByText(/Stays and trips around Goa/)).toBeInTheDocument()
  })

  test('an inactive menu address is "not found", but is never flashed as such while loading', async () => {
    go('/hidden')
    render(<Root />)
    expect(within(main()).getByText('Loading…')).toBeInTheDocument()
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument()
  })

  test('the footer repeats the link-style menus, and every page has the contact buttons', async () => {
    go('/about-us')
    render(<Root />)
    const footer = await screen.findByRole('contentinfo')
    await waitFor(() => expect(within(footer).getByRole('link', { name: 'Shimla' })).toBeInTheDocument())
    expect(within(footer).getByRole('link', { name: 'Book Now' })).toHaveAttribute('href', '/book-now') // every main menu is listed
    expect(screen.getByRole('link', { name: 'Call SS Home Stay' })).toHaveAttribute('href', 'tel:+919990364345')
    for (const link of screen.getAllByRole('link', { name: /WhatsApp/ })) expect(link).toHaveAttribute('href', 'https://wa.me/919990364345')
  })

  test('when the server is down a page says so instead of "not found"', async () => {
    api.down = true
    go('/shimla')
    render(<Root />)
    expect(await screen.findByRole('heading', { name: 'We cannot load this page right now' })).toBeInTheDocument()
  })
})

// ------------------------------------------------------------------ the forms

// a date n days from today (the form refuses dates in the past or more than two years ahead)
const inDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return todayISO(d) }

async function fillBooking(user, over = {}) {
  const values = { name: 'Asha Rao', phone: '9990364345', email: 'a@b.co', in: inDays(30), out: inDays(33), ...over }
  await user.type(screen.getByLabelText('Your name'), values.name)
  await user.type(screen.getByLabelText('Phone'), values.phone)
  await user.type(screen.getByLabelText('Email'), values.email)
  await user.type(screen.getByLabelText('Check-in'), values.in)
  await user.type(screen.getByLabelText('Check-out'), values.out)
}

describe('Book Now', () => {
  test('prefills the destination from the address and sends a valid booking', async () => {
    go('/book-now?destination=Shimla')
    const user = userEvent.setup()
    render(<Root />)
    expect(await screen.findByLabelText('Where would you like to stay?')).toHaveValue('Shimla')
    await fillBooking(user)
    await user.click(screen.getByRole('button', { name: 'Send booking request' }))
    expect(await screen.findByRole('heading', { name: 'Request received' })).toBeInTheDocument()
    expect(screen.getByText('AB12CD34')).toBeInTheDocument()
    expect(api.sent).toEqual([expect.objectContaining({
      kind: 'booking', name: 'Asha Rao', destination: 'Shimla', service: 'stay', check_in: inDays(30), check_out: inDays(33), website: null })])
    expect(api.calls.filter((c) => c.pathname === '/api/inquiries')[0].auth).toBeUndefined() // visitors send no token
  })

  test('shows every problem and sends nothing', async () => {
    go('/book-now')
    const user = userEvent.setup()
    render(<Root />)
    await user.click(await screen.findByRole('button', { name: 'Send booking request' }))
    for (const text of ['Enter your name.', 'Enter a valid email address.', 'Say where you would like to stay.', 'Choose your check-in date.']) {
      expect(screen.getByText(text)).toBeInTheDocument()
    }
    expect(api.sent).toEqual([])
  })

  test('keeps what was typed when the server fails, and works on a second try', async () => {
    api.sendFails = true
    go('/book-now?destination=Delhi')
    const user = userEvent.setup()
    render(<Root />)
    await screen.findByLabelText('Your name')
    await fillBooking(user)
    await user.click(screen.getByRole('button', { name: 'Send booking request' }))
    expect(await screen.findByText('AWS is busy. Please try again.')).toBeInTheDocument()
    expect(screen.getByLabelText('Your name')).toHaveValue('Asha Rao')
    api.sendFails = false
    await user.click(screen.getByRole('button', { name: 'Send booking request' }))
    expect(await screen.findByRole('heading', { name: 'Request received' })).toBeInTheDocument()
  })

  test('has a hidden field only programs fill, empty for people', async () => {
    go('/book-now')
    render(<Root />)
    const trap = await screen.findByLabelText('Leave this empty', { selector: 'input' })
    expect(trap).toHaveValue('')
    expect(trap.closest('[aria-hidden="true"]')).toBeTruthy()
    expect(trap.tabIndex).toBe(-1)
  })
})

describe('Request a Quote', () => {
  test('takes the service from the address and sends the request', async () => {
    go('/request-a-quote?service=car&destination=Delhi')
    const user = userEvent.setup()
    render(<Root />)
    expect(await screen.findByLabelText('I would like a quote for')).toHaveValue('car')
    expect(screen.getByLabelText('Destination (optional)')).toHaveValue('Delhi')
    await user.type(screen.getByLabelText('Your name'), 'Ravi')
    await user.type(screen.getByLabelText('Phone'), '9990364345')
    await user.type(screen.getByLabelText('Email'), 'r@b.co')
    await user.type(screen.getByLabelText('Tell us what you need'), 'Airport pickup for six')
    await user.click(screen.getByRole('button', { name: 'Send quote request' }))
    expect(await screen.findByRole('heading', { name: 'Request received' })).toBeInTheDocument()
    expect(api.sent[0]).toMatchObject({ kind: 'quote', service: 'car', destination: 'Delhi', message: 'Airport pickup for six' })
  })

  test('ignores a service name it does not know', async () => {
    go('/request-a-quote?service=yacht')
    render(<Root />)
    expect(await screen.findByLabelText('I would like a quote for')).toHaveValue('')
  })
})

// ------------------------------------------------------------------ the customer manager's sign-in

describe('customer manager sign-in', () => {
  test('shows the sign-in form and asks for no customers until someone signs in', async () => {
    go('/customers')
    const user = userEvent.setup()
    render(<Root />)
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    expect(screen.queryByText('Alice Customer')).toBeNull()
    expect(api.calls.some((c) => c.pathname === '/customers')).toBe(false)

    await user.type(screen.getByLabelText('Email or username'), 'owner')
    await user.type(screen.getByLabelText('Password'), 'right-password')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByText('Alice Customer')).toBeInTheDocument()
    expect(api.calls.find((c) => c.pathname === '/customers').auth).toBe(`Bearer ${TOKEN}`)
    expect(document.title).toBe('Customer Management')
  })

  test('a session the server refuses returns to the form with the reason', async () => {
    signedIn()
    api.expired = true
    go('/customers')
    render(<Root />)
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    expect(screen.getByRole('status').textContent).toContain('session has expired')
    expect(sessionStorage.length).toBe(0)
  })

  test('signed in, the way back to the menus is one click away', async () => {
    signedIn()
    go('/customers')
    const user = userEvent.setup()
    render(<Root />)
    await screen.findByText('Alice Customer')
    await user.click(within(screen.getByRole('navigation', { name: 'Admin' })).getByRole('link', { name: 'Enquiries' }))
    expect(window.location.pathname).toBe('/admin/enquiries')
    expect(await screen.findByRole('heading', { name: 'Enquiries' })).toBeInTheDocument()
  })
})

// ------------------------------------------------------------------ the Enquiries page

describe('Enquiries', () => {
  async function open() {
    signedIn()
    go('/admin/enquiries')
    const user = userEvent.setup()
    render(<Root />)
    await screen.findByRole('region', { name: 'Enquiries' })
    return user
  }
  const row = (name) => screen.getByText(name, { selector: 'td' }).closest('tr')

  test('lists what visitors sent with its details and the count of new ones', async () => {
    await open()
    expect(within(row('Guest 1')).getByText('Booking')).toBeInTheDocument()
    expect(within(row('Guest 1')).getByText(/Shimla · 2030-01-10 to 2030-01-12 · 2 guests/)).toBeInTheDocument()
    expect(within(row('Guest 2')).getByText('Quote')).toBeInTheDocument()
    expect(within(row('Guest 2')).getByText('Car hire')).toBeInTheDocument()
    expect(within(row('Guest 2')).getByText('Airport pickup')).toBeInTheDocument()
    expect(screen.getByText('2 new')).toBeInTheDocument()
    expect(api.calls.find((c) => c.pathname === '/api/inquiries').auth).toBe(`Bearer ${TOKEN}`)
  })

  test('marks one handled, then filters', async () => {
    const user = await open()
    await user.click(within(row('Guest 1')).getByRole('button', { name: 'Mark handled: Guest 1' }))
    expect(await screen.findByText('Enquiry from Guest 1 marked handled.')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByText('1 new')).toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: 'Handled' }))
    expect(screen.queryByText('Guest 2', { selector: 'td' })).toBeNull()
    expect(screen.getByText('Guest 1', { selector: 'td' })).toBeInTheDocument()
  })

  test('asks before deleting', async () => {
    const user = await open()
    await user.click(within(row('Guest 2')).getByRole('button', { name: 'Delete the enquiry from Guest 2' }))
    const dialog = screen.getByRole('alertdialog', { name: 'Delete this enquiry?' })
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(api.inquiries).toHaveLength(2)
    await user.click(within(row('Guest 2')).getByRole('button', { name: 'Delete the enquiry from Guest 2' }))
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete enquiry' }))
    expect(await screen.findByText('Enquiry from Guest 2 deleted.')).toBeInTheDocument()
    expect(api.inquiries.map((i) => i.name)).toEqual(['Guest 1'])
  })

  test('says so when there are none', async () => {
    api.inquiries = []
    signedIn()
    go('/admin/enquiries')
    render(<Root />)
    expect(await screen.findByText(/No enquiries yet/)).toBeInTheDocument()
  })

  test('an expired session returns to the sign-in form', async () => {
    signedIn()
    api.expired = true
    go('/admin/enquiries')
    render(<Root />)
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
  })
})
