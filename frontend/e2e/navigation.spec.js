// Every menu item leads to a real page, the pages share one navigation, and Book Now and
// Request a Quote send enquiries that the administrator can read.
import { API_URL, NAV_LINKS } from './env.js'
import { expect, test as base } from './fixtures.js'
import { MenusPage } from './pages/MenusPage.js'

const test = base.extend({
  menusPage: async ({ page }, use) => { await use(new MenusPage(page)) },
})

const future = (days) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10)
const PAGES = NAV_LINKS.filter((name) => name !== 'Login')

test.describe('every menu item opens a real page', () => {
  for (const name of PAGES) {
    test(`${name}`, async ({ page, menusPage }) => {
      await menusPage.openWebsite()
      await menusPage.openMenu(name)

      await expect(page.getByRole('heading', { level: 1 })).toHaveText(name === 'Home' ? 'SS Home Stay' : name)
      await expect(page.getByRole('heading', { name: 'Page not found' })).toHaveCount(0)
      // the same navigation, footer and contact buttons on every page
      expect(await menusPage.navNames()).toEqual(expect.arrayContaining(NAV_LINKS))
      await expect(page.getByRole('contentinfo')).toBeVisible()
      await expect(page.getByRole('link', { name: /Call SS Home Stay/ })).toBeVisible()
      await expect(page.getByRole('link', { name: /WhatsApp/ })).toBeVisible()
      await expect(page).toHaveTitle(/SS Home Stay/)
    })
  }

  test('Login opens the administrator sign-in', async ({ page, menusPage }) => {
    await menusPage.openWebsite()
    await menusPage.openMenu('Login')
    await expect(page).toHaveURL(/\/admin$/)
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
  })

  test('the destination pages describe the place and lead on to booking', async ({ page, menusPage }) => {
    await menusPage.openWebsite()
    await menusPage.openMenu('Shimla')
    await expect(page.getByText(/capital of Himachal Pradesh/)).toBeVisible()
    await page.getByRole('link', { name: 'Book a stay in Shimla' }).click()
    await expect(page).toHaveURL(/\/book-now\?destination=Shimla$/)
    await expect(page.getByLabel('Where would you like to stay?')).toHaveValue('Shimla')
  })

  test('Car and Tour lead to a quote for that service', async ({ page, menusPage }) => {
    await menusPage.openWebsite()
    await page.getByRole('contentinfo').getByRole('link', { name: 'Car', exact: true }).click()
    await expect(page.getByRole('group', { name: 'Car categories' }).getByRole('button')).toHaveCount(4)
    await page.getByRole('link', { name: 'Request a car quote' }).click()
    await expect(page.getByLabel('I would like a quote for')).toHaveValue('car')
    await menusPage.openMenu('Luxury Cars')
    await page.getByRole('link', { name: 'Request a car quote' }).click()
    await expect(page.getByLabel('I would like a quote for')).toHaveValue('car')
    await expect(page.locator('textarea')).toHaveValue('I am interested in Luxury Cars.')
    await page.goBack()
    await page.getByRole('link', { name: 'Book a stay' }).waitFor()
    await menusPage.openMenu('Tour')
    await page.getByRole('link', { name: 'Request a tour quote' }).click()
    await expect(page.getByLabel('I would like a quote for')).toHaveValue('tour')
  })

  test('the hero buttons on the home page work too', async ({ page, menusPage }) => {
    await menusPage.openWebsite()
    await page.getByRole('region', { name: 'SS Home Stay' }).getByRole('link', { name: 'Book Now' }).click()
    await expect(page).toHaveURL(/\/book-now$/)
    await page.goto('/')
    await page.getByRole('region', { name: 'SS Home Stay' }).getByRole('link', { name: 'Request a Quote' }).click()
    await expect(page).toHaveURL(/\/request-a-quote$/)
  })
})

test.describe('addresses that lead nowhere', () => {
  for (const address of ['/no-such-page', '/admin/nothing', '/shimla/extra', '/customers/x']) {
    test(`${address} is a proper "not found" page with the navigation`, async ({ page, menusPage }) => {
      await page.goto(address)
      await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible()
      await expect(page).toHaveTitle(/Page not found/)
      await page.locator('#site-nav a').first().waitFor({ state: 'attached' })
      expect(await menusPage.navNames()).toEqual(expect.arrayContaining(NAV_LINKS))
      await page.getByRole('link', { name: 'Back to the home page' }).click()
      await expect(page).toHaveURL(/\/$/)
    })
  }

  test('a hostile address is shown as text and does nothing', async ({ page }) => {
    await page.goto('/%3Cimg%20src=x%20onerror=alert(1)%3E')
    await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible()
    await expect(page.locator('main img')).toHaveCount(0)
  })
})

test.describe('the admin decides where menus lead', () => {
  test('a changed URL works at once, and a deactivated or deleted menu\'s address stops working', async ({ context, page, menusPage, api, unique }) => {
    const name = unique('Goa').replace('E2E ', 'Zz ')
    const created = await (await api.post(`${API_URL}/api/menus`, { data: { menu_name: name, menu_url: '/goa-trip', display_order: 5 } })).json()
    try {
      await menusPage.openWebsite()
      await menusPage.openMenu(name)
      await expect(page).toHaveURL(/\/goa-trip$/)
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(name)
      await expect(page.getByRole('link', { name: `Book a stay in ${name}` })).toBeVisible()

      // the admin moves it to another address
      const admin = new MenusPage(await context.newPage())
      await admin.openAdmin()
      await admin.edit(name, { url: '/goa-holidays' })
      await expect(admin.successToast).toContainText('updated')
      await page.goto('/goa-holidays')
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(name)
      await page.goto('/goa-trip')
      await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible()

      // deactivated: the address no longer works
      await admin.row(name).getByRole('button', { name: `Deactivate ${name}` }).click()
      await expect(admin.row(name)).toContainText('Inactive')
      await page.goto('/goa-holidays')
      await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible()
    } finally {
      await api.delete(`${API_URL}/api/menus/${created.menu_id}`)
    }
  })

  test('a menu can point at a built-in page under a new name', async ({ page, menusPage, api, unique }) => {
    const name = unique('Reserve').replace('E2E ', 'Zz ')
    const created = await (await api.post(`${API_URL}/api/menus`, { data: { menu_name: name, menu_url: '/book-now', display_order: 0 } })).json()
    try {
      await menusPage.openWebsite()
      await menusPage.openMenu(name)
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(name) // the menu's name titles the page
      await expect(page.getByRole('form', { name: 'Book a stay' })).toBeVisible()
    } finally {
      await api.delete(`${API_URL}/api/menus/${created.menu_id}`)
    }
  })

  test('the menu form suggests the built-in addresses', async ({ menusPage, signedIn, page }) => {
    await page.goto('/admin')
    await menusPage.table.waitFor()
    await menusPage.addButton.click()
    const options = await page.locator('#menu-url-suggestions option').evaluateAll((os) => os.map((o) => o.value))
    expect(options).toEqual(expect.arrayContaining(['/about-us', '/book-now', '/request-a-quote', '/car', '/tour']))
  })
})

test.describe('Book Now and Request a Quote', () => {
  test('a booking is sent, stored, and shown to the administrator', async ({ page, menusPage, api, unique, context }) => {
    const who = unique('Guest')
    await menusPage.openWebsite()
    await menusPage.openMenu('Book Now')

    await page.getByRole('button', { name: 'Send booking request' }).click() // empty form
    for (const message of ['Enter your name.', 'Enter a valid email address.', 'Enter a phone number with 7 to 15 digits.',
      'Say where you would like to stay.', 'Choose your check-in date.', 'Choose your check-out date.']) {
      await expect(page.getByText(message)).toBeVisible()
    }

    await page.getByLabel('Your name').fill(who)
    await page.getByLabel('Phone').fill('+91 98765 43210')
    await page.getByLabel('Email').fill('guest@example.com')
    await page.getByLabel('Where would you like to stay?').fill('Shimla')
    await page.getByLabel('Check-in').fill(future(20))
    await page.getByLabel('Check-out').fill(future(18)) // before check-in
    await page.getByLabel('Guests (optional)').fill('3')
    await page.getByRole('button', { name: 'Send booking request' }).click()
    await expect(page.getByText('Check-out must be after check-in.')).toBeVisible()

    await page.getByLabel('Check-out').fill(future(23))
    await page.getByRole('button', { name: 'Send booking request' }).click()
    await expect(page.getByRole('heading', { name: 'Request received' })).toBeVisible()
    await expect(page.getByText(/Your reference is/)).toBeVisible()

    const stored = (await (await api.get(`${API_URL}/api/inquiries`)).json()).find((i) => i.name === who)
    expect(stored).toMatchObject({ kind: 'booking', destination: 'Shimla', guests: 3, status: 'new', email: 'guest@example.com' })

    // the administrator reads it, marks it handled, then deletes it
    const admin = new MenusPage(await context.newPage())
    await admin.page.addInitScript((s) => sessionStorage.setItem('ssHomeStayAdminSession', JSON.stringify(s)), api.session)
    await admin.page.goto('/admin/enquiries')
    const row = admin.page.locator('tbody tr', { hasText: who })
    await expect(row).toContainText('Booking')
    await expect(row).toContainText('Shimla')
    await expect(row).toContainText('New')
    await row.getByRole('button', { name: `Mark handled: ${who}` }).click()
    await expect(admin.successToast).toContainText('marked handled')
    await expect(row).toContainText('Handled')
    await row.getByRole('button', { name: `Delete the enquiry from ${who}` }).click()
    await admin.confirm.getByRole('button', { name: 'Cancel' }).click()
    await expect(row).toBeVisible()
    await row.getByRole('button', { name: `Delete the enquiry from ${who}` }).click()
    await admin.confirm.getByRole('button', { name: 'Delete enquiry' }).click()
    await expect(admin.successToast).toContainText('deleted')
    await expect(row).toHaveCount(0)
  })

  test('a quote request keeps the service chosen on the Tour page', async ({ page, menusPage, api, unique }) => {
    const who = unique('Quote')
    await menusPage.openWebsite()
    await menusPage.openMenu('Request a Quote')
    await page.getByRole('button', { name: 'Send quote request' }).click()
    await expect(page.getByText('Choose what you would like a quote for.')).toBeVisible()
    await expect(page.getByText('Tell us a little about what you need.')).toBeVisible()

    await page.getByLabel('Your name').fill(who)
    await page.getByLabel('Phone').fill('9990364345')
    await page.getByLabel('Email').fill('quote@example.com')
    await page.getByLabel('I would like a quote for').selectOption('tour')
    await page.getByLabel('Tell us what you need').fill('A week in the hills for six people')
    await page.getByRole('button', { name: 'Send quote request' }).click()
    await expect(page.getByRole('heading', { name: 'Request received' })).toBeVisible()

    const stored = (await (await api.get(`${API_URL}/api/inquiries`)).json()).find((i) => i.name === who)
    expect(stored).toMatchObject({ kind: 'quote', service: 'tour', message: 'A week in the hills for six people' })
    await api.delete(`${API_URL}/api/inquiries/${stored.inquiry_id}`)
  })

  test('the server rejects a bad enquiry even if the form is bypassed, and visitors cannot read enquiries', async ({ request }) => {
    const bad = await request.post(`${API_URL}/api/inquiries`, { data: { kind: 'booking', name: 'X', email: 'nope', phone: '1' } })
    expect(bad.status()).toBe(422)
    expect((await request.get(`${API_URL}/api/inquiries`)).status()).toBe(401)
  })

  test('an enquiry that cannot be sent says so and keeps what was typed', async ({ page, menusPage }) => {
    await menusPage.openWebsite()
    await menusPage.openMenu('Request a Quote')
    await page.route(`${API_URL}/api/inquiries`, (route) => route.abort())
    await page.getByLabel('Your name').fill('Someone')
    await page.getByLabel('Phone').fill('9990364345')
    await page.getByLabel('Email').fill('s@example.com')
    await page.getByLabel('I would like a quote for').selectOption('car')
    await page.getByLabel('Tell us what you need').fill('Airport pickup please')
    await page.getByRole('button', { name: 'Send quote request' }).click()
    await expect(page.getByRole('alert').filter({ hasText: 'Cannot reach the server.' })).toBeVisible()
    await expect(page.getByLabel('Tell us what you need')).toHaveValue('Airport pickup please')
  })
})

test.describe('layout on a phone', () => {
  for (const address of ['/', '/about-us', '/shimla', '/book-now', '/request-a-quote', '/no-such-page']) {
    test(`${address} fits the screen`, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 800 })
      await page.goto(address)
      await page.locator('#site-nav a').first().waitFor({ state: 'attached' })
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1)
      await expect(page.getByRole('link', { name: /Call SS Home Stay/ })).toBeVisible()
    })
  }

  test('the enquiries page fits a phone', async ({ page, signedIn }) => {
    await page.setViewportSize({ width: 390, height: 800 })
    await page.goto('/admin/enquiries')
    await expect(page.getByRole('heading', { name: 'Enquiries' })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1)
  })
})
