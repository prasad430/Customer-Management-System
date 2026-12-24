import { ADMIN_PASSWORD, ADMIN_USER, API_URL, DROPDOWNS, NAV_LINKS } from './env.js'
import { expect, test as base } from './fixtures.js'
import { MenusPage } from './pages/MenusPage.js'

// Every test works with menus of its own name and removes them afterwards, so tests
// can run side by side on the one mock server.
const test = base.extend({
  menusPage: async ({ page }, use) => { await use(new MenusPage(page)) },

  admin: async ({ request }, use) => {
    const login = await request.post(`${API_URL}/api/auth/login`, {
      data: { username: ADMIN_USER, password: ADMIN_PASSWORD },
    })
    expect(login.status()).toBe(200)
    const headers = { Authorization: `Bearer ${(await login.json()).access_token}` }
    await use({
      headers,
      list: async () => (await request.get(`${API_URL}/api/menus`, { headers })).json(),
      create: async (body) => {
        const r = await request.post(`${API_URL}/api/menus`, { headers, data: body })
        expect(r.status()).toBe(201)
        return r.json()
      },
    })
  },

  label: async ({ unique, admin, request }, use) => {
    const name = (what = 'Menu') => unique(what).replace('E2E ', 'Zz ')
    await use(name)
    for (const m of await admin.list()) { // clean up whatever this test made
      if (m.menu_name.startsWith('Zz ') && m.menu_name.includes(unique('').slice(7).trim())) {
        await request.delete(`${API_URL}/api/menus/${m.menu_id}`, { headers: admin.headers })
      }
    }
  },
})

const inOrder = (names, wanted) => names.filter((n) => wanted.includes(n))

test.describe('public navigation bar', () => {
  test('shows the website\'s original menus, in order, from the database', async ({ menusPage }) => {
    await menusPage.openWebsite()
    await expect.poll(async () => inOrder(await menusPage.navNames(), NAV_LINKS)).toEqual(NAV_LINKS)
    for (const parent of Object.keys(DROPDOWNS)) await expect(menusPage.toggle(parent)).toBeVisible()
    await expect(menusPage.nav.getByRole('link', { name: 'Home' })).toHaveClass(/site-link-accent/)
    await expect(menusPage.nav.getByRole('link', { name: 'About Us' })).toHaveClass(/site-link-link/)
    await expect(menusPage.nav.getByRole('link', { name: 'Book Now' })).toHaveClass(/site-link-primary/)
    await expect(menusPage.nav.getByRole('link', { name: 'Request a Quote' })).toHaveClass(/site-link-accent/)
    await expect(menusPage.page.getByRole('heading', { name: 'SS Home Stay', level: 1 })).toBeVisible()
  })

  test('a menu link opens its route without leaving the app', async ({ page, menusPage }) => {
    await menusPage.openWebsite()
    await menusPage.openMenu('Shimla')
    await expect(page).toHaveURL(/\/shimla$/)
    await expect(page.getByRole('heading', { level: 1, name: 'Shimla' })).toBeVisible()
    await menusPage.openDropdown('Location')
    await expect(menusPage.nav.getByRole('link', { name: 'Shimla' })).toHaveAttribute('aria-current', 'page')
  })

  test('the phone layout hides the list behind a Menu button', async ({ page, menusPage }) => {
    await page.setViewportSize({ width: 390, height: 800 })
    await page.goto('/')
    const toggle = page.getByRole('button', { name: 'Menu', exact: true })
    await expect(toggle).toBeVisible()
    const about = menusPage.nav.getByRole('link', { name: 'About Us' })
    const shimla = menusPage.nav.getByRole('link', { name: 'Shimla' })
    await expect(about).toBeHidden()
    await toggle.click()
    await expect(about).toBeVisible()
    await expect(shimla).toBeHidden() // a dropdown opens in place when tapped
    await menusPage.toggle('Location').click()
    await expect(shimla).toBeVisible()
    await menusPage.toggle('Location').click()
    await expect(shimla).toBeHidden()
    await page.getByRole('button', { name: 'Close' }).click()
    await expect(about).toBeHidden()
  })

  test('search goes to a place by its menu', async ({ page, menusPage }) => {
    await menusPage.openWebsite()
    await page.getByRole('searchbox').fill('hyder')
    await page.getByRole('button', { name: 'Search' }).click()
    await expect(page).toHaveURL(/\/hyderabad$/)
  })
})

test.describe('admin sign-in and authorization', () => {
  test('a wrong password is refused, the right one opens the dashboard', async ({ menusPage }) => {
    await menusPage.page.goto('/admin')
    await menusPage.signIn(ADMIN_USER, 'not the password')
    await expect(menusPage.page.getByRole('alert')).toHaveText('Incorrect username or password.')
    await expect(menusPage.table).toHaveCount(0)

    await menusPage.signIn()
    await expect(menusPage.table).toBeVisible()
    await expect(menusPage.page.getByText(`Signed in as ${ADMIN_USER}`)).toBeVisible()
  })

  test('signing out ends the session, and a reload stays signed out', async ({ page, menusPage }) => {
    await menusPage.openAdmin()
    await menusPage.signOutButton.click()
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
    await expect(menusPage.table).toHaveCount(0)
  })

  test('a reload while signed in keeps the session', async ({ page, menusPage }) => {
    await menusPage.openAdmin()
    await page.reload()
    await expect(menusPage.table).toBeVisible()
  })

  test('a forged or expired token is rejected and shows the sign-in form', async ({ page, menusPage }) => {
    await page.goto('/admin')
    await page.evaluate(() => sessionStorage.setItem(
      'ssHomeStayAdminSession', JSON.stringify({ access_token: 'forged.token.value', username: 'x', role: 'admin' })))
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
    await expect(page.getByRole('status')).toContainText('sign in again')
    await expect(menusPage.table).toHaveCount(0)
  })

  test('without a token the API refuses to create, change or delete menus', async ({ request, admin, label }) => {
    const existing = await admin.create({ menu_name: label('Guarded'), menu_url: '/guarded' })
    const body = { menu_name: 'Hacked', menu_url: '/hacked' }
    expect((await request.post(`${API_URL}/api/menus`, { data: body })).status()).toBe(401)
    expect((await request.put(`${API_URL}/api/menus/${existing.menu_id}`, { data: body })).status()).toBe(401)
    expect((await request.delete(`${API_URL}/api/menus/${existing.menu_id}`)).status()).toBe(401)
    const forged = { Authorization: 'Bearer abc.def.ghi' }
    expect((await request.delete(`${API_URL}/api/menus/${existing.menu_id}`, { headers: forged })).status()).toBe(401)
    expect((await admin.list()).some((m) => m.menu_id === existing.menu_id)).toBe(true)
  })

  test('visitors cannot see inactive menus through the API', async ({ request, admin, label }) => {
    const hidden = await admin.create({ menu_name: label('Hidden'), menu_url: '/hidden', status: 'inactive' })
    const publicList = await (await request.get(`${API_URL}/api/menus`)).json()
    expect(publicList.some((m) => m.menu_id === hidden.menu_id)).toBe(false)
    expect((await request.get(`${API_URL}/api/menus/${hidden.menu_id}`)).status()).toBe(404)
  })
})

test.describe('menu management', () => {
  test('add, edit, deactivate, reactivate and delete: the website follows each step', async ({ context, menusPage, label, admin, request }) => {
    const site = new MenusPage(await context.newPage())
    await site.openWebsite()
    await menusPage.openAdmin()

    const name = label('Spa')
    const renamed = label('Spa Resort')

    // add: appears in the table, in the database, and on the website (first, as its order is 0)
    await menusPage.add({ name, url: '/spa', order: 0, style: 'accent' })
    await expect(menusPage.successToast).toContainText(`Menu '${name}' added.`)
    await expect(menusPage.row(name)).toContainText('/spa')
    await expect(menusPage.row(name)).toContainText('Active')
    const stored = (await admin.list()).find((m) => m.menu_name === name)
    expect(stored).toMatchObject({ menu_url: '/spa', display_order: 0, status: 'active', style: 'accent' })
    await expect(site.nav.getByRole('link', { name })).toBeVisible()
    await expect(site.nav.getByRole('link', { name })).toHaveClass(/site-link-accent/)
    expect(await site.navNames()).toEqual(expect.arrayContaining([name]))
    expect((await site.navNames()).indexOf(name)).toBeLessThan((await site.navNames()).indexOf('About Us'))

    // edit
    await menusPage.edit(name, { name: renamed, url: '/spa-resort', order: 5 })
    await expect(menusPage.successToast).toContainText(`Menu '${renamed}' updated.`)
    await expect(site.nav.getByRole('link', { name: renamed })).toHaveAttribute('href', '/spa-resort')
    await expect(site.nav.getByRole('link', { name, exact: true })).toHaveCount(0)

    // deactivate: gone from the website, still listed for the admin
    await menusPage.row(renamed).getByRole('button', { name: `Deactivate ${renamed}` }).click()
    await expect(menusPage.row(renamed)).toContainText('Inactive')
    await expect(site.nav.getByRole('link', { name: renamed })).toHaveCount(0)
    const publicNow = await (await request.get(`${API_URL}/api/menus`)).json()
    expect(publicNow.some((m) => m.menu_name === renamed)).toBe(false)

    // reactivate
    await menusPage.row(renamed).getByRole('button', { name: `Activate ${renamed}` }).click()
    await expect(site.nav.getByRole('link', { name: renamed })).toBeVisible()

    // delete: Cancel keeps it, Delete removes it everywhere
    await menusPage.row(renamed).getByRole('button', { name: `Delete ${renamed}` }).click()
    await expect(menusPage.confirm).toContainText(renamed)
    await menusPage.confirm.getByRole('button', { name: 'Cancel' }).click()
    await expect(menusPage.row(renamed)).toBeVisible()
    await menusPage.row(renamed).getByRole('button', { name: `Delete ${renamed}` }).click()
    await menusPage.confirm.getByRole('button', { name: 'Delete menu' }).click()
    await expect(menusPage.successToast).toContainText(`Menu '${renamed}' deleted.`)
    await expect(menusPage.row(renamed)).toHaveCount(0)
    await expect(site.nav.getByRole('link', { name: renamed })).toHaveCount(0)
    expect((await admin.list()).some((m) => m.menu_name === renamed)).toBe(false)
  })

  test('a website tab opened later shows the menus the admin saved', async ({ context, menusPage, label }) => {
    await menusPage.openAdmin()
    const name = label('Late')
    await menusPage.add({ name, url: 'https://example.com/late' })
    await expect(menusPage.successToast).toBeVisible()
    const site = new MenusPage(await context.newPage())
    await site.openWebsite()
    const link = site.nav.getByRole('link', { name })
    await expect(link).toHaveAttribute('href', 'https://example.com/late')
    await expect(link).toHaveAttribute('target', '_blank')
  })

  test('an inactive menu created in the form stays hidden from the website', async ({ context, menusPage, label }) => {
    const site = new MenusPage(await context.newPage())
    await site.openWebsite()
    await menusPage.openAdmin()
    const name = label('Draft')
    await menusPage.add({ name, url: '/draft', status: 'inactive' })
    await expect(menusPage.row(name)).toContainText('Inactive')
    await site.openWebsite()
    await expect(site.nav.getByRole('link', { name })).toHaveCount(0)
  })

  test('the form refuses bad input and says why', async ({ menusPage }) => {
    await menusPage.openAdmin()
    await menusPage.addButton.click()
    await menusPage.dialog.getByRole('button', { name: 'Add menu' }).click()
    await expect(menusPage.dialog.getByText('Enter a menu name.')).toBeVisible()
    await menusPage.dialog.getByLabel('Menu name').fill('Evil')
    await menusPage.dialog.getByLabel('URL or route').fill('javascript:alert(1)')
    await menusPage.dialog.getByLabel('Display order').fill('-4')
    await menusPage.dialog.getByRole('button', { name: 'Add menu' }).click()
    await expect(menusPage.dialog.getByText(/Start with \//)).toBeVisible()
    await expect(menusPage.dialog.getByText(/whole number/)).toBeVisible()
    await menusPage.page.keyboard.press('Escape')
    await expect(menusPage.dialog).toHaveCount(0)
    await expect(menusPage.row('Evil')).toHaveCount(0)
  })

  test('the server rejects an invalid menu even if the form is bypassed', async ({ request, admin }) => {
    for (const data of [
      { menu_name: 'X', menu_url: 'javascript:alert(1)' },
      { menu_name: '', menu_url: '/x' },
      { menu_name: 'X', menu_url: '/x', display_order: -1 },
      { menu_name: 'X', menu_url: '/x', status: 'maybe' },
    ]) {
      const r = await request.post(`${API_URL}/api/menus`, { headers: admin.headers, data })
      expect(r.status(), JSON.stringify(data)).toBe(422)
    }
  })

  test('the filter and search narrow the table', async ({ menusPage, admin, label }) => {
    const off = label('Off')
    await admin.create({ menu_name: off, menu_url: '/off', status: 'inactive' })
    await menusPage.openAdmin()
    await menusPage.page.getByRole('button', { name: 'Inactive' }).click()
    await expect(menusPage.row(off)).toBeVisible()
    await expect(menusPage.row('About Us')).toHaveCount(0)
    await menusPage.page.getByRole('button', { name: 'All', exact: true }).click()
    await menusPage.page.getByRole('searchbox', { name: 'Search menus' }).fill(off)
    await expect(menusPage.table.locator('tbody tr')).toHaveCount(1)
  })

  test('the admin page fits a phone without sideways scrolling of the page', async ({ page, menusPage }) => {
    await page.setViewportSize({ width: 390, height: 800 })
    await menusPage.openAdmin()
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(overflow).toBeLessThanOrEqual(1)
    await menusPage.addButton.click()
    await expect(menusPage.dialog).toBeVisible()
    const box = await menusPage.dialog.boundingBox()
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(390)
  })
})
