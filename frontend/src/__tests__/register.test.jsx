// Register beside Login: the form and its rules, the pages around it (navbar, sign-in card,
// My account), and what a visitor who signed in can and cannot reach. Fake in-memory API, no network.
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import Root from '../Root.jsx'
import { MAX_PASSWORD, MIN_PASSWORD, validateRegister } from '../registerValidation.js'
import { BUILT_IN_PAGES, resolveRoute } from '../siteRoutes.js'

const ADMIN_TOKEN = 'admin-token'
const VISITOR_TOKEN = 'visitor-token'
const PASSWORD = 'correct horse battery'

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

let api
const reply = (status, body) => new Response(body === undefined ? null : JSON.stringify(body), { status })

async function fakeFetch(url, options = {}) {
  const { pathname } = new URL(url)
  const method = options.method || 'GET'
  const auth = (options.headers || {}).Authorization
  const body = options.body && typeof options.body === 'string' ? JSON.parse(options.body) : null
  api.calls.push({ method, pathname, auth, body })
  if (api.down) throw new TypeError('network down')

  if (pathname === '/api/auth/register') {
    if (api.registerFails) return reply(502, { detail: 'AWS is busy. Please try again.' })
    if (api.users.has(body.email)) return reply(409, { detail: 'An account with this email already exists. Sign in instead.' })
    api.users.set(body.email, body)
    return reply(201, { username: body.username, email: body.email, message: 'Your account is ready. You can sign in now.' })
  }
  if (pathname === '/api/auth/login') {
    if (body.username === 'owner' && body.password === 'right-password') {
      return reply(200, { access_token: ADMIN_TOKEN, username: 'owner', name: 'owner', role: 'admin', tenant_id: 't', expires_in: 3600, token_type: 'bearer' })
    }
    const user = api.users.get(body.username)
    return user && user.password === body.password
      ? reply(200, { access_token: VISITOR_TOKEN, username: user.username, name: user.username, role: 'user', roles: ['user'], tenant_id: 't', expires_in: 3600, token_type: 'bearer' })
      : reply(401, { detail: 'Incorrect username or password.' })
  }
  if (pathname === '/api/auth/logout') return reply(204)
  if (pathname === '/api/auth/me') {
    if (api.expired) return reply(401, { detail: 'Your session has expired. Please sign in again.' })
    return auth === `Bearer ${VISITOR_TOKEN}` && !api.promoted
      ? reply(200, { user_id: 'u1', username: 'asha', name: 'asha', email: 'asha@example.com', role: 'user', roles: ['user'], tenant_id: 't' })
      : reply(200, { username: 'owner', name: 'owner', role: 'admin', roles: ['admin'], tenant_id: 't' })
  }
  if (pathname === '/api/menus') {
    if (auth) return reply(403, { detail: 'Only administrators can do this.' })
    return reply(200, api.menus)
  }
  return reply(403, { detail: 'Only administrators can do this.' }) // everything else is for administrators
}

beforeEach(() => {
  api = {
    calls: [], down: false, expired: false, registerFails: false, users: new Map(),
    menus: [menu(1, 'About Us', '/about-us'), menu(2, 'Login', '/admin'), menu(3, 'Register', '/register', { style: 'primary' })],
  }
  vi.stubGlobal('fetch', fakeFetch)
  sessionStorage.clear()
  window.scrollTo = () => {}
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const go = (path) => window.history.pushState({}, '', path)
const SESSION_KEY = 'ssHomeStayAdminSession'
const visitorSession = () => sessionStorage.setItem(SESSION_KEY, JSON.stringify({
  access_token: VISITOR_TOKEN, username: 'asha', name: 'asha', role: 'user', roles: ['user'] }))
const adminSession = () => sessionStorage.setItem(SESSION_KEY, JSON.stringify({
  access_token: ADMIN_TOKEN, username: 'owner', role: 'admin' }))
const registerCalls = () => api.calls.filter((c) => c.pathname === '/api/auth/register')

async function fill(user, { username = 'asha', email = 'Asha@Example.com', password = PASSWORD, confirm = password } = {}) {
  if (username) await user.type(await screen.findByLabelText('Username'), username)
  if (email) await user.type(screen.getByLabelText('Email'), email)
  if (password) await user.type(screen.getByLabelText('Password'), password)
  if (confirm) await user.type(screen.getByLabelText('Confirm password'), confirm)
}
const submit = (user) => user.click(screen.getByRole('button', { name: 'Create account' }))

// ------------------------------------------------------------------ the rules

describe('validateRegister', () => {
  const good = { username: 'asha', email: 'asha@example.com', password: PASSWORD, confirm: PASSWORD, website: '' }

  test('accepts good details and tidies the username and email, not the password', () => {
    const { errors, data } = validateRegister({ ...good, username: '  asha.rao ', email: ' Asha@Example.COM ', password: ' spaced password ', confirm: ' spaced password ' })
    expect(errors).toEqual({})
    expect(data).toEqual({ username: 'asha.rao', email: 'asha@example.com', password: ' spaced password ', website: '' })
  })

  test.each([
    [{ username: '' }, 'username', 'Choose a username.'],
    [{ username: '   ' }, 'username', 'Choose a username.'],
    [{ username: 'ab' }, 'username', `Use 3-32 characters: letters, digits, dot, underscore or dash, starting with a letter or digit.`],
    [{ username: 'x'.repeat(33) }, 'username', `Use 3-32 characters: letters, digits, dot, underscore or dash, starting with a letter or digit.`],
    [{ username: 'a b' }, 'username', `Use 3-32 characters: letters, digits, dot, underscore or dash, starting with a letter or digit.`],
    [{ username: 'a@b.com' }, 'username', `Use 3-32 characters: letters, digits, dot, underscore or dash, starting with a letter or digit.`],
    [{ username: '-asha' }, 'username', `Use 3-32 characters: letters, digits, dot, underscore or dash, starting with a letter or digit.`],
    [{ email: '' }, 'email', 'Enter your email.'],
    [{ email: 'nope' }, 'email', 'Enter a valid email address.'],
    [{ email: 'a b@example.com' }, 'email', 'Enter a valid email address.'],
    [{ password: '', confirm: '' }, 'password', 'Choose a password.'],
    [{ password: 'short', confirm: 'short' }, 'password', `Use at least ${MIN_PASSWORD} characters.`],
    [{ password: 'x'.repeat(MAX_PASSWORD + 1), confirm: 'x'.repeat(MAX_PASSWORD + 1) }, 'password', `Use ${MAX_PASSWORD} characters or fewer.`],
    [{ password: 'aaaaaaaaaaaaaaaa', confirm: 'aaaaaaaaaaaaaaaa' }, 'password', 'Choose a password that is not your username or email and not a repeated character.'],
    [{ password: 'asha@example.com', confirm: 'asha@example.com' }, 'password', 'Choose a password that is not your username or email and not a repeated character.'],
    [{ password: 'ASHA', confirm: 'ASHA' }, 'password', `Use at least ${MIN_PASSWORD} characters.`],
    [{ username: 'asha.rao.asha', password: 'ASHA.RAO.ASHA', confirm: 'ASHA.RAO.ASHA' }, 'password', 'Choose a password that is not your username or email and not a repeated character.'],
    [{ confirm: 'something else entirely' }, 'confirm', 'The two passwords do not match.'],
  ])('refuses %j', (change, field, message) => {
    expect(validateRegister({ ...good, ...change }).errors[field]).toBe(message)
  })

  test('the length limits are included', () => {
    expect(validateRegister({ ...good, password: 'abcd1234efgh', confirm: 'abcd1234efgh' }).errors).toEqual({})
    expect(validateRegister({ ...good, password: 'ab12'.repeat(32), confirm: 'ab12'.repeat(32) }).errors).toEqual({})
  })
})

describe('routes', () => {
  test('Register and My account are built-in pages that open with or without menus', () => {
    expect(BUILT_IN_PAGES['/register']).toBe('register')
    expect(resolveRoute('/register', []).page).toBe('register')
    expect(resolveRoute('/Account/', []).page).toBe('account')
  })
})

// ------------------------------------------------------------------ the Register page

describe('Register page', () => {
  test('shows the form without asking the server for anything secret', async () => {
    go('/register')
    render(<Root />)
    expect(await screen.findByRole('heading', { name: 'Register' })).toBeInTheDocument()
    expect(screen.getByLabelText('Password').type).toBe('password')
    expect(screen.getByLabelText('Confirm password').type).toBe('password')
    expect(screen.getByLabelText('Password')).toHaveAttribute('autocomplete', 'new-password')
    expect(document.title).toBe('Register · SS Home Stay')
    expect(api.calls.every((c) => c.pathname === '/api/menus' && !c.auth)).toBe(true)
  })

  test('shows every mistake and sends nothing', async () => {
    go('/register')
    const user = userEvent.setup()
    render(<Root />)
    await user.click(await screen.findByRole('button', { name: 'Create account' }))
    expect((await screen.findAllByRole('alert')).map((a) => a.textContent)).toEqual([
      'Choose a username.', 'Enter your email.', 'Choose a password.'])
    expect(registerCalls()).toEqual([])
  })

  test('refuses a password that is too short or does not match, without sending it', async () => {
    go('/register')
    const user = userEvent.setup()
    render(<Root />)
    await fill(user, { password: 'short' })
    await submit(user)
    expect((await screen.findByRole('alert')).textContent).toBe(`Use at least ${MIN_PASSWORD} characters.`)
    await user.clear(screen.getByLabelText('Password'))
    await user.clear(screen.getByLabelText('Confirm password'))
    await user.type(screen.getByLabelText('Password'), PASSWORD)
    await user.type(screen.getByLabelText('Confirm password'), `${PASSWORD}!`)
    await submit(user)
    expect((await screen.findByRole('alert')).textContent).toBe('The two passwords do not match.')
    expect(registerCalls()).toEqual([])
  })

  test('sends the details, with no token, and invites the person to sign in', async () => {
    go('/register')
    const user = userEvent.setup()
    render(<Root />)
    await fill(user)
    await submit(user)
    expect(await screen.findByRole('heading', { name: 'Account created' })).toBeInTheDocument()
    expect(registerCalls()).toEqual([{
      method: 'POST', pathname: '/api/auth/register', auth: undefined,
      body: { username: 'asha', email: 'asha@example.com', password: PASSWORD, website: '' },
    }])
    expect(screen.getByRole('status').textContent).toContain('Welcome, asha.')
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/admin')
    expect(screen.queryByLabelText('Password')).toBeNull() // the password does not stay on the page
    expect(sessionStorage.getItem(SESSION_KEY)).toBeNull()  // registering does not sign anyone in
  })

  test('an email that already has an account is reported and the form stays', async () => {
    api.users.set('asha@example.com', { password: 'x' })
    go('/register')
    const user = userEvent.setup()
    render(<Root />)
    await fill(user)
    await submit(user)
    expect((await screen.findByRole('alert')).textContent).toBe('An account with this email already exists. Sign in instead.')
    expect(screen.getByLabelText('Username')).toHaveValue('asha')
    expect(screen.getByRole('button', { name: 'Create account' }).disabled).toBe(false)
  })

  test('a server or network failure is explained and can be retried', async () => {
    api.registerFails = true
    go('/register')
    const user = userEvent.setup()
    render(<Root />)
    await fill(user)
    await submit(user)
    expect((await screen.findByRole('alert')).textContent).toBe('AWS is busy. Please try again.')
    api.registerFails = false
    await submit(user)
    expect(await screen.findByRole('heading', { name: 'Account created' })).toBeInTheDocument()

    cleanup()
    api.users.clear()
    api.down = true
    go('/register')
    render(<Root />)
    await fill(user)
    await submit(user)
    // (the navigation bar reports its own "Menu unavailable" alert, so look only in the form)
    const form = within(screen.getByRole('form', { name: 'Register' }))
    expect((await form.findByRole('alert')).textContent).toBe('Cannot reach the server. Is the backend running?')
  })

  test('the hidden trap field is passed on so the server can discard form-filling programs', async () => {
    go('/register')
    const user = userEvent.setup()
    render(<Root />)
    await fill(user)
    await user.type(document.getElementById('reg-website'), 'http://spam.example')
    await submit(user)
    await screen.findByRole('heading', { name: 'Account created' })
    expect(registerCalls()[0].body.website).toBe('http://spam.example')
  })

  test('has a way back to sign in', async () => {
    go('/register')
    render(<Root />)
    expect((await screen.findAllByRole('link', { name: 'Sign in' }))[0]).toHaveAttribute('href', '/admin')
  })
})

// ------------------------------------------------------------------ beside Login

describe('Register beside Login', () => {
  test('the navbar shows the Register menu after Login and it opens the form', async () => {
    go('/')
    const user = userEvent.setup()
    render(<Root />)
    const nav = await screen.findByRole('navigation', { name: 'Main' })
    const names = [...nav.querySelectorAll('li a')].map((a) => a.textContent)
    expect(names.indexOf('Register')).toBe(names.indexOf('Login') + 1)
    await user.click(within(nav).getByRole('link', { name: 'Register' }))
    expect(await screen.findByRole('button', { name: 'Create account' })).toBeInTheDocument()
    expect(window.location.pathname).toBe('/register')
  })

  test('the sign-in card has Sign in and Register side by side', async () => {
    go('/admin')
    const user = userEvent.setup()
    render(<Root />)
    const tabs = await screen.findByRole('navigation', { name: 'Sign in or register' })
    expect(tabs.querySelector('[aria-current="page"]').textContent).toBe('Sign in')
    await user.click(tabs.querySelector('a'))
    expect(await screen.findByRole('button', { name: 'Create account' })).toBeInTheDocument()
    expect(window.location.pathname).toBe('/register')
  })

  test('the sign-in card says who signs in with what', async () => {
    go('/admin')
    render(<Root />)
    expect((await screen.findByLabelText('Email or username')).type).toBe('text')
    expect(screen.getByText(/your username or the email you registered with/)).toBeInTheDocument()
  })
})

// ------------------------------------------------------------------ a visitor signs in

describe('a registered visitor', () => {
  test('signs in on the sign-in card and lands on My account, not in the admin area', async () => {
    api.users.set('asha', { username: 'asha', email: 'asha@example.com', password: PASSWORD })
    go('/admin')
    const user = userEvent.setup()
    render(<Root />)
    await user.type(await screen.findByLabelText('Email or username'), 'asha')
    await user.type(screen.getByLabelText('Password'), PASSWORD)
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByText('asha', { selector: 'strong' })).toBeInTheDocument()
    expect(window.location.pathname).toBe('/account')
    expect(JSON.parse(sessionStorage.getItem(SESSION_KEY)).role).toBe('user')
    // nothing for administrators was ever requested with the visitor's token
    expect(api.calls.filter((c) => c.pathname !== '/api/auth/me' && c.pathname !== '/api/auth/login'
      && c.auth === `Bearer ${VISITOR_TOKEN}`)).toEqual([])
  })

  test('a wrong password stays on the card with the server\'s message', async () => {
    api.users.set('asha', { username: 'asha', email: 'asha@example.com', password: PASSWORD })
    go('/admin')
    const user = userEvent.setup()
    render(<Root />)
    await user.type(await screen.findByLabelText('Email or username'), 'asha')
    await user.type(screen.getByLabelText('Password'), 'not the password')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect((await screen.findByRole('alert')).textContent).toBe('Incorrect username or password.')
    expect(sessionStorage.getItem(SESSION_KEY)).toBeNull()
  })

  test.each(['/admin', '/admin/enquiries', '/customers'])('is told %s is for administrators and sees none of it', async (path) => {
    visitorSession()
    go(path)
    render(<Root />)
    expect(await screen.findByRole('heading', { name: 'Administrators only' })).toBeInTheDocument()
    expect(screen.getByRole('status').textContent).toContain('asha, a regular user account')
    expect(screen.getByRole('link', { name: 'My account' })).toHaveAttribute('href', '/account')
    // the only question put to the server was "who am I", to be sure the account is still not an admin
    expect(api.calls.map((c) => c.pathname)).toEqual(['/api/auth/me'])
    expect(screen.queryByRole('button', { name: 'Add Parent Menu' })).toBeNull()
    expect(screen.queryByLabelText('Email or username')).toBeNull()
  })

  test('a visitor who has been given the admin role since signing in is let in', async () => {
    visitorSession()
    api.promoted = true
    go('/admin')
    render(<Root />)
    await waitFor(() => expect(JSON.parse(sessionStorage.getItem(SESSION_KEY)).role).toBe('admin'))
    expect(screen.queryByRole('heading', { name: 'Administrators only' })).toBeNull()
  })

  test('can sign out from the notice and then sees the sign-in card', async () => {
    visitorSession()
    go('/admin')
    const user = userEvent.setup()
    render(<Root />)
    await user.click(await screen.findByRole('button', { name: 'Sign out' }))
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    expect(sessionStorage.getItem(SESSION_KEY)).toBeNull()
    expect(api.calls.some((c) => c.pathname === '/api/auth/logout' && c.auth === `Bearer ${VISITOR_TOKEN}`)).toBe(true)
  })
})

// ------------------------------------------------------------------ My account

describe('My account', () => {
  test('greets the signed-in visitor, confirms with the server, and offers the booking pages', async () => {
    visitorSession()
    go('/account')
    render(<Root />)
    expect(await screen.findByText('asha', { selector: 'strong' })).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('main').textContent).toContain('asha@example.com'))
    expect(screen.getByRole('link', { name: 'Book a stay' })).toHaveAttribute('href', '/book-now')
    expect(screen.queryByRole('link', { name: 'Open the admin dashboard' })).toBeNull()
    await waitFor(() => expect(api.calls.some((c) => c.pathname === '/api/auth/me')).toBe(true))
  })

  test('signing out ends the session on the server and here', async () => {
    visitorSession()
    go('/account')
    const user = userEvent.setup()
    render(<Root />)
    await user.click(await screen.findByRole('button', { name: 'Sign out' }))
    expect(await screen.findByText('You are not signed in.')).toBeInTheDocument()
    expect(sessionStorage.getItem(SESSION_KEY)).toBeNull()
    expect(api.calls.some((c) => c.pathname === '/api/auth/logout' && c.auth === `Bearer ${VISITOR_TOKEN}`)).toBe(true)
  })

  test('a session the server no longer accepts becomes "not signed in"', async () => {
    visitorSession()
    api.expired = true
    go('/account')
    render(<Root />)
    expect(await screen.findByText('You are not signed in.')).toBeInTheDocument()
    expect(sessionStorage.getItem(SESSION_KEY)).toBeNull()
  })

  test('nobody signed in is pointed to Sign in and Register', async () => {
    go('/account')
    render(<Root />)
    expect(await screen.findByText('You are not signed in.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/admin')
    expect(screen.getAllByRole('link', { name: 'Register' }).some((a) => a.getAttribute('href') === '/register')).toBe(true)
    expect(api.calls.some((c) => c.pathname === '/api/auth/me')).toBe(false)
  })

  test('the administrator is pointed to the dashboard, not treated as a visitor', async () => {
    adminSession()
    go('/account')
    render(<Root />)
    expect(await screen.findByRole('link', { name: 'Open the admin dashboard' })).toHaveAttribute('href', '/admin')
    expect(screen.queryByRole('link', { name: 'Book a stay' })).toBeNull()
  })
})
