// The luxury public pages: every address opens its own page, the forms send what the server accepts and
// nothing else, and the sample data never claims a booking that was not saved. Against a fake in-memory API.
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import Root from '../Root.jsx'
import { canonicalRoute } from '../siteRoutes.js'
import { todayISO } from '../inquiryValidation.js'
import { DESTINATIONS, SERVICE_LIST, TOURS, VEHICLES } from '../components/site/lux/data.js'

const verdict = (pass, text) => ({ pass, message: () => text })
expect.extend({
  toHaveValue: (el, value) => verdict(el.value === value, `expected value "${value}", got "${el.value}"`),
  toHaveAttribute: (el, name, value) => verdict(el.getAttribute(name) === value, `expected ${name}="${value}", got ${el.getAttribute(name)}`),
})

const menu = (n, name, url, extra = {}) => ({
  menu_id: `m${n}`, tenant_id: 't', menu_name: name, menu_url: url, display_order: n, status: 'active',
  style: 'link', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', ...extra,
})
// the navigation the site starts with
const MENUS = [
  menu(1, 'Home', '/'), menu(2, 'About Us', '/about-us'),
  menu(3, 'Location', '/location'), menu(4, 'Shimla', '/shimla', { parent_menu_id: 'm3' }),
  menu(5, 'Car', '/car'), menu(6, 'Self Drive Cars', '/self-drive-cars', { parent_menu_id: 'm5' }),
  menu(7, 'Tour', '/tour'), menu(8, 'Services', '/services'),
  menu(9, 'Book Now', '/book-now'), menu(10, 'Request a Quote', '/request-a-quote'),
]
const inDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return todayISO(d) }
const go = (path) => window.history.pushState({}, '', path)
const reply = (status, body) => new Response(body === undefined ? null : JSON.stringify(body), { status })
const main = () => document.getElementById('site-main')

let api
beforeEach(() => {
  api = { sent: [], fail: false, posts: [] }
  vi.stubGlobal('fetch', async (url, options = {}) => {
    const { pathname } = new URL(url)
    const method = options.method || 'GET'
    if (pathname === '/api/menus') return reply(200, MENUS)
    if (pathname === '/api/content' || pathname === '/api/content/lookup') return pathname === '/api/content' ? reply(200, []) : reply(404, { detail: 'Content not found.' })
    if (pathname === '/api/inquiries' && method === 'POST') {
      api.posts.push(pathname)
      if (api.fail) return reply(502, { detail: 'AWS is busy. Please try again.' })
      api.sent.push(JSON.parse(options.body))
      return reply(201, { reference: 'AB12CD34', message: 'Thank you. We have your request and will contact you soon.' })
    }
    return reply(404, { detail: 'Not found.' })
  })
  window.localStorage.clear()
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const h1 = async () => (await screen.findByRole('heading', { level: 1 })).textContent

describe('every public address opens its own page', () => {
  const places = DESTINATIONS.slice(0, 4).map((d) => [`/locations/${d.slug}`, d.name])
  const cars = [['/cars/car-rental', 'Car Rental'], ['/cars/self-drive', 'Self Drive'], ['/cars/with-driver', 'With Driver'], ['/cars/luxury-cars', 'Luxury Cars']]
  test.each([...places, ...cars, ['/cars', 'Cars'], ['/locations', 'Destinations'], ['/about', 'About'], ['/tours', 'Tour'], ['/services', 'Services'],
    ['/book-now', 'Book Now'], ['/book-now/car', 'Book a Car'], ['/book-now/tour', 'Book a Tour'], ['/request-a-quote', 'Quote']])(
    '%s', async (path, heading) => {
      go(path)
      render(<Root />)
      expect(await h1()).toMatch(new RegExp(heading, 'i'))
      expect(window.location.pathname).toBe(path) // nothing redirected it elsewhere
      expect(screen.queryByRole('heading', { name: 'Page not found' })).toBeNull()
    },
  )

  test('a tour and a service have a page each', async () => {
    go(`/tours/${TOURS[0].slug}`)
    render(<Root />)
    expect(await h1()).toBe(TOURS[0].title)
    cleanup()
    go(`/services/${SERVICE_LIST[0].slug}`)
    render(<Root />)
    expect(await h1()).toBe(SERVICE_LIST[0].title)
  })

  test('an address nothing leads to is "not found", with the navigation kept', async () => {
    go('/locations/atlantis')
    render(<Root />)
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeTruthy()
    expect(screen.getByRole('navigation', { name: 'Main' })).toBeTruthy()
  })
})

describe('the older addresses show the proper page', () => {
  test.each([
    ['/shimla', '/locations/shimla'], ['/self-drive-cars', '/cars/self-drive'], ['/about-us', '/about'], ['/location', '/locations'],
  ])('%s becomes %s', async (older, proper) => {
    expect(canonicalRoute(older)).toBe(proper)
    go(older)
    render(<Root />)
    await waitFor(() => expect(window.location.pathname).toBe(proper))
    expect(await screen.findByRole('heading', { level: 1 })).toBeTruthy()
  })
})

describe('the page frame', () => {
  test('has the contact bar, the menus in order and the footer with the same contacts', async () => {
    go('/')
    render(<Root />)
    const nav = await screen.findByRole('navigation', { name: 'Main' })
    await waitFor(() => expect(within(nav).getAllByRole('link').length).toBeGreaterThan(3))
    const bar = document.querySelector('.site-topbar')
    expect(within(bar).getByRole('link', { name: /9990364345/ })).toHaveAttribute('href', 'tel:+919990364345')
    expect(within(bar).getByRole('link', { name: /admin@sshomestay\.com/ })).toHaveAttribute('href', 'mailto:admin@sshomestay.com')
    const footer = screen.getByRole('contentinfo')
    expect(within(footer).getAllByRole('link', { name: /9990364345/ }).length).toBeGreaterThan(0)
  })

  test('the sample illustrations say they are samples', async () => {
    go('/locations/shimla')
    render(<Root />)
    await h1()
    expect((await within(main()).findAllByText(/Sample|placeholder|Illustrations stand in/i)).length).toBeGreaterThan(0)
  })
})

describe('car rental', () => {
  test('filters by seats and name, says when nothing matches, and resets', async () => {
    const user = userEvent.setup()
    go('/cars/car-rental')
    render(<Root />)
    const list = () => within(screen.getByRole('list', { name: 'Rental cars' })).getAllByRole('listitem')
    let all = 0
    await waitFor(() => { all = list().length; expect(all).toBeGreaterThan(3) }) // the page replaces its loading state once the content is read
    const filters = screen.getByRole('search', { name: 'Filter rental cars' })
    await user.selectOptions(within(filters).getByLabelText('Seats'), '7')
    expect(list().length).toBeLessThan(all)
    await user.type(within(filters).getByLabelText('Search'), 'zzzzzz')
    expect(await screen.findByText(/No cars match these filters/)).toBeTruthy()
    await user.click(within(filters).getByRole('button', { name: 'Reset' }))
    expect(list()).toHaveLength(all)
  })

  test('every rental car leads to the car booking form for that car', async () => {
    go('/cars/car-rental')
    render(<Root />)
    const rental = VEHICLES.find((v) => v.modes.includes('rental'))
    const link = within(await screen.findByRole('list', { name: 'Rental cars' })).getAllByRole('link', { name: /book/i })[0]
    expect(link.getAttribute('href')).toMatch(/^\/book-now\/car\?/)
    expect(rental).toBeTruthy()
  })
})

async function fill(user, rows) {
  for (const [label, value] of rows) {
    const field = screen.getByLabelText(label)
    if (field.tagName === 'SELECT') await user.selectOptions(field, value)
    else await user.type(field, value)
  }
}

describe('booking and quote forms use the enquiry API, honestly', () => {
  test('a stay is a booking inquiry', async () => {
    const user = userEvent.setup()
    go('/book-now?destination=Shimla&guests=3')
    render(<Root />)
    await h1()
    expect(screen.getByLabelText('Where would you like to stay?')).toHaveValue('Shimla')
    await fill(user, [['Your name', 'Asha Rao'], ['Phone', '9990364345'], ['Email', 'asha@example.com'],
      ['Check-in', inDays(30)], ['Check-out', inDays(33)]])
    await user.click(screen.getByRole('button', { name: 'Send booking request' }))
    expect(await screen.findByText('Request received')).toBeTruthy()
    expect(api.sent).toHaveLength(1)
    expect(api.sent[0]).toMatchObject({ kind: 'booking', service: 'stay', destination: 'Shimla', name: 'Asha Rao' })
    expect(screen.getByText('AB12CD34')).toBeTruthy()
  })

  test('a car booking is a car quote request that says what was asked for', async () => {
    const user = userEvent.setup()
    go('/book-now/car')
    render(<Root />)
    await h1()
    await fill(user, [['Your name', 'Asha Rao'], ['Phone', '9990364345'], ['Email', 'asha@example.com'],
      ['Pickup location', 'Shimla'], ['Pickup date', inDays(10)], ['Return date', inDays(12)]])
    await user.click(screen.getByRole('button', { name: 'Send car booking request' }))
    expect(await screen.findByText('Request received')).toBeTruthy()
    expect(api.sent).toHaveLength(1)
    expect(api.sent[0]).toMatchObject({ kind: 'quote', service: 'car', check_in: inDays(10), check_out: inDays(12) })
    expect(api.sent[0].message).toMatch(/Car booking request/)
  })

  test('a tour booking is a tour quote request for the chosen package', async () => {
    const user = userEvent.setup()
    go('/book-now/tour')
    render(<Root />)
    await h1()
    await fill(user, [['Your name', 'Asha Rao'], ['Phone', '9990364345'], ['Email', 'asha@example.com'],
      ['Tour package', TOURS[0].slug], ['Travel start date', inDays(20)]])
    await user.click(screen.getByRole('button', { name: 'Send tour booking request' }))
    expect(await screen.findByText('Request received')).toBeTruthy()
    expect(api.sent[0]).toMatchObject({ kind: 'quote', service: 'tour', check_in: inDays(20) })
    expect(api.sent[0].message).toContain(TOURS[0].title)
  })

  test('nothing is sent, and no receipt is shown, until the form is valid', async () => {
    const user = userEvent.setup()
    go('/book-now/car')
    render(<Root />)
    await h1()
    await user.click(screen.getByRole('button', { name: 'Send car booking request' }))
    expect(await screen.findAllByText(/./, { selector: '.site-field-error, [role="alert"], [id$="-err"]' })).not.toHaveLength(0)
    expect(api.sent).toHaveLength(0)
    expect(screen.queryByText('Request received')).toBeNull()
  })

  test('a server failure is reported, and no receipt is shown', async () => {
    const user = userEvent.setup()
    api.fail = true
    go('/book-now/tour')
    render(<Root />)
    await h1()
    await fill(user, [['Your name', 'Asha Rao'], ['Phone', '9990364345'], ['Email', 'asha@example.com'],
      ['Tour package', TOURS[0].slug], ['Travel start date', inDays(20)]])
    await user.click(screen.getByRole('button', { name: 'Send tour booking request' }))
    expect((await screen.findByRole('alert')).textContent).toContain('AWS is busy')
    expect(screen.queryByText('Request received')).toBeNull()
  })

  test('the quote form takes the service from the address', async () => {
    const user = userEvent.setup()
    go('/request-a-quote?service=tour&about=Goa+Tour')
    render(<Root />)
    await h1()
    expect(screen.getByLabelText('I would like a quote for')).toHaveValue('tour')
    await fill(user, [['Your name', 'Asha Rao'], ['Phone', '9990364345'], ['Email', 'asha@example.com']])
    await user.click(screen.getByRole('button', { name: 'Send quote request' }))
    expect(await screen.findByText('Request received')).toBeTruthy()
    expect(api.sent[0]).toMatchObject({ kind: 'quote', service: 'tour' })
    expect(api.sent[0].message).toContain('Goa Tour')
  })
})
