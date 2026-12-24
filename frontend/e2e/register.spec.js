// Register beside Login: a visitor makes an account from the website, signs in, lands on My account,
// and the server keeps them out of everything that is for administrators.
import { randomBytes } from 'node:crypto'
import { API_URL, NAV_LINKS } from './env.js'
import { expect, test as base } from './fixtures.js'
import { MenusPage } from './pages/MenusPage.js'

const test = base.extend({
  menusPage: async ({ page }, use) => { await use(new MenusPage(page)) },
  // a visitor of this test's own: the server is shared, and an email can be used once
  visitor: async ({}, use) => {
    const token = randomBytes(5).toString('hex')
    await use({ username: `visitor-${token}`, email: `visitor-${token}@example.com`, password: `pw-${randomBytes(9).toString('base64url')}` })
  },
})

async function fillRegister(page, { username, email, password }, confirm = password) {
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Email', { exact: true }).fill(email)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByLabel('Confirm password').fill(confirm)
}

test('Register is in the navigation right after Login', async ({ menusPage }) => {
  await menusPage.openWebsite()
  const names = await menusPage.navNames()
  expect(names.indexOf('Register')).toBe(names.indexOf('Login') + 1)
  expect(names).toEqual(expect.arrayContaining(NAV_LINKS))
})

test('a visitor registers from the navigation, signs in, and reaches My account', async ({ page, menusPage, visitor }) => {
  await menusPage.openWebsite()
  await menusPage.openMenu('Register')
  await expect(page).toHaveURL(/\/register$/)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Register')

  await fillRegister(page, visitor)
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByRole('heading', { name: 'Account created' })).toBeVisible()
  await expect(page.getByLabel('Password', { exact: true })).toHaveCount(0) // the password does not stay on the page

  await page.getByRole('main').getByRole('link', { name: 'Sign in' }).click()
  await expect(page).toHaveURL(/\/admin$/)
  await menusPage.signIn(visitor.username, visitor.password)

  await expect(page).toHaveURL(/\/account$/)
  await expect(page.getByRole('main')).toContainText(`Welcome, ${visitor.username}`)
  await expect(page.getByRole('link', { name: 'Book a stay' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Open the admin dashboard' })).toHaveCount(0)

  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByText('You are not signed in.')).toBeVisible()
  expect(await page.evaluate(() => sessionStorage.getItem('ssHomeStayAdminSession'))).toBeNull()
})

test('the sign-in card has Register beside Sign in', async ({ page }) => {
  await page.goto('/admin')
  const tabs = page.getByRole('navigation', { name: 'Sign in or register' })
  await expect(tabs.getByText('Sign in')).toHaveAttribute('aria-current', 'page')
  await tabs.getByRole('link', { name: 'Register' }).click()
  await expect(page).toHaveURL(/\/register$/)
  await expect(page.getByRole('button', { name: 'Create account' })).toBeVisible()
})

test('a visitor is kept out of the admin area, and the server refuses their token', async ({ page, request, visitor, menusPage }) => {
  const made = await request.post(`${API_URL}/api/auth/register`, { data: visitor })
  expect(made.status()).toBe(201)
  await page.goto('/admin')
  await menusPage.signIn(visitor.email, visitor.password)
  await expect(page).toHaveURL(/\/account$/)

  for (const path of ['/admin', '/admin/enquiries', '/customers']) {
    await page.goto(path)
    await expect(page.getByRole('heading', { name: 'Administrators only' })).toBeVisible()
    await expect(page.getByRole('region', { name: 'Customers' })).toHaveCount(0)
    await expect(page.getByRole('region', { name: 'Menus' })).toHaveCount(0)
  }

  const token = (await page.evaluate(() => JSON.parse(sessionStorage.getItem('ssHomeStayAdminSession')))).access_token
  const mine = { Authorization: `Bearer ${token}` }
  for (const url of ['/customers', '/api/inquiries']) {
    expect((await request.get(`${API_URL}${url}`, { headers: mine })).status()).toBe(403)
  }
  expect((await request.post(`${API_URL}/api/menus`, { headers: mine, data: { menu_name: 'X', menu_url: '/x' } })).status()).toBe(403)
  expect((await request.get(`${API_URL}/customers`)).status()).toBe(401)
})

test('an email that is already registered is refused, whatever its capitals', async ({ page, request, visitor }) => {
  expect((await request.post(`${API_URL}/api/auth/register`, { data: visitor })).status()).toBe(201)
  await page.goto('/register')
  await fillRegister(page, { ...visitor, email: visitor.email.toUpperCase(), username: 'someone-else' })
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByRole('form', { name: 'Register' }).getByRole('alert'))
    .toHaveText('An account with this email already exists. Sign in instead.')
  await expect(page.getByLabel('Username')).toHaveValue('someone-else')
})

test('mistakes are shown before anything is sent', async ({ page, visitor }) => {
  const sent = []
  page.on('request', (r) => { if (r.url().includes('/api/auth/register')) sent.push(r.url()) })
  await page.goto('/register')
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByRole('alert')).toHaveText(['Choose a username.', 'Enter your email.', 'Choose a password.'])

  await fillRegister(page, visitor, `${visitor.password}!`)
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByRole('alert')).toHaveText('The two passwords do not match.')
  await page.getByLabel('Password', { exact: true }).fill('short')
  await page.getByLabel('Confirm password').fill('short')
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByRole('alert')).toHaveText('Use at least 12 characters.')
  expect(sent).toEqual([])
})

test('the administrator still signs in as before and reaches the dashboard', async ({ menusPage }) => {
  await menusPage.openAdmin()
  await expect(menusPage.table).toBeVisible()
})
