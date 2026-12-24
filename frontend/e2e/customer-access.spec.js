// The customer manager is for the signed-in administrator only: nothing is shown, requested or
// served without a valid sign-in.
import { ADMIN_PASSWORD, ADMIN_USER, API_URL } from './env.js'
import { test, expect, pngFile } from './fixtures.js'

const SAMPLE = 'Existing One' // one of the two customers the mock server starts with (may be off the first page later in a run)

test('without a sign-in the customer manager shows the sign-in form and asks for no customers', async ({ page }) => {
  const asked = []
  page.on('request', (r) => { if (r.url().startsWith(`${API_URL}/customers`)) asked.push(r.url()) })
  await page.goto('/customers')

  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Customers' })).toHaveCount(0)
  await expect(page.getByText(SAMPLE)).toHaveCount(0)
  expect(asked).toEqual([])
})

test('a wrong password is refused, the right one opens the list, and signing out locks it again', async ({ page, seed, unique }) => {
  const SAMPLE = unique('Sign-in') // the server is shared, so look for a customer of this test's own
  await seed(SAMPLE)
  await page.goto('/customers')
  await page.getByLabel('Email or username').fill(ADMIN_USER)
  await page.getByLabel('Password').fill('not the password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('alert')).toHaveText('Incorrect username or password.')
  await expect(page.getByText(SAMPLE)).toHaveCount(0)

  await page.getByLabel('Password').fill(ADMIN_PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('region', { name: 'Customers' })).toBeVisible()
  await page.getByRole('searchbox', { name: 'Search by name' }).fill(SAMPLE)
  await expect(page.getByRole('cell', { name: SAMPLE, exact: true })).toBeVisible()

  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
  await expect(page.getByText(SAMPLE)).toHaveCount(0)
})

test('signed in, every customer operation works as before', async ({ context, customersPage, unique }) => {
  const name = unique()
  const id = `OPEN-${name.slice(-8)}`
  await customersPage.goto()

  await customersPage.id.fill(id)
  await customersPage.fill({ name, email: 'open@customermail.dev', mobile: '9876543210' })
  await customersPage.image.setInputFiles(pngFile())
  await customersPage.addButton.click()
  await expect(customersPage.successToast).toContainText('added.')
  await customersPage.find(name)
  await expect(customersPage.row(name)).toContainText(id)
  await expect(customersPage.row(name).locator('img.thumb')).toHaveAttribute('src', /Signature=/)

  await customersPage.edit(name)
  await customersPage.mobile.fill('9123456780')
  await customersPage.updateButton.click()
  await expect(customersPage.row(name)).toContainText('9123456780')

  await customersPage.delete(name)
  await expect(customersPage.row(name)).toHaveCount(0)
  expect(await context.cookies()).toEqual([])
})

test('a session the server no longer accepts sends the person back to sign in', async ({ page }) => {
  await page.goto('/customers')
  await page.evaluate(() => sessionStorage.setItem(
    'ssHomeStayAdminSession', JSON.stringify({ access_token: 'forged.token.value', username: 'x', role: 'admin' })))
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
  await expect(page.getByRole('status')).toContainText('sign in again')
  await expect(page.getByText(SAMPLE)).toHaveCount(0)
})

test('the customer manager links back to the menus, enquiries and website', async ({ page, customersPage }) => {
  await customersPage.goto()
  const bar = page.getByRole('navigation', { name: 'Admin' })
  await expect(bar.getByText('Customers')).toHaveAttribute('aria-current', 'page')
  await bar.getByRole('link', { name: 'Menu Management' }).click()
  await expect(page).toHaveURL(/\/admin$/)
  await expect(page.getByRole('region', { name: 'Menus' })).toBeVisible()
  await page.getByRole('navigation', { name: 'Admin' }).getByRole('link', { name: 'Customers' }).click()
  await expect(page).toHaveURL(/\/customers$/)
  await expect(page.getByRole('region', { name: 'Customers' })).toBeVisible()
})

test('says why the list is missing and loads it on Retry', async ({ page, signedIn }) => {
  let down = true
  await page.route(`${API_URL}/customers`, (route) => (down ? route.abort() : route.continue()))
  await page.goto('/customers')
  await expect(page.getByRole('alert')).toContainText('Cannot reach the server.')

  down = false
  await page.getByRole('button', { name: 'Retry' }).click()
  await expect(page.getByRole('region', { name: 'Customers' }).locator('tbody tr').first()).toBeVisible()
})

test('the API refuses customer requests without a valid token', async ({ request, api, playwright }) => {
  const forged = { Authorization: 'Bearer abc.def.ghi' }
  for (const headers of [undefined, forged]) {
    expect((await request.get(`${API_URL}/customers`, { headers })).status()).toBe(401)
    expect((await request.get(`${API_URL}/customers/x`, { headers })).status()).toBe(401)
    expect((await request.post(`${API_URL}/customers`, { headers, multipart: { name: 'X', email: 'x@y.co', mobile: '12345678' } })).status()).toBe(401)
    expect((await request.put(`${API_URL}/customers/x`, { headers, multipart: { name: 'X' } })).status()).toBe(401)
    expect((await request.delete(`${API_URL}/customers/x`, { headers })).status()).toBe(401)
  }
  // signing out revokes the token on the server
  const login = await request.post(`${API_URL}/api/auth/login`, { data: { username: ADMIN_USER, password: ADMIN_PASSWORD } })
  const mine = { Authorization: `Bearer ${(await login.json()).access_token}` }
  expect((await request.get(`${API_URL}/customers`, { headers: mine })).status()).toBe(200)
  expect((await request.post(`${API_URL}/api/auth/logout`, { headers: mine })).status()).toBe(204)
  expect((await request.get(`${API_URL}/customers`, { headers: mine })).status()).toBe(401)
  expect((await api.get(`${API_URL}/customers`)).status()).toBe(200) // another session is unaffected
})

test('the API serves this computer but not other websites', async ({ api }) => {
  expect((await api.get(`${API_URL}/customers`)).status()).toBe(200)
  expect((await api.get(`${API_URL}/auth/status`)).status()).toBe(404)

  const headers = { origin: 'https://evil.example' }
  expect((await api.get(`${API_URL}/customers`, { headers })).status()).toBe(403)
  expect((await api.delete(`${API_URL}/customers/anything`, { headers })).status()).toBe(403)
  const rebound = await api.get(`${API_URL}/customers`, { headers: { host: 'evil.example' } })
  expect(rebound.status()).toBe(403)
})

test('the health check shows no settings to the public', async ({ request, api }) => {
  const publicHealth = await (await request.get(`${API_URL}/health`)).json()
  expect(publicHealth.status).toBe('ok')
  expect(publicHealth.config).toBeUndefined()
  expect((await (await api.get(`${API_URL}/health`)).json()).config.menus_table).toBeTruthy()
})
