// Content Management and the website that shows its content, against a fake in-memory API.
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import Root from '../Root.jsx'
import RichText from '../components/site/RichText.jsx'
import { pageOf, pathOf, subPages } from '../sections.js'

const TOKEN = 'good-token'

const menu = (id, name, url, extra = {}) => ({
  menu_id: id, tenant_id: 't', menu_name: name, menu_url: url, display_order: 1, status: 'active',
  style: 'link', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', ...extra,
})
const MENUS = [
  menu('loc', 'Location', '/location'), menu('shimla', 'Shimla', '/shimla', { parent_menu_id: 'loc' }),
  menu('goa', 'Goa', '/goa', { parent_menu_id: 'loc', status: 'inactive' }),
  menu('car', 'Car', '/car'), menu('rental', 'Car Rental', '/car-rental', { parent_menu_id: 'car' }),
  menu('login', 'Login', '/admin'), menu('partner', 'Partner', 'https://partner.example.com'),
]
const inDays = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10)
const picture = (id) => ({ image_id: id, url: `https://bucket.example.test/${id}.png`, caption: '', alt: `Picture ${id}` })
const block = (id, section, extra = {}) => ({
  content_id: id, section_name: section, page_key: '', section_type: 'hero', display_order: 0, title: '', subtitle: '',
  description: '', body: '', button_text: '', button_url: '', price: '', details: [], images: [], background_image: null,
  tenant_id: 't', background_image_id: '', visible: true, status: 'published', has_changes: false,
  published_at: '2026-05-01T10:00:00Z', created_at: '2026-05-01T10:00:00Z', updated_at: '2026-05-01T10:00:00Z', ...extra,
})

let api
const reply = (status, body) => new Response(body === undefined ? null : JSON.stringify(body), { status })

async function fakeFetch(url, options = {}) {
  const { pathname, search, searchParams } = new URL(url)
  const method = options.method || 'GET'
  const auth = (options.headers || {}).Authorization
  const body = typeof options.body === 'string' ? JSON.parse(options.body) : options.body ?? null
  api.calls.push({ method, pathname, search, auth, body })
  const signed = auth === `Bearer ${TOKEN}` && !api.expired
  const section = searchParams.get('section_name')
  const of = (list) => list.filter((b) => !section || b.section_name === section)

  if (pathname === '/api/menus' && method === 'GET') return reply(200, signed ? api.menus : api.menus.filter((m) => m.status === 'active'))
  if (pathname === '/api/content' && method === 'GET' && !auth) {
    if (api.contentDown) return reply(502, { detail: 'AWS is busy.' })
    return reply(200, of(api.blocks.filter((b) => b.status === 'published' && b.visible)))
  }
  if (pathname === '/api/content/lookup') {
    const found = api.blocks.find((b) => b.url === searchParams.get('path') && b.status === 'published' && b.visible)
    return found ? reply(200, found) : reply(404, { detail: 'Content not found.' })
  }
  if (pathname === '/api/inquiries' && method === 'POST') {
    api.sent.push(body)
    return reply(201, { reference: 'AB12CD34', message: 'Thank you.' })
  }
  if (!signed) return reply(401, { detail: 'Your session has expired. Please sign in again.' })

  if (pathname === '/api/auth/me') return reply(200, { username: 'owner', role: 'admin', roles: ['admin'] })
  if (pathname === '/api/content/preview') return reply(200, of(api.blocks))
  if (pathname === '/api/content' && method === 'GET') return reply(200, api.blocks)
  if (pathname === '/api/content' && method === 'POST') {
    const made = block(`new${api.blocks.length}`, body.section_name, { ...body, images: [], status: 'draft' })
    api.blocks.push(made)
    return reply(201, made)
  }
  if (pathname === '/api/content/publish') return reply(200, { published: 1 })
  const [, , , id, verb] = pathname.split('/')
  const one = pathname.startsWith('/api/content/') && api.blocks.find((b) => b.content_id === id)
  if (one && method === 'GET' && !verb) return reply(200, one)
  if (one && verb === 'publish') { one.status = 'published'; return reply(200, one) }
  if (pathname.startsWith('/api/content/') && method === 'DELETE') {
    api.blocks = api.blocks.filter((b) => b.content_id !== pathname.split('/')[3])
    return reply(204)
  }
  if (pathname === '/api/images' && method === 'GET') return reply(200, api.images)
  if (pathname === '/api/images' && method === 'POST') return reply(502, { detail: 'S3 is unavailable.' })
  if (pathname === '/api/menus' && method === 'POST') {
    const made = menu(`m${api.menus.length}`, body.menu_name, body.menu_url, body)
    api.menus = [...api.menus, made]
    return reply(201, made)
  }
  return reply(404, { detail: 'Not found.' })
}

class FakeXHR {
  upload = {}
  headers = {}
  open(method, url) { this.method = method; this.url = url }
  setRequestHeader(name, value) { this.headers[name] = value }
  async send(body) {
    this.upload.onprogress?.({ lengthComputable: true, loaded: 1, total: 4 })
    await api.holdUpload
    const response = await fakeFetch(this.url, { method: this.method, headers: this.headers, body })
    this.status = response.status
    this.responseText = await response.text()
    this.onload()
  }
}

beforeEach(() => {
  api = { calls: [], sent: [], menus: MENUS, blocks: [], images: [], contentDown: false, expired: false }
  vi.stubGlobal('fetch', fakeFetch)
  vi.stubGlobal('XMLHttpRequest', FakeXHR)
  sessionStorage.clear()
  window.scrollTo = () => {}
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const go = (path) => window.history.pushState({}, '', path)
const signedIn = () => sessionStorage.setItem('ssHomeStayAdminSession', JSON.stringify({ access_token: TOKEN, username: 'owner', role: 'admin' }))
const sent = (method, pathname) => api.calls.filter((c) => c.method === method && c.pathname === pathname)

describe('which part of the website an address is', () => {
  test('sections, their sub-pages, and pages without managed content', () => {
    expect(pageOf('/', MENUS)).toEqual({ section: 'home', pageKey: '' })
    expect(pageOf('/About-Us/', MENUS)).toEqual({ section: 'about', pageKey: '' })
    expect(pageOf('/shimla', MENUS)).toEqual({ section: 'location', pageKey: 'shimla' })
    expect(pageOf('/car-rental', MENUS)).toEqual({ section: 'car', pageKey: 'rental' })
    for (const path of ['/admin', '/admin/content', '/customers', '/register', '/account', '/nowhere']) {
      expect(pageOf(path, MENUS), path).toBeNull()
    }
    expect(subPages('location', MENUS).map((m) => m.menu_id)).toEqual(['shimla', 'goa'])
    expect(subPages('car', MENUS).map((m) => m.menu_id)).toEqual(['rental'])
  })

  test('the address of a page whose menu is gone is never the section page', () => {
    expect(pathOf('location', '', MENUS)).toBe('/location')
    expect(pathOf('location', 'shimla', MENUS)).toBe('/shimla')
    expect(pathOf('location', 'deleted', MENUS)).toBe('/unlisted-page/deleted')
  })
})

describe('a Services menu at /Service', () => {
  const menus = [...MENUS, menu('services', 'Services', '/Service'), menu('wash', 'Laundry', '/laundry', { parent_menu_id: 'services' })]

  test('is the Services section, with its submenus', () => {
    expect(pageOf('/service', menus)).toEqual({ section: 'services', pageKey: '' })
    expect(pageOf('/laundry', menus)).toEqual({ section: 'services', pageKey: 'wash' })
    expect(pathOf('services', '', menus)).toBe('/service')
    expect(pathOf('services', '', MENUS)).toBe('/services')
  })

  test('shows the Services content on the website', async () => {
    api.menus = menus
    api.blocks = [block('sv', 'services', { section_type: 'card', title: 'Airport pickup' })]
    go('/Service')
    render(<Root />)
    expect(await screen.findByRole('heading', { name: 'Airport pickup' })).toBeTruthy()
    expect(screen.getByRole('heading', { level: 1, name: 'Services' })).toBeTruthy()
    expect(screen.queryByText(/Stays and trips around/)).toBeNull()
  })

  test('is recognised by the admin page, which does not offer a second menu', async () => {
    signedIn()
    api.menus = menus
    go('/admin/content?section=services&tab=content')
    render(<Root />)
    expect(await screen.findByRole('option', { name: 'Laundry' })).toBeTruthy()
    expect(screen.queryByRole('note')).toBeNull()
  })
})

describe('rich text', () => {
  test('headings, lists and emphasis; only safe addresses become links; typed HTML stays text', () => {
    const { container } = render(<RichText text={'## Stay\n\n- **one**\n- *two*\n\n1. first\n\n[Book](/book-now) [Out](https://example.com) [Bad](javascript:alert(1)) <img src=x onerror=alert(1)>'} />)
    expect(screen.getByRole('heading', { level: 2, name: 'Stay' })).toBeTruthy()
    expect(container.querySelectorAll('ul li')).toHaveLength(2)
    expect(container.querySelectorAll('ol li')).toHaveLength(1)
    expect(container.querySelector('strong').textContent).toBe('one')
    expect(container.querySelector('em').textContent).toBe('two')
    expect([...container.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual(['/book-now', 'https://example.com'])
    expect(container.querySelector('img')).toBeNull()
    expect(container.textContent).toContain('<img src=x onerror=alert(1)>')
    expect(container.textContent).toContain('Bad')
  })
})

describe('the public website', () => {
  test('booking: published heading, text and button label; the request is still sent', async () => {
    const user = userEvent.setup()
    api.blocks = [
      block('b1', 'book', { title: 'Reserve your stay', description: 'Written by the owner.', button_text: 'Reserve now' }),
      block('b2', 'book', { section_type: 'text', title: 'Draft only', status: 'draft' }),
    ]
    go('/book-now')
    render(<Root />)
    expect(await screen.findByRole('heading', { level: 1, name: 'Reserve your stay' })).toBeTruthy()
    expect(screen.getByText('Written by the owner.')).toBeTruthy()
    expect(within(document.getElementById('site-main')).queryByText(/Tell us where and when/)).toBeNull() // the footer has its own
    expect(screen.queryByText('Draft only')).toBeNull()
    await user.type(screen.getByLabelText('Your name'), 'Asha')
    await user.type(screen.getByLabelText('Phone'), '9990364345')
    await user.type(screen.getByLabelText('Email'), 'asha@example.com')
    await user.type(screen.getByLabelText('Where would you like to stay?'), 'Shimla')
    await user.type(screen.getByLabelText('Check-in'), inDays(30))
    await user.type(screen.getByLabelText('Check-out'), inDays(33))
    await user.click(screen.getByRole('button', { name: 'Reserve now' }))
    expect(await screen.findByText('Request received')).toBeTruthy()
    expect(api.sent).toHaveLength(1)
    expect(api.calls.filter((c) => c.pathname === '/api/content').every((c) => !c.auth)).toBe(true)
  })

  test('quote: a promotional banner shows under the form, with its picture and button', async () => {
    api.blocks = [block('q1', 'quote', {
      section_type: 'banner', title: 'Winter offer', images: [picture('w')], button_text: 'See tours', button_url: '/tour',
    })]
    go('/request-a-quote')
    render(<Root />)
    expect(await screen.findByRole('heading', { name: 'Winter offer' })).toBeTruthy()
    expect(screen.getByRole('img', { name: 'Picture w' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'See tours' }).getAttribute('href')).toBe('/tour')
    expect(screen.getByRole('button', { name: 'Send quote request' })).toBeTruthy()
  })

  test('the built-in text shows while the content cannot be read', async () => {
    api.contentDown = true
    go('/about-us')
    render(<Root />)
    expect(await screen.findByText(/arranges homestays and villa stays/)).toBeTruthy()
    await waitFor(() => expect(document.querySelector('.site-pending')).toBeNull())
  })

  test('a location page shows its own blocks, not another location\'s', async () => {
    api.blocks = [
      block('s', 'location', { page_key: 'shimla', description: 'Hill station.', price: 'From 2,000', details: ['Breakfast'] }),
      block('o', 'location', { description: 'Pick a place.' }),
    ]
    go('/shimla')
    render(<Root />)
    expect(await screen.findByText('Hill station.')).toBeTruthy()
    expect(screen.getByText('From 2,000')).toBeTruthy()
    expect(screen.getByText('Breakfast')).toBeTruthy()
    expect(screen.queryByText('Pick a place.')).toBeNull()
  })

  test('home page pictures can be stepped through', async () => {
    const user = userEvent.setup()
    api.blocks = [block('h', 'home', { title: 'Welcome', images: [picture('a'), picture('b')] })]
    go('/')
    render(<Root />)
    expect(await screen.findByRole('heading', { level: 1, name: 'Welcome' })).toBeTruthy()
    expect(screen.getByRole('img', { name: 'Picture a' })).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Show picture 2 of 2' }))
    expect(screen.getByRole('img', { name: 'Picture b' })).toBeTruthy()
    expect(screen.queryByRole('img', { name: 'Picture a' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Play' })).toBeTruthy()
  })
})

describe('the administrator', () => {
  test('a refused sign-in leads back to the sign-in form', async () => {
    signedIn()
    api.expired = true
    go('/admin/content')
    render(<Root />)
    expect(await screen.findByLabelText('Email or username')).toBeTruthy()
  })

  test('the editor checks the button address before anything is sent, then saves a draft', async () => {
    const user = userEvent.setup()
    signedIn()
    go('/admin/content?section=tour&tab=content')
    render(<Root />)
    await user.click(await screen.findByRole('button', { name: 'Add content' }))
    const dialog = screen.getByRole('dialog')
    await user.type(within(dialog).getByLabelText('Heading'), 'Golden Triangle')
    await user.type(within(dialog).getByLabelText('Button label'), 'Ask')
    await user.type(within(dialog).getByLabelText('Button address'), 'javascript:alert(1)')
    await user.click(within(dialog).getByRole('button', { name: 'Save draft' }))
    expect(within(dialog).getByRole('alert').textContent).toMatch(/Start with \//)
    expect(sent('POST', '/api/content')).toHaveLength(0)

    await user.clear(within(dialog).getByLabelText('Button address'))
    await user.type(within(dialog).getByLabelText('Button address'), '/request-a-quote')
    await user.click(within(dialog).getByRole('button', { name: 'Save draft' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(sent('POST', '/api/content')[0].body).toMatchObject({ section_name: 'tour', page_key: '', title: 'Golden Triangle' })
    expect(sent('POST', '/api/content/publish')).toHaveLength(0)
    expect(await screen.findByRole('heading', { name: 'Golden Triangle' })).toBeTruthy()
  })

  test('closing an edited block asks before the changes are lost', async () => {
    const user = userEvent.setup()
    signedIn()
    go('/admin/content?section=about&add=1')
    render(<Root />)
    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByLabelText('Heading'), 'Our story')
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(within(dialog).getByRole('alert').textContent).toMatch(/unsaved changes/)
    await user.click(within(dialog).getByRole('button', { name: 'Discard changes' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(window.location.search).toBe('?section=about')
  })

  test('deleting all content of a section asks first', async () => {
    const user = userEvent.setup()
    signedIn()
    api.blocks = [block('a1', 'about', { title: 'One' }), block('a2', 'about', { section_type: 'text', title: 'Two' })]
    go('/admin/content')
    render(<Root />)
    await user.click(await screen.findByRole('button', { name: 'Delete all content of About Us' }))
    expect(api.calls.filter((c) => c.method === 'DELETE')).toHaveLength(0)
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete content' }))
    await waitFor(() => expect(api.blocks).toHaveLength(0))
  })

  test('a page that no menu leads to says so and can be added to the navigation', async () => {
    const user = userEvent.setup()
    signedIn()
    go('/admin/content?section=services')
    render(<Root />)
    await user.click(await screen.findByRole('button', { name: 'Add the Services menu' }))
    await waitFor(() => expect(screen.queryByRole('note')).toBeNull())
    expect(sent('POST', '/api/menus')[0].body).toMatchObject({ menu_name: 'Services', menu_url: '/services' })
  })

  test('content of a deleted page is still listed, so it can be removed', async () => {
    signedIn()
    api.blocks = [block('x', 'location', { page_key: 'deleted', title: 'Left over' })]
    go('/admin/content?section=location&page=deleted')
    render(<Root />)
    expect(await screen.findByRole('heading', { name: 'Left over' })).toBeTruthy()
    expect(screen.getByRole('option', { name: /Page without a menu/ })).toBeTruthy()
  })

  test('a failed upload is reported and the file kept; an unsupported one is never sent', async () => {
    const user = userEvent.setup({ applyAccept: false })
    signedIn()
    let release
    api.holdUpload = new Promise((resolve) => { release = resolve })
    go('/admin/content/images')
    render(<Root />)
    const chooser = await screen.findByLabelText('Choose image files')
    await user.upload(chooser, new File(['hi'], 'notes.txt', { type: 'text/plain' }))
    expect(screen.getByRole('alert').textContent).toMatch(/Unsupported type/)
    expect(screen.getByRole('button', { name: 'Upload 0 images' }).disabled).toBe(true)
    await user.upload(chooser, new File(['x'], 'photo.png', { type: 'image/png' }))
    await user.click(screen.getByRole('button', { name: 'Upload 1 image' }))
    expect((await screen.findByRole('progressbar', { name: 'Uploading photo.png' })).value).toBe(0.25)
    release()
    expect(await screen.findByText(/Could not upload photo\.png/)).toBeTruthy()
    expect(screen.queryByRole('progressbar')).toBeNull()
    expect(sent('POST', '/api/images')).toHaveLength(1)
    expect(screen.getByRole('button', { name: 'Upload 1 image' })).toBeTruthy()
  })

  test('preview uses the drafts, switches sending off, and publishes the page', async () => {
    const user = userEvent.setup()
    signedIn()
    api.blocks = [block('d', 'book', { title: 'Unpublished heading', status: 'draft' })]
    go('/admin/content/preview?section=book&page=')
    render(<Root />)
    expect(await screen.findByRole('heading', { level: 1, name: 'Unpublished heading' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Send booking request' }).disabled).toBe(true)
    await user.click(screen.getByRole('button', { name: 'Publish this page' }))
    await waitFor(() => expect(sent('POST', '/api/content/publish')[0]?.body).toEqual({ section_name: 'book', page_key: '' }))
  })

  test('preview of an inactive page shows that page, not the section page', async () => {
    signedIn()
    api.blocks = [
      block('g', 'location', { page_key: 'goa', description: 'Goa draft.', status: 'draft' }),
      block('o', 'location', { description: 'Pick a place.' }),
    ]
    go('/admin/content/preview?section=location&page=goa')
    render(<Root />)
    expect(await screen.findByText('Goa draft.')).toBeTruthy()
    expect(screen.queryByText('Pick a place.')).toBeNull()
  })
})

const item = (id, section, extra = {}) => block(id, section, {
  section_type: 'item', title: id, slug: id.toLowerCase(), custom_url: '', attributes: {}, in_menu: false,
  url: `/${{ location: 'locations', car: 'cars', tour: 'tours', services: 'services' }[section]}/${id.toLowerCase()}`, ...extra,
})

describe('listings on the website', () => {
  test('cards on the section page, each leading to its own page', async () => {
    const user = userEvent.setup()
    api.blocks = [
      item('manali', 'location', {
        title: 'Manali', url: '/manali-stay', price: 'From ₹900', description: 'In the valley.',
        attributes: { address: 'Rajpur Road' }, images: [picture('a'), picture('b')],
      }),
      item('goa', 'location', { title: 'Goa' }),
      item('Draft', 'location', { status: 'draft' }),
      item('Hidden', 'location', { visible: false }),
    ]
    go('/location')
    render(<Root />)
    // a place the site has no page of its own for is listed under "More places"; the known ones use a listing's text and pictures
    const list = await screen.findByRole('region', { name: 'More places listings' })
    expect(within(list).getAllByRole('heading').map((h) => h.textContent)).toEqual(['Manali', 'Goa'])
    expect(within(list).getByText('From ₹900')).toBeTruthy()

    await user.click(within(list).getByRole('link', { name: 'View details of Manali' }))
    expect(window.location.pathname).toBe('/manali-stay')
    expect(await screen.findByRole('heading', { level: 1, name: 'Manali' })).toBeTruthy()
    expect(screen.getByText('Rajpur Road')).toBeTruthy()
    expect(screen.getByRole('img', { name: 'Picture a' })).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Show picture 2 of 2' }))
    expect(screen.getByRole('img', { name: 'Picture b' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Book a stay in Manali' }).getAttribute('href')).toBe('/book-now?destination=Manali')
    expect(document.title).toContain('Manali')
  })

  test('the way back from a listing follows the section menu, or the section page without one', async () => {
    api.blocks = [item('wash', 'services', { title: 'Laundry' })]
    api.menus = [...MENUS, menu('services', 'Services', '/Service')]
    go('/services/wash')
    render(<Root />)
    expect((await screen.findByRole('link', { name: '← All services' })).getAttribute('href')).toBe('/service')
    cleanup()
    api.menus = MENUS
    go('/services/wash')
    render(<Root />)
    expect(await screen.findByRole('heading', { level: 1, name: 'Laundry' })).toBeTruthy()
    expect(screen.getByRole('link', { name: '← All services' }).getAttribute('href')).toBe('/services') // the page opens without a menu
  })

  test('an address made from the name, an address of its own, and one that nothing has', async () => {
    api.blocks = [
      item('hill', 'tour', { title: 'Hill Station', attributes: { duration: '4 days' } }),
      item('own', 'tour', { title: 'Own Address', url: '/monsoon-special' }),
    ]
    go('/tours/hill')
    render(<Root />)
    expect(await screen.findByRole('heading', { level: 1, name: 'Hill Station' })).toBeTruthy()
    expect(screen.getByText('4 days')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Request a tour quote' }).getAttribute('href'))
      .toBe('/request-a-quote?service=tour&about=Hill+Station')
    cleanup()
    go('/monsoon-special')
    render(<Root />)
    expect(await screen.findByRole('heading', { level: 1, name: 'Own Address' })).toBeTruthy()
    cleanup()
    go('/tours/nothing')
    render(<Root />)
    expect(await screen.findByRole('heading', { level: 1, name: 'Page not found' })).toBeTruthy()
  })
})

describe('managing listings', () => {
  test('a new location is checked, then saved and published', async () => {
    const user = userEvent.setup()
    signedIn()
    go('/admin/content?section=location')
    render(<Root />)
    await user.click(await screen.findByRole('button', { name: 'Add New Location' }))
    const dialog = screen.getByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Save & publish' }))
    expect(within(dialog).getByRole('alert').textContent).toBe('Enter a name.')
    expect(sent('POST', '/api/content')).toHaveLength(0)

    await user.type(within(dialog).getByLabelText('Name'), 'Mussoorie')
    await user.type(within(dialog).getByLabelText('Address / location information'), 'Mall Road')
    await user.type(within(dialog).getByLabelText('Starting price'), 'From ₹1,200')
    await user.click(within(dialog).getByRole('button', { name: 'Save & publish' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(sent('POST', '/api/content')[0].body).toMatchObject({
      section_name: 'location', page_key: '', section_type: 'item', title: 'Mussoorie', price: 'From ₹1,200',
      attributes: { address: 'Mall Road' }, in_menu: true, visible: true,
    })
    expect(api.blocks[0].status).toBe('published')
    expect(await screen.findByRole('heading', { name: 'Mussoorie' })).toBeTruthy()
  })

  test('search, status filter, and deleting with its images', async () => {
    const user = userEvent.setup()
    signedIn()
    api.blocks = [
      item('Swift', 'car', { attributes: { category: 'Hatchback', seats: '5' } }),
      item('Innova', 'car', { status: 'draft' }),
      block('p', 'car', { title: 'Page heading' }),
    ]
    go('/admin/content?section=car')
    render(<Root />)
    const list = await screen.findByRole('list', { name: 'Car listings' })
    const names = () => within(list).queryAllByRole('heading').map((h) => h.textContent)
    expect(names()).toEqual(['Swift', 'Innova'])
    await user.type(screen.getByRole('searchbox', { name: 'Search listings' }), 'hatch')
    expect(names()).toEqual(['Swift'])
    await user.clear(screen.getByRole('searchbox', { name: 'Search listings' }))
    await user.click(screen.getByRole('button', { name: 'Draft' }))
    expect(names()).toEqual(['Innova'])

    await user.click(screen.getByRole('button', { name: 'Delete Innova' }))
    const ask = screen.getByRole('alertdialog')
    expect(within(ask).getByRole('checkbox').checked).toBe(true)
    await user.click(within(ask).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(sent('DELETE', '/api/content/Innova')[0]?.search).toBe('?delete_images=true'))
  })

  test('the preview of a draft listing publishes that listing', async () => {
    const user = userEvent.setup()
    signedIn()
    api.blocks = [item('Kerala', 'tour', { status: 'draft' })]
    go('/admin/content/preview?section=tour&item=Kerala')
    render(<Root />)
    expect(await screen.findByRole('heading', { level: 1, name: 'Kerala' })).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Publish this page' }))
    await waitFor(() => expect(sent('POST', '/api/content/Kerala/publish')).toHaveLength(1))
  })

  test('the overview counts listings and keeps them when page content is deleted', async () => {
    const user = userEvent.setup()
    signedIn()
    api.blocks = [item('Delhi', 'location'), block('h', 'location', { title: 'Heading' })]
    go('/admin/content')
    render(<Root />)
    await user.click(await screen.findByRole('button', { name: 'Delete all content of Location' }))
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete content' }))
    await waitFor(() => expect(api.blocks.map((b) => b.content_id)).toEqual(['Delhi']))
  })

  test('a menu page can be renamed, unless it is the page of a listing', async () => {
    const user = userEvent.setup()
    signedIn()
    go('/admin/content?section=location&page=shimla')
    render(<Root />)
    await user.click(await screen.findByRole('button', { name: 'Rename' }))
    const dialog = screen.getByRole('dialog')
    await user.clear(within(dialog).getByLabelText('Name'))
    await user.type(within(dialog).getByLabelText('Name'), 'Shimla Hills')
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(sent('PUT', '/api/menus/shimla')[0]?.body).toEqual({ menu_name: 'Shimla Hills' }))
    cleanup()
    api.blocks = [item('Shimla', 'location', { url: '/shimla' })]
    go('/admin/content?section=location&page=shimla')
    render(<Root />)
    expect((await screen.findByRole('note')).textContent).toMatch(/belongs to the listing/)
    expect(screen.queryByRole('button', { name: 'Rename' })).toBeNull()
  })
})
