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
    expect(screen.getByRole('heading', { level: 1, name: 'Our Services' })).toBeTruthy()
    expect(screen.queryByText(/Stays and trips around/)).toBeNull()
  })

  test('/services opens the same page, and its menu is marked as the current one', async () => {
    api.menus = [...MENUS, menu('services', 'Services', '/Service'), menu('tour', 'Tour', '/tour')]
    go('/services')
    render(<Root />)
    expect(await screen.findByRole('heading', { level: 1, name: 'Our Services' })).toBeTruthy()
    const nav = screen.getByRole('navigation', { name: 'Main' })
    expect(within(nav).getByRole('link', { name: 'Services' }).getAttribute('aria-current')).toBe('page')
    expect(within(screen.getByRole('contentinfo')).getByRole('link', { name: 'Services' })).toBeTruthy()
  })

  const SIX = ['Premium Accommodation', 'Tour Packages', 'Car Rental', 'Food Services', 'Airport Transfer', '24/7 Support']
  const cards = () => within(screen.getByRole('region', { name: 'Our services' })).queryAllByRole('heading', { level: 3 }).map((h) => h.textContent)

  test('shows the six services, and every Learn More leads to a page or form that exists', async () => {
    api.menus = menus
    go('/Service')
    render(<Root />)
    expect(await screen.findByRole('heading', { level: 1, name: 'Our Services' })).toBeTruthy()
    expect(screen.getByText('We offer a range of premium services to make your stay comfortable, memorable and hassle-free.')).toBeTruthy()
    expect(cards()).toEqual(SIX)
    const to = (name) => screen.getByRole('link', { name: `Learn more about ${name}` }).getAttribute('href')
    expect(to('Premium Accommodation')).toBe('/location')
    expect(to('Tour Packages')).toBe('/tour')
    expect(to('Car Rental')).toBe('/car')
    expect(to('Food Services')).toBe('/request-a-quote?service=stay&about=Food+Services')
    expect(to('Airport Transfer')).toBe('/request-a-quote?service=car&about=Airport+Transfer')
    expect(to('24/7 Support')).toBe('/request-a-quote?about=24%2F7+Support')
  })

  test('the category buttons show only the matching services, without reloading', async () => {
    const user = userEvent.setup()
    api.menus = menus
    go('/Service')
    render(<Root />)
    await screen.findByRole('heading', { level: 3, name: 'Car Rental' })
    const press = async (name) => { await user.click(screen.getByRole('button', { name })); return screen.getByRole('button', { name }) }
    expect((await press('Travel & Tour')).getAttribute('aria-pressed')).toBe('true')
    expect(cards()).toEqual(['Tour Packages', 'Airport Transfer'])
    expect(screen.getByRole('status').textContent).toBe('Showing 2 services')
    await press('Transport')
    expect(cards()).toEqual(['Car Rental', 'Airport Transfer'])
    await press('Accommodation')
    expect(cards()).toEqual(['Premium Accommodation'])
    expect(screen.getByRole('status').textContent).toBe('Showing 1 service')
    await press('Other Services')
    expect(cards()).toEqual(['Food Services', '24/7 Support'])
    expect((await press('All Services')).getAttribute('aria-pressed')).toBe('true')
    expect(cards()).toEqual(SIX)
    expect(window.location.pathname).toBe('/Service')
  })

  test('a service published in Content Management is added after the built-in ones, under Other Services too', async () => {
    const user = userEvent.setup()
    api.menus = menus
    api.blocks = [item('wash', 'services', { title: 'Laundry', description: 'Washed and folded.', price: 'From 200' })]
    go('/Service')
    render(<Root />)
    expect(await screen.findByRole('heading', { level: 3, name: 'Laundry' })).toBeTruthy()
    expect(cards()).toEqual([...SIX, 'Laundry'])
    expect(screen.getByRole('link', { name: 'Learn more about Laundry' }).getAttribute('href')).toBe('/services/wash')
    await user.click(screen.getByRole('button', { name: 'Travel & Tour' }))
    expect(cards()).not.toContain('Laundry')
    await user.click(screen.getByRole('button', { name: 'Other Services' }))
    expect(cards()).toEqual(['Food Services', '24/7 Support', 'Laundry'])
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
    expect(screen.queryByText(/Tell us where and when/)).toBeNull()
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

  test('About Us shows the picture header, the four reasons to choose us, and the mission and vision', async () => {
    go('/about-us')
    render(<Root />)
    expect(await screen.findByRole('heading', { level: 1, name: 'About Us' })).toBeTruthy()
    const main = within(screen.getByRole('main'))
    expect(main.getByRole('link', { name: 'Book a Stay' }).getAttribute('href')).toBe('/book-now')
    expect(main.getByRole('link', { name: 'Request a Quote' }).getAttribute('href')).toBe('/request-a-quote')
    expect(main.getByRole('heading', { level: 2, name: /^Why Choose SS Home Stay ?\?$/ })).toBeTruthy()
    for (const reason of ['Premium Stays', 'Car Hire', 'Tour Packages', '24/7 Support']) {
      expect(main.getByRole('heading', { level: 3, name: reason })).toBeTruthy()
    }
    expect(main.getByRole('heading', { level: 2, name: 'Our Mission' })).toBeTruthy()
    expect(main.getByRole('heading', { level: 2, name: 'Our Vision' })).toBeTruthy()
    expect(main.queryAllByRole('img')).toHaveLength(0) // the pictures are decoration only
  })

  test('About Us: the published heading block supplies the words and picture, other blocks follow', async () => {
    api.blocks = [
      block('a1', 'about', { title: 'Who we are', description: 'Run by a family in Dehradun.', background_image: picture('a1') }),
      block('a2', 'about', { section_type: 'text', title: 'Our story', description: 'It began with one house.' }),
    ]
    go('/about-us')
    render(<Root />)
    expect(await screen.findByRole('heading', { level: 1, name: 'Who we are' })).toBeTruthy()
    expect(screen.getByText('Run by a family in Dehradun.')).toBeTruthy()
    expect(screen.queryByText(/arranges homestays and villa stays/)).toBeNull()
    expect(screen.getByRole('img', { name: 'Picture a1' })).toBeTruthy()
    expect(screen.getByRole('heading', { level: 2, name: 'Our story' })).toBeTruthy()
    expect(screen.getByRole('heading', { level: 2, name: /^Why Choose SS Home Stay ?\?$/ })).toBeTruthy() // the page keeps its sections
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
  const carMenus = [...MENUS, menu('self', 'Self Drive Cars', '/self-drive-cars', { parent_menu_id: 'car' }),
    menu('lux', 'Luxury Cars', '/luxury-cars', { parent_menu_id: 'car' })]
  const vehicles = () => within(screen.getByRole('region', { name: /listings$/ })).queryAllByRole('heading', { level: 3 }).map((h) => h.textContent)

  test('Car shows the four categories and the four rental vehicles, each Book Now asking for that car', async () => {
    api.menus = carMenus
    go('/car')
    render(<Root />)
    const main = within(screen.getByRole('main'))
    expect(await main.findByRole('heading', { level: 1, name: 'Our Car Services' })).toBeTruthy()
    expect(main.getByText('Travel in comfort and style with our reliable car rental services.')).toBeTruthy()
    expect(main.getAllByRole('button').map((b) => b.textContent)).toEqual(['Car Rental', 'Self Drive Cars', 'With Driver', 'Luxury Cars'])
    expect(main.getByRole('button', { name: 'Car Rental' }).getAttribute('aria-pressed')).toBe('true')
    expect(vehicles()).toEqual(['Economy Car Rental', 'SUV Car Rental', 'Luxury Car Rental', 'Tempo Traveller'])
    for (const text of ['₹1,999/day', '₹3,499/day', '₹5,999/day', '₹2,999/day', '12 Seats']) expect(main.getByText(text)).toBeTruthy()
    expect(main.getByRole('link', { name: 'Book Economy Car Rental: request a quote' }).getAttribute('href'))
      .toBe('/request-a-quote?service=car&about=Economy+Car+Rental')
    expect(main.getByRole('link', { name: 'Request a car quote' }).getAttribute('href')).toBe('/request-a-quote?service=car')
    for (const perk of ['Easy Booking', 'Safe & Reliable', '24/7 Support', 'Nationwide Service']) {
      expect(main.getByRole('heading', { level: 3, name: perk })).toBeTruthy()
    }
    expect(main.queryByText(/reviews/)).toBeNull() // no invented ratings
  })

  test('a car published with its own menu is a vehicle, even when its name sounds like a category', async () => {
    api.menus = [...carMenus, menu('lsuv', 'Luxury SUV', '/cars/luxury-suv', { parent_menu_id: 'car' })]
    api.blocks = [item('luxury-suv', 'car', { title: 'Luxury SUV', attributes: { category: 'Luxury' }, price: '₹8,000 a day' })]
    go('/car')
    render(<Root />)
    await screen.findByRole('heading', { level: 1, name: 'Our Car Services' })
    await userEvent.setup().click(screen.getByRole('button', { name: 'Luxury Cars' }))
    expect(vehicles()).toEqual(['Luxury Sedan', 'Premium SUV', 'VIP & Special Occasions', 'Luxury SUV']) // the cards stay, the car joins them
    cleanup()
    go('/cars/luxury-suv') // and its own menu opens its own page, not the Car page
    render(<Root />)
    expect(await screen.findByRole('heading', { level: 1, name: 'Luxury SUV' })).toBeTruthy()
    expect(screen.queryByRole('group', { name: 'Car categories' })).toBeNull()
  })

  test('the category buttons show only that category\'s vehicles, with no price made up for them', async () => {
    const user = userEvent.setup()
    api.menus = carMenus
    go('/car')
    render(<Root />)
    await screen.findByRole('heading', { level: 3, name: 'Tempo Traveller' })
    await user.click(screen.getByRole('button', { name: 'Self Drive Cars' }))
    expect(screen.getByRole('button', { name: 'Self Drive Cars' }).getAttribute('aria-pressed')).toBe('true')
    expect(vehicles()).toEqual(['Economy Self-Drive', 'Premium Self-Drive', 'SUV Self-Drive'])
    expect(screen.getAllByText('Price on request')).toHaveLength(3)
    expect(screen.queryByText(/₹/)).toBeNull()
    await user.click(screen.getByRole('button', { name: 'With Driver' }))
    expect(vehicles()).toEqual(['Sedan with Driver', 'SUV with Driver', 'Luxury Car with Driver'])
    await user.click(screen.getByRole('button', { name: 'Luxury Cars' }))
    expect(vehicles()).toEqual(['Luxury Sedan', 'Premium SUV', 'VIP & Special Occasions'])
    await user.click(screen.getByRole('button', { name: 'Car Rental' }))
    expect(vehicles()).toHaveLength(4)
    expect(window.location.pathname).toBe('/car')
  })

  test('cars published in Content Management join the vehicle types of their category, never replace them', async () => {
    const user = userEvent.setup()
    api.menus = carMenus
    api.blocks = [
      item('car-rental', 'car', { title: 'Car Rental', url: '/car-rental' }), // a category, not a vehicle
      item('Vans', 'car', { title: 'Zz Vans', description: 'For groups.', price: '₹3,500 a day', details: ['AC'],
        attributes: { category: 'Tempo traveller', seats: '12', availability: 'unavailable' } }),
      item('Dzire', 'car', { title: 'Zz Self Dzire', price: '₹1,200 a day', attributes: { category: 'Self drive', seats: '5', availability: 'available' } }),
    ]
    go('/car')
    render(<Root />)
    expect(await screen.findByRole('heading', { level: 3, name: 'Zz Vans' })).toBeTruthy()
    // the four cards of the page stay; the car joins them, and the category entry is no vehicle
    expect(vehicles()).toEqual(['Economy Car Rental', 'SUV Car Rental', 'Luxury Car Rental', 'Tempo Traveller', 'Zz Vans'])
    const grid = within(screen.getByRole('region', { name: 'Car Rental listings' }))
    const vans = within(grid.getByRole('heading', { level: 3, name: 'Zz Vans' }).closest('li'))
    expect(vans.getByText('₹3,500 a day')).toBeTruthy()
    expect(vans.getByText('12 Seats')).toBeTruthy()
    expect(vans.getByText('Currently unavailable')).toBeTruthy()
    expect(vans.queryByRole('link', { name: /^Book / })).toBeNull() // an unavailable car cannot be booked
    expect(grid.getByRole('link', { name: 'View details of Zz Vans' }).getAttribute('href')).toBe('/cars/vans')
    await user.click(screen.getByRole('button', { name: 'Self Drive Cars' }))
    expect(vehicles()).toEqual(['Economy Self-Drive', 'Premium Self-Drive', 'SUV Self-Drive', 'Zz Self Dzire'])
    expect(screen.getByRole('link', { name: 'Book Zz Self Dzire: request a quote' }).getAttribute('href'))
      .toBe('/request-a-quote?service=car&about=Zz+Self+Dzire')
    await user.click(screen.getByRole('button', { name: 'Luxury Cars' }))
    expect(vehicles()).toEqual(['Luxury Sedan', 'Premium SUV', 'VIP & Special Occasions'])
  })

  test('a car\'s own menu is not an entry of the navigation bar: only the four categories are', async () => {
    api.menus = [...carMenus, menu('lsuv', 'Sports car', '/cars/sports-car', { parent_menu_id: 'car' })]
    api.blocks = [item('sports-car', 'car', { title: 'Sports car', in_menu: true })]
    go('/car')
    render(<Root />)
    await screen.findByRole('heading', { level: 1, name: 'Our Car Services' })
    const bar = screen.getByRole('navigation', { name: 'Main' })
    await userEvent.setup().click(within(bar).getByRole('button', { name: 'Car submenu' }))
    expect(within(bar).getAllByRole('link').map((a) => a.textContent)).not.toContain('Sports car')
    expect(within(bar).getByRole('link', { name: 'Luxury Cars' })).toBeTruthy()
  })

  test('a Car menu is the Car page with its category open, and still asks for a car quote that names it', async () => {
    api.menus = carMenus
    api.blocks = [item('lux', 'car', { title: 'Luxury Cars', url: '/luxury-cars' })]
    go('/luxury-cars')
    render(<Root />)
    expect(await screen.findByRole('heading', { level: 1, name: 'Luxury Cars' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Luxury Cars' }).getAttribute('aria-pressed')).toBe('true')
    expect(vehicles()).toEqual(['Luxury Sedan', 'Premium SUV', 'VIP & Special Occasions'])
    expect(screen.getByRole('link', { name: 'Request a car quote' }).getAttribute('href')).toBe('/request-a-quote?service=car&about=Luxury+Cars')
  })

  test('Tour suggests four destinations, each leading to a quote request, until a package is published', async () => {
    go('/tour')
    render(<Root />)
    const main = within(screen.getByRole('main'))
    expect(await main.findByRole('heading', { level: 2, name: 'Our Tour Packages' })).toBeTruthy()
    expect(await main.findByRole('heading', { level: 3, name: 'Maldives Getaway' })).toBeTruthy()
    for (const name of ['Paris Adventure', 'Switzerland Tour', 'Dubai Excursion']) {
      expect(main.getByRole('heading', { level: 3, name })).toBeTruthy()
    }
    expect(main.getByRole('link', { name: 'Request a quote for Maldives Getaway' }).getAttribute('href'))
      .toBe('/request-a-quote?service=tour&about=Maldives')
    expect(main.getByRole('link', { name: 'Request a tour quote' }).getAttribute('href')).toBe('/request-a-quote?service=tour')
    expect(main.getByRole('link', { name: 'Book a stay' }).getAttribute('href')).toBe('/book-now')
    for (const perk of ['Best Travel Deals', 'Trusted Service', '24/7 Support', 'Worldwide Destinations']) {
      expect(main.getByRole('heading', { level: 3, name: perk })).toBeTruthy()
    }
    expect(main.queryByText(/reviews|\$\d/)).toBeNull() // no invented prices or ratings
    expect(main.getByText(/Planning a trip and want it organised/)).toBeTruthy()
  })

  test('Tour shows the published packages, with the price on the card, instead of the suggestions', async () => {
    api.blocks = [
      item('Hill', 'tour', { title: 'Hill Station', price: 'From 4,999', attributes: { destination: 'Shimla', duration: '4 days' } }),
      block('t-hero', 'tour', { title: '', description: '' }), // an empty heading block keeps the built-in introduction
    ]
    go('/tour')
    render(<Root />)
    const list = await screen.findByRole('region', { name: 'Tour listings' })
    expect(within(list).getByRole('heading', { name: 'Hill Station' })).toBeTruthy()
    expect(within(list).getByText('From 4,999')).toBeTruthy()
    expect(within(list).getByText('Shimla')).toBeTruthy()
    expect(within(list).getByRole('link', { name: 'View details of Hill Station' }).getAttribute('href')).toBe('/tours/hill')
    expect(screen.queryByText('Maldives Getaway')).toBeNull()
    expect(screen.getByText(/Planning a trip and want it organised/)).toBeTruthy()
  })

  test('cards on the section page, each leading to its own page', async () => {
    const user = userEvent.setup()
    api.blocks = [
      item('dehradun', 'location', {
        title: 'Dehradun', url: '/doon-villa', price: 'From ₹900', description: 'In the valley.',
        attributes: { address: 'Rajpur Road' }, images: [picture('a'), picture('b')],
      }),
      item('Delhi', 'location'),
      item('Draft', 'location', { status: 'draft' }),
      item('Hidden', 'location', { visible: false }),
    ]
    go('/location')
    render(<Root />)
    const list = await screen.findByRole('region', { name: 'Dehradun listings' })
    expect(within(list).getAllByRole('heading').map((h) => h.textContent)).toEqual(['Dehradun'])
    expect(within(list).getByText('From ₹900')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Delhi' }))
    expect(within(await screen.findByRole('region', { name: 'Delhi listings' })).getAllByRole('heading').map((h) => h.textContent)).toEqual(['Delhi'])
    await user.click(screen.getByRole('button', { name: 'Dehradun' }))

    await user.click(within(await screen.findByRole('region', { name: 'Dehradun listings' })).getByRole('link', { name: 'View details of Dehradun' }))
    expect(window.location.pathname).toBe('/doon-villa')
    expect(await screen.findByRole('heading', { level: 1, name: 'Dehradun' })).toBeTruthy()
    expect(screen.getByText('Rajpur Road')).toBeTruthy()
    expect(screen.getByRole('img', { name: 'Picture a' })).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Show picture 2 of 2' }))
    expect(screen.getByRole('img', { name: 'Picture b' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Book a stay in Dehradun' }).getAttribute('href')).toBe('/book-now?destination=Dehradun')
    expect(document.title).toContain('Dehradun')
  })

  describe('the Location page', () => {
    const PLACES = [...MENUS.filter((m) => m.menu_id !== 'shimla'),
      ...['Dehradun', 'Chandigarh', 'Shimla', 'Delhi', 'Hyderabad'].map((n) => menu(n.toLowerCase(), n, `/${n.toLowerCase()}`, { parent_menu_id: 'loc' }))]
    const entry = (name) => item(`entry-${name}`, 'location', { title: name, url: `/${name.toLowerCase()}`, description: `${name} in a sentence.` })
    const main = () => within(screen.getByRole('main'))

    test('the heading, the five destinations and their cards, and the four benefits', async () => {
      api.menus = PLACES
      api.blocks = ['Dehradun', 'Chandigarh', 'Shimla', 'Delhi', 'Hyderabad'].map((n) => ({ ...entry(n), description: '' })) // as set up
      go('/location')
      render(<Root />)
      expect(await main().findByRole('heading', { level: 1, name: 'Our Locations' })).toBeTruthy()
      expect(main().getByText('Explore our premium destinations across India for a memorable stay.')).toBeTruthy()
      const buttons = within(main().getByRole('group', { name: 'Destinations' })).getAllByRole('button')
      expect(buttons.map((b) => b.textContent)).toEqual(['Dehradun', 'Chandigarh', 'Shimla', 'Delhi', 'Hyderabad'])
      expect(buttons[0].getAttribute('aria-pressed')).toBe('true')
      for (const text of ['Nature, peace and comfort in the Doon Valley.', 'Modern city with serene surroundings.',
        'A charming hill station for your perfect getaway.', 'Experience history, culture and modernity.',
        'A perfect blend of tradition and technology.', 'Scenic Beauty', 'Green Spaces', 'Cool Weather', 'Heritage', 'IT Hub']) {
        expect(main().getByText(text)).toBeTruthy()
      }
      // the destinations' own listings are not properties
      expect(main().queryByRole('region', { name: /listings$/ })).toBeNull()
      expect(main().getByRole('link', { name: 'Explore more of Shimla' }).getAttribute('href')).toBe('/shimla')
      expect(main().getByRole('link', { name: 'Explore more of Hyderabad' }).getAttribute('href')).toBe('/hyderabad')
      for (const perk of ['Easy Travel', 'Safe & Secure', '24/7 Support', 'Explore India']) {
        expect(main().getByRole('heading', { level: 3, name: perk })).toBeTruthy()
      }
      expect(main().queryByText(/reviews/)).toBeNull() // no invented ratings
    })

    test('a destination without a property says so, and offers the booking and quote forms instead of made-up cards', async () => {
      const user = userEvent.setup()
      api.menus = PLACES
      api.blocks = [entry('Dehradun')]
      go('/location')
      render(<Root />)
      expect(await main().findByRole('heading', { level: 3, name: 'No homestays are listed in Dehradun yet' })).toBeTruthy()
      expect(main().getByRole('link', { name: 'Book a stay in Dehradun' }).getAttribute('href')).toBe('/book-now?destination=Dehradun')
      await user.click(main().getByRole('button', { name: 'Hyderabad' }))
      expect(main().getByRole('button', { name: 'Hyderabad' }).getAttribute('aria-pressed')).toBe('true')
      expect(main().getByRole('button', { name: 'Dehradun' }).getAttribute('aria-pressed')).toBe('false')
      expect(main().getByRole('heading', { level: 3, name: 'No homestays are listed in Hyderabad yet' })).toBeTruthy()
      expect(main().getByRole('link', { name: 'Request a quote' }).getAttribute('href')).toBe('/request-a-quote?destination=Hyderabad')
      expect(main().queryByRole('region', { name: /listings$/ })).toBeNull()
    })

    test('the properties of a destination: what was published for them, and nothing more', async () => {
      const user = userEvent.setup()
      api.menus = PLACES
      api.blocks = [
        entry('Shimla'),
        item('pine', 'location', {
          title: 'Pine Cottage', attributes: { address: 'Mall Road, Shimla' }, price: 'From ₹2,500 a night',
          description: 'Quiet rooms among the pines.', details: ['Wi-Fi', 'Breakfast', 'Fireplace'], images: [picture('pine')],
        }),
        item('ridge', 'location', { title: 'Ridge View', description: 'A stay near the Ridge in Shimla.' }),
        item('hut', 'location', { title: 'Beach Hut', attributes: { address: 'Goa' } }),
      ]
      go('/location')
      render(<Root />)
      await main().findByRole('heading', { level: 3, name: 'No homestays are listed in Dehradun yet' })
      await user.click(main().getByRole('button', { name: 'Shimla' }))
      const list = main().getByRole('region', { name: 'Shimla listings' })
      expect(within(list).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Pine Cottage', 'Ridge View'])
      expect(within(list).getByText('Mall Road, Shimla')).toBeTruthy()
      expect(within(list).getByText('From ₹2,500 a night')).toBeTruthy()
      expect(within(list).getByRole('img', { name: 'Picture pine' })).toBeTruthy()
      expect(within(list).getByRole('list', { name: 'Facilities at Pine Cottage' }).textContent).toBe('Wi-FiBreakfastFireplace')
      expect(within(list).getByRole('link', { name: 'View details of Pine Cottage' }).getAttribute('href')).toBe('/locations/pine')
      expect(within(list).getByRole('link', { name: 'Book Pine Cottage' }).getAttribute('href')).toBe('/book-now?destination=Pine+Cottage')
      expect(within(list).queryByText(/Available/)).toBeNull() // no availability was entered
      // a property that names none of the five is still shown, below
      expect(within(main().getByRole('region', { name: 'More places listings' })).getByRole('heading', { level: 3, name: 'Beach Hut' })).toBeTruthy()
    })

    test('Explore More leads to the destination page, which keeps its own page and booking link', async () => {
      const user = userEvent.setup()
      api.menus = PLACES
      api.blocks = [entry('Delhi')]
      go('/location?destination=delhi')
      render(<Root />)
      await main().findByRole('heading', { level: 1, name: 'Our Locations' })
      expect(main().getByRole('button', { name: 'Delhi' }).getAttribute('aria-pressed')).toBe('true') // opened by the address
      await user.click(main().getByRole('link', { name: 'Explore more of Delhi' }))
      expect(window.location.pathname).toBe('/delhi')
      expect(await screen.findByRole('heading', { level: 1, name: 'Delhi' })).toBeTruthy()
      expect(screen.getByRole('link', { name: 'Book a stay in Delhi' }).getAttribute('href')).toBe('/book-now?destination=Delhi')
    })
  })

  describe('a destination page', () => {
    const PLACES = [...MENUS.filter((m) => m.menu_id !== 'shimla'),
      ...['Dehradun', 'Chandigarh', 'Shimla', 'Delhi', 'Hyderabad'].map((n) => menu(n.toLowerCase(), n, `/${n.toLowerCase()}`, { parent_menu_id: 'loc' }))]
    const entry = (name) => item(`entry-${name}`, 'location', { title: name, url: `/${name.toLowerCase()}`, description: `${name} in a sentence.` })
    const main = () => within(screen.getByRole('main'))

    test('with no property published: the sections and a message, never a blank page', async () => {
      api.menus = PLACES
      api.blocks = [entry('Shimla')] // the listing that stands for the destination itself
      go('/shimla')
      render(<Root />)
      expect(await main().findByRole('heading', { level: 1, name: 'Shimla' })).toBeTruthy()
      expect(main().getAllByText('Shimla in a sentence.')).toHaveLength(1) // the introduction, once
      expect(main().getByRole('link', { name: 'Book a stay in Shimla' }).getAttribute('href')).toBe('/book-now?destination=Shimla')
      expect(main().getByRole('link', { name: 'Request a quote' }).getAttribute('href')).toBe('/request-a-quote?destination=Shimla')
      const chips = within(main().getByRole('navigation', { name: 'All destinations' })).getAllByRole('link')
      expect(chips.map((c) => c.textContent)).toEqual(['Dehradun', 'Chandigarh', 'Shimla', 'Delhi', 'Hyderabad'])
      expect(chips[2].getAttribute('aria-current')).toBe('page')
      expect(main().getByRole('heading', { level: 3, name: 'No properties available in this destination yet.' })).toBeTruthy()
      expect(main().getByRole('link', { name: 'Explore other destinations' }).getAttribute('href')).toBe('/location')
      expect(main().getByRole('link', { name: 'Book a Stay' }).getAttribute('href')).toBe('/book-now?destination=Shimla')
      expect(main().getByRole('link', { name: 'Request a Quote' }).getAttribute('href')).toBe('/request-a-quote?destination=Shimla')
      expect(main().getByText('Jakhu Temple')).toBeTruthy()
      expect(main().getByText('Kufri')).toBeTruthy()
      expect(main().getByRole('heading', { level: 2, name: 'Facilities and services' })).toBeTruthy()
      expect(main().getByRole('heading', { level: 2, name: 'Shimla highlights' })).toBeTruthy()
      expect(main().queryByRole('region', { name: 'Shimla listings' })).toBeNull()
    })

    test('what the administrator changes in a destination\'s own entry shows on its card and its page', async () => {
      api.menus = PLACES
      api.blocks = [
        item('entry-Shimla', 'location', { title: 'Shimla Hills', url: '/shimla', description: 'Our own words about the hills.' }),
        { ...entry('Delhi'), description: '' },
      ]
      go('/shimla')
      render(<Root />)
      // renamed: still its landing page, with the new name and text
      expect(await main().findByRole('heading', { level: 1, name: 'Shimla Hills' })).toBeTruthy()
      expect(main().getAllByText('Our own words about the hills.')).toHaveLength(1)
      expect(main().getByRole('navigation', { name: 'All destinations' })).toBeTruthy()
      cleanup()
      go('/location')
      render(<Root />)
      expect(await main().findByRole('heading', { level: 2, name: 'Shimla Hills' })).toBeTruthy()
      expect(main().getByText('Our own words about the hills.')).toBeTruthy()
      // left as set up, a card keeps the short text of the design
      expect(main().getByText('Experience history, culture and modernity.')).toBeTruthy()
    })

    test('the listing\'s own text wins over the heading block that was set up with the default text', async () => {
      api.menus = PLACES
      api.blocks = [
        item('entry-Delhi', 'location', { title: 'Delhi', url: '/delhi', description: 'Written in the listing.' }),
        block('h', 'location', { page_key: 'delhi', description: "Delhi, India's capital, combines historic monuments with a busy modern city and is the main arrival point for travel across north India." }),
      ]
      go('/delhi')
      render(<Root />)
      expect(await main().findByText('Written in the listing.')).toBeTruthy()
      expect(main().queryByText(/combines historic monuments/)).toBeNull()
    })

    test('the Location page opens at the first destination that has a property', async () => {
      api.menus = PLACES
      api.blocks = [item('villa', 'location', { title: 'Hill Villa', attributes: { address: 'Chail, near Shimla' } })]
      go('/location')
      render(<Root />)
      const list = await main().findByRole('region', { name: 'Shimla listings' })
      expect(within(list).getByRole('heading', { level: 3, name: 'Hill Villa' })).toBeTruthy()
      expect(main().getByRole('button', { name: 'Shimla' }).getAttribute('aria-pressed')).toBe('true')
    })

    test('with properties published for it: their cards, and no message', async () => {
      api.menus = PLACES
      api.blocks = [
        entry('Shimla'),
        item('pine', 'location', { title: 'Pine Cottage', attributes: { address: 'Mall Road, Shimla' }, price: 'From ₹2,500 a night', details: ['Wi-Fi'], images: [picture('pine')] }),
        item('bay', 'location', { title: 'Bay Villa', attributes: { address: 'Hyderabad' } }), // another destination's
      ]
      go('/shimla')
      render(<Root />)
      const list = await main().findByRole('region', { name: 'Shimla listings' })
      expect(within(list).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Pine Cottage'])
      expect(within(list).getByText('From ₹2,500 a night')).toBeTruthy()
      expect(within(list).getByRole('link', { name: 'Book Pine Cottage' }).getAttribute('href')).toBe('/book-now?destination=Pine+Cottage')
      expect(main().queryByText('No properties available in this destination yet.')).toBeNull()
      expect(main().queryByText('Bay Villa')).toBeNull()
    })

    test('the heading block written for the page supplies its heading, text and picture', async () => {
      api.menus = PLACES
      api.blocks = [entry('Delhi'), block('h', 'location', { page_key: 'delhi', title: 'Delhi, the capital', description: 'Written by the owner.', background_image: picture('cover') })]
      go('/delhi')
      render(<Root />)
      expect(await main().findByRole('heading', { level: 1, name: 'Delhi, the capital' })).toBeTruthy()
      expect(main().getByText('Written by the owner.')).toBeTruthy()
      expect(main().queryByText('Delhi in a sentence.')).toBeNull()
      expect(main().getAllByRole('img', { name: 'Picture cover' }).length).toBeGreaterThan(0)
    })

    test('a destination the admin invented keeps the general page', async () => {
      api.menus = [...PLACES, menu('goa', 'Goa Trip', '/goa-trip', { parent_menu_id: 'loc' })]
      api.blocks = []
      go('/goa-trip')
      render(<Root />)
      expect(await main().findByRole('heading', { level: 1, name: 'Goa Trip' })).toBeTruthy()
      expect(main().queryByRole('navigation', { name: 'All destinations' })).toBeNull()
    })
  })

  test('the way back from a listing follows the section menu, and is left out without one', async () => {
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
    expect(screen.queryByRole('link', { name: '← All services' })).toBeNull()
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
  test('cars are managed by subcategory: the tab is the one a new car is filed under', async () => {
    const user = userEvent.setup()
    signedIn()
    api.blocks = [
      item('eco', 'car', { title: 'Swift', attributes: { category: 'Car Rental' } }),
      item('lux', 'car', { title: 'Audi A6', attributes: { category: 'Luxury Cars' } }),
      item('old', 'car', { title: 'Old Van', attributes: {} }), // written before subcategories: a Car Rental one
    ]
    go('/admin/content?section=car')
    render(<Root />)
    const tabs = await screen.findByRole('group', { name: 'Subcategory of Car' })
    expect(within(tabs).getAllByRole('button').map((b) => b.textContent)).toEqual(
      ['All cars (3)', 'Car Rental (2)', 'Self Drive Cars (0)', 'With Driver (0)', 'Luxury Cars (1)'])
    await user.click(within(tabs).getByRole('button', { name: 'Luxury Cars (1)' }))
    expect(screen.getByRole('heading', { name: 'Audi A6' })).toBeTruthy()
    expect(screen.queryByRole('heading', { name: 'Swift' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Add New Car' }))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByLabelText('Subcategory').value).toBe('Luxury Cars')
    await user.type(within(dialog).getByLabelText('Name'), 'BMW 7')
    await user.click(within(dialog).getByRole('button', { name: 'Save & publish' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(sent('POST', '/api/content')[0].body.attributes).toMatchObject({ category: 'Luxury Cars' })
  })

  test('a location is filed under a city; an attraction shows only on its own city page', async () => {
    api.menus = [...MENUS.filter((m) => m.menu_id !== 'shimla'),
      ...['Hyderabad', 'Delhi'].map((n) => menu(n.toLowerCase(), n, `/${n.toLowerCase()}`, { parent_menu_id: 'loc' }))]
    api.blocks = [
      item('golconda', 'location', { title: 'Golconda Fort', description: 'A fort of the Qutb Shahi kings.', attributes: { city: 'Hyderabad', kind: 'attraction' } }),
      item('stay', 'location', { title: 'Lake View', attributes: { city: 'Hyderabad' } }),
    ]
    go('/hyderabad')
    render(<Root />)
    const sights = await within(screen.getByRole('main')).findByRole('region', { name: 'Hyderabad places to visit listings' })
    expect(within(sights).getByRole('heading', { level: 3, name: 'Golconda Fort' })).toBeTruthy()
    expect(within(sights).queryByRole('link', { name: /^Book / })).toBeNull() // nothing to book
    const stays = within(screen.getByRole('main')).getByRole('region', { name: 'Hyderabad listings' })
    expect(within(stays).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Lake View'])
    cleanup()
    go('/delhi')
    render(<Root />)
    await within(screen.getByRole('main')).findByRole('heading', { level: 1, name: 'Delhi' })
    expect(screen.queryByText('Golconda Fort')).toBeNull()
  })

  test('a new location is checked, then saved and published', async () => {
    const user = userEvent.setup()
    signedIn()
    go('/admin/content?section=location')
    render(<Root />)
    await user.click(await screen.findByRole('button', { name: 'Add New Location' }))
    const dialog = screen.getByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Save & publish' }))
    expect(within(dialog).getAllByRole('alert').map((a) => a.textContent)).toEqual(['Enter a name.', 'Choose a city.'])
    expect(sent('POST', '/api/content')).toHaveLength(0)

    await user.type(within(dialog).getByLabelText('Name'), 'Mussoorie')
    await user.selectOptions(within(dialog).getByLabelText('City'), 'Dehradun')
    await user.type(within(dialog).getByLabelText('Address / location information'), 'Mall Road')
    await user.type(within(dialog).getByLabelText('Starting price'), 'From ₹1,200')
    await user.click(within(dialog).getByRole('button', { name: 'Save & publish' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(sent('POST', '/api/content')[0].body).toMatchObject({
      section_name: 'location', page_key: '', section_type: 'item', title: 'Mussoorie', price: 'From ₹1,200',
      attributes: { address: 'Mall Road', city: 'Dehradun', kind: '' }, in_menu: true, visible: true,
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
