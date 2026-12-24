// The signed-in account in the public navigation bar, in a real browser against the mock server:
// logged out (Login, Register), logged in (the account's name and dropdown), logged out again.
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { API_URL } from './env.js'
import { expect, test as base } from './fixtures.js'
import { MenusPage } from './pages/MenusPage.js'

const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8')

const test = base.extend({
  menusPage: async ({ page }, use) => { await use(new MenusPage(page)) },
  visitor: async ({}, use) => {
    const token = randomBytes(5).toString('hex')
    await use({ username: `Durga-${token}`, email: `durga-${token}@example.com`, password: `pw-${randomBytes(9).toString('base64url')}` })
  },
})

test('logged out, logged in, logged out again', async ({ page, request, menusPage, visitor }, info) => {
  const { nav } = menusPage
  const login = nav.getByRole('link', { name: 'Login', exact: true })
  const register = nav.getByRole('link', { name: 'Register', exact: true })
  const account = nav.getByRole('button', { name: `${visitor.username} account menu` })
  const shot = (name) => page.screenshot({ path: info.outputPath(`${name}.png`) })
  const openSite = async () => {
    await menusPage.openWebsite()
    await expect(nav.getByRole('link', { name: 'About Us' })).toBeVisible()
  }

  const made = await page.request.post(`${API_URL}/api/auth/register`, { data: visitor })
  expect(made.status()).toBe(201)

  // 1. logged out
  await openSite()
  await expect(login).toBeVisible()
  await expect(register).toBeVisible()
  await expect(nav.getByRole('button', { name: /account menu/ })).toHaveCount(0)
  await shot('1-logged-out')

  // 2. logged in, through the navigation and the existing sign-in form
  await login.click()
  await menusPage.signIn(visitor.email, visitor.password)
  await expect(page).toHaveURL(/\/account$/)
  await menusPage.showNav()
  await expect(account).toHaveText(visitor.username)
  await expect(login).toHaveCount(0)
  await expect(register).toHaveCount(0)

  // kept while moving between pages, and after a reload of the home page
  await menusPage.openMenu('Shimla')
  await menusPage.showNav()
  await expect(account).toBeVisible()
  await openSite()
  await page.reload()
  await menusPage.showNav()
  await expect(account).toBeVisible()
  await expect(login).toHaveCount(0)

  await account.click()
  await expect(nav.getByRole('link', { name: 'My Profile' })).toBeVisible()
  await expect(nav.getByRole('button', { name: 'Logout' })).toBeVisible()
  await expect(nav.getByRole('link', { name: 'Admin Dashboard' })).toHaveCount(0)
  // the list is wholly inside the window
  const box = await nav.locator('.site-has-sub.open .site-submenu').boundingBox()
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize().width)
  await shot('2-logged-in')
  await page.addScriptTag({ content: axe })
  const violations = await page.evaluate(async () => (await window.axe.run(document.querySelector('.site-header'),
    { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] })).violations.map((v) => v.id))
  expect(violations).toEqual([])
  const token = await page.evaluate(() => JSON.parse(sessionStorage.getItem('ssHomeStayAdminSession')).access_token)

  // 3. logged out again: the bar changes at once, and the server refuses the old token
  await nav.getByRole('button', { name: 'Logout' }).click()
  await expect(login).toBeVisible()
  await expect(register).toBeVisible()
  await expect(nav.getByRole('button', { name: /account menu/ })).toHaveCount(0)
  await shot('3-logged-out-again')
  await page.reload()
  await menusPage.showNav()
  await expect(login).toBeVisible()
  await expect.poll(async () => (await request.get(`${API_URL}/api/auth/me`,
    { headers: { Authorization: `Bearer ${token}` } })).status()).toBe(401)
})

test('the administrator sees their name and can get back to the dashboard', async ({ menusPage, page }) => {
  await menusPage.openAdmin()
  await page.getByRole('link', { name: 'View website' }).click()
  await menusPage.showNav()
  const { nav } = menusPage
  await nav.getByRole('button', { name: 'test-admin account menu' }).click()
  await nav.getByRole('link', { name: 'Admin Dashboard' }).click()
  await expect(menusPage.table).toBeVisible()
})

for (const width of [1440, 1100, 950]) {
  test(`a long name does not push the bar out of a ${width}px window`, async ({ page, request, visitor, menusPage }, info) => {
    test.skip(info.project.name !== 'chromium', 'window widths are a desktop matter')
    const long = { ...visitor, username: `Durga_Prasad_${visitor.username.slice(6)}_abcdefg`.slice(0, 32) }
    expect((await request.post(`${API_URL}/api/auth/register`, { data: long })).status()).toBe(201)
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/admin')
    await menusPage.signIn(long.username, long.password)
    await expect(page).toHaveURL(/\/account$/)
    await expect(menusPage.nav.getByRole('link', { name: 'About Us' })).toBeVisible() // every menu is on the bar
    await menusPage.nav.getByRole('button', { name: `${long.username} account menu` }).click()
    const list = await menusPage.nav.locator('.site-has-sub.open .site-submenu').boundingBox()
    expect(list.x + list.width).toBeLessThanOrEqual(width)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    await page.screenshot({ path: info.outputPath(`long-name-${width}.png`) })
  })
}
