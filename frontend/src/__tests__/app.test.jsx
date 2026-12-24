// Behaviour tests for the whole app against a fake in-memory API (no network).
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from '../App.jsx'

const person = (n, name) => ({
  id: `${n}a1b2c3d${n}`.padEnd(32, '0'), name, email: `p${n}@example.com`,
  mobile: '9876543210', image_key: null, image_url: null,
})

let server

const reply = (status, body) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status })

async function fakeFetch(url, options = {}) {
  const { pathname } = new URL(url)
  const method = options.method || 'GET'
  server.calls.push(`${method} ${pathname}`)
  server.credentials.push(options.credentials)

  if (method === 'GET') return reply(200, { customers: server.people, next_token: null })
  if (server.fail) return reply(502, { detail: server.fail })
  if (method === 'DELETE') {
    server.people = server.people.filter((p) => !pathname.endsWith(p.id))
    return reply(204)
  }
  const name = options.body.get('name')
  if (method === 'POST') {
    server.people = [...server.people, person(9, name)]
    return reply(201, server.people.at(-1))
  }
  server.people = server.people.map((p) => (pathname.endsWith(p.id) ? { ...p, name } : p))
  return reply(200, server.people.find((p) => pathname.endsWith(p.id)))
}

beforeEach(() => {
  server = {
    people: [person(1, 'Alice'), person(2, 'Bob')],
    calls: [], credentials: [], fail: null,
  }
  vi.stubGlobal('fetch', fakeFetch)
  vi.stubGlobal('confirm', () => true)
  URL.createObjectURL = () => 'blob:preview'
  URL.revokeObjectURL = () => {}
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

async function start() {
  const user = userEvent.setup()
  render(<App />)
  await screen.findByText('Alice')
  return user
}

const row = (name) => screen.getByText(name, { selector: 'td' }).closest('tr')
const field = (label) => screen.getByLabelText(label)
const button = (name) => screen.getByRole('button', { name })
const posts = () => server.calls.filter((c) => c.startsWith('POST /customers'))
const puts = () => server.calls.filter((c) => c.startsWith('PUT '))

async function fillForm(user, name = 'Carol') {
  await user.type(field('Customer Name'), name)
  await user.type(field('Email'), 'carol@example.com')
  await user.type(field('Mobile'), '9999999999')
}

// ---- audit issue 2: editing must never turn into a duplicate ----

test('deleting another customer keeps the edit in progress', async () => {
  const user = await start()
  await user.click(within(row('Alice')).getByRole('button', { name: 'Edit' }))
  await user.click(within(row('Bob')).getByRole('button', { name: 'Delete' }))
  await waitFor(() => expect(screen.queryByText('Bob')).toBeNull())

  expect(field('Customer Name').value).toBe('Alice')
  await user.click(button('Update Customer'))
  await waitFor(() => expect(puts()).toHaveLength(1))
  expect(posts()).toHaveLength(0)
})

test('deleting the customer being edited empties the form', async () => {
  const user = await start()
  await user.click(within(row('Alice')).getByRole('button', { name: 'Edit' }))
  await user.click(within(row('Alice')).getByRole('button', { name: 'Delete' }))
  await waitFor(() => expect(field('Customer Name').value).toBe(''))
  expect(button('Add Customer')).toBeTruthy()
})

// ---- audit issue 3: a failed save keeps what was typed ----

test('a failed add keeps the typed values and shows the real reason', async () => {
  const user = await start()
  server.fail = 'S3 bucket does not exist.'
  await fillForm(user)
  await user.upload(field('Choose Image'), new File(['x'], 'me.png', { type: 'image/png' }))
  await user.click(button('Add Customer'))

  expect((await screen.findByRole('alert')).textContent).toContain('S3 bucket does not exist.')
  expect(field('Customer Name').value).toBe('Carol')
  expect(field('Email').value).toBe('carol@example.com')
  expect(field('Mobile').value).toBe('9999999999')
  expect(screen.getByText('me.png')).toBeTruthy()
})

test('a failed update stays in edit mode with the typed values', async () => {
  const user = await start()
  await user.click(within(row('Alice')).getByRole('button', { name: 'Edit' }))
  await user.clear(field('Customer Name'))
  await user.type(field('Customer Name'), 'Alicia')
  server.fail = 'AWS is busy. Please try again.'
  await user.click(button('Update Customer'))

  await screen.findByRole('alert')
  expect(field('Customer Name').value).toBe('Alicia')
  expect(button('Update Customer')).toBeTruthy()
})

test('a successful add and update clear the form', async () => {
  const user = await start()
  await fillForm(user)
  await user.click(button('Add Customer'))
  await screen.findByText('Carol', { selector: 'td' })
  expect(field('Customer Name').value).toBe('')

  await user.click(within(row('Alice')).getByRole('button', { name: 'Edit' }))
  await user.click(button('Update Customer'))
  await waitFor(() => expect(field('Customer Name').value).toBe(''))
})

// ---- audit issue 11 and Low: form validation ----

test('mobile with letters is refused before anything is sent', async () => {
  const user = await start()
  await user.type(field('Customer Name'), 'Carol')
  await user.type(field('Email'), 'carol@example.com')
  await user.type(field('Mobile'), 'call 1234567')
  await user.click(button('Add Customer'))
  expect(screen.getByText(/Use digits, spaces/)).toBeTruthy()
  expect(posts()).toHaveLength(0)
})

test('a wrong-file-type error does not carry over to the next edit', async () => {
  const user = userEvent.setup({ applyAccept: false })
  render(<App />)
  await screen.findByText('Alice')
  await user.upload(field('Choose Image'), new File(['x'], 'a.txt', { type: 'text/plain' }))
  expect(screen.getByText(/Unsupported type/)).toBeTruthy()

  await user.click(within(row('Alice')).getByRole('button', { name: 'Edit' }))
  expect(screen.queryByText(/Unsupported type/)).toBeNull()
  await user.click(button('Update Customer'))
  await waitFor(() => expect(puts()).toHaveLength(1))
})

// ---- no sign-in: the app opens straight onto the customers ----

test('the app opens directly, with no sign-in or password screen', async () => {
  await start()
  expect(server.calls).toEqual(['GET /customers'])
  expect(screen.queryByRole('button', { name: /sign (in|out)/i })).toBeNull()
  expect(screen.queryByRole('heading', { name: /sign[- ]in/i })).toBeNull()
  expect(document.querySelector('input[type="password"]')).toBeNull()
  expect(field('Customer Name')).toBeTruthy()
  expect(server.credentials).toEqual([undefined]) // no cookies are sent
})

test('an unreachable server shows the reason, and Retry loads the customers', async () => {
  let down = true
  vi.stubGlobal('fetch', async (url, options) => {
    if (down) throw new TypeError('network down')
    return fakeFetch(url, options)
  })
  const user = userEvent.setup()
  render(<App />)
  expect((await screen.findByRole('alert')).textContent).toContain('Cannot reach the server.')

  down = false
  await user.click(button('Retry'))
  await screen.findByText('Alice')
  expect(screen.queryByRole('alert')).toBeNull()
})

test('Edit scrolls to the form and focuses it, every time', async () => {
  const scrolled = vi.fn()
  Element.prototype.scrollIntoView = scrolled
  const user = await start()
  const edit = within(row('Alice')).getByRole('button', { name: 'Edit' })
  await user.click(edit)
  await user.click(edit)

  expect(scrolled).toHaveBeenCalledTimes(2)
  expect(document.activeElement).toBe(screen.getByRole('region', { name: 'Edit Customer' }))
  delete Element.prototype.scrollIntoView
})

test('a typed ID is sent when adding, and locked when editing', async () => {
  let sent
  vi.stubGlobal('fetch', async (url, options = {}) => {
    if (options.method === 'POST') sent = options.body.get('id')
    return fakeFetch(url, options)
  })
  const user = await start()
  await user.type(field('ID'), 'EMP-7')
  await fillForm(user)
  await user.click(button('Add Customer'))
  await screen.findByText('Carol', { selector: 'td' })
  expect(sent).toBe('EMP-7')
  expect(field('ID').value).toBe('')

  await user.click(within(row('Alice')).getByRole('button', { name: 'Edit' }))
  expect(field('ID').readOnly).toBe(true)
})
