// Content Management in a real browser against the mock server: the administrator writes, uploads,
// previews and publishes, and a second tab (a visitor) sees only what is published. One shared
// server, so every test names its own things and leaves the pages other tests read as they were.
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { ADMIN_PASSWORD, ADMIN_USER, API_URL } from './env.js'
import { expect as baseExpect, pngFile, test as base } from './fixtures.js'
import { MenusPage } from './pages/MenusPage.js'

// saving and publishing are several calls to the mock AWS, which answers one at a time
const expect = baseExpect.configure({ timeout: 20000 })
const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8')

async function accessible(page, selector, label) {
  await page.addScriptTag({ content: axe })
  const violations = await page.evaluate(async (target) => (await window.axe.run(document.querySelector(target),
    { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] })).violations
    .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`), selector)
  expect(violations, label).toEqual([])
  expect(await page.evaluate(() => document.documentElement.scrollWidth), `${label}: no sideways scrolling`)
    .toBeLessThanOrEqual(page.viewportSize().width)
}

const test = base.extend({
  mark: async ({}, use) => { await use(randomBytes(4).toString('hex')) },
  // a visitor's tab: not signed in
  visitor: async ({ context }, use) => { await use(await context.newPage()) },
})

const dialog = (page) => page.getByRole('dialog')
const row = (page, name) => page.locator('li.cms-block', { has: page.getByRole('heading', { name, exact: true }) })
const toast = (page, text) => expect(page.locator('.toast').filter({ hasText: text })).toBeVisible()

// Upload through the picker inside the editor and put the picture into the block.
async function addImage(page, file) {
  await dialog(page).getByRole('button', { name: 'Add images' }).click()
  await dialog(page).getByLabel('Choose image files').setInputFiles(pngFile(file))
  await expect(dialog(page).getByRole('img', { name: `Preview of ${file}` })).toBeVisible()
  await dialog(page).getByRole('button', { name: 'Upload 1 image' }).click()
  await dialog(page).getByRole('button', { name: 'Use this image' }).click()
  await expect(dialog(page).getByLabel('Caption of image 1')).toBeVisible()
}

test('the administrator sees every section and can reach it from the dashboard', async ({ page, signedIn }, info) => {
  await page.goto('/admin')
  await page.getByRole('navigation', { name: 'Admin' }).getByRole('link', { name: 'Content Management' }).click()
  await expect(page.getByRole('heading', { name: 'Content Management' })).toBeVisible()
  await expect(page.locator('li.cms-section-card h3')).toHaveText(
    ['Home', 'About Us', 'Location', 'Car', 'Tour', 'Services', 'Book Now', 'Request a Quote'], { timeout: 15000 })
  await page.getByRole('searchbox', { name: 'Search sections' }).fill('request a')
  await expect(page.getByRole('link', { name: 'Edit Request a Quote' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Edit About Us' })).toHaveCount(0)
  await page.getByRole('searchbox', { name: 'Search sections' }).fill('')
  await accessible(page, 'main', 'overview')
  await page.screenshot({ path: info.outputPath('cms-overview.png'), fullPage: true })
})

test('home page: draft, preview, publish, hide, unpublish, delete', async ({ page, signedIn, visitor, mark }, info) => {
  test.slow() // a long journey against a mock AWS that answers one call at a time
  const title = `Zz Offer ${mark}`
  const file = `offer-${mark}.png`
  const onSite = visitor.getByRole('heading', { name: title })

  await page.goto('/admin/content')
  await page.getByRole('link', { name: 'Edit Home' }).click()
  await page.getByRole('button', { name: 'Add content' }).click()
  await dialog(page).getByLabel('Kind of content').selectOption({ label: 'Promotional banner' })
  await dialog(page).getByLabel('Heading', { exact: true }).fill(title)
  await dialog(page).getByLabel('Description', { exact: true }).fill(`Three nights for two ${mark}`)
  await dialog(page).getByLabel('Button label').fill(`Book ${mark}`)
  await dialog(page).getByLabel('Button address').fill('/book-now')
  await addImage(page, file)
  await accessible(page, '.cms-modal', 'editor')
  await dialog(page).getByRole('button', { name: 'Save draft' }).click()
  await expect(row(page, title)).toContainText('Draft')

  // a draft is not on the website
  await visitor.goto('/')
  await expect(visitor.getByRole('heading', { name: 'SS Home Stay', level: 1 })).toBeVisible()
  await expect(onSite).toHaveCount(0)

  // the preview shows it, with the uploaded picture
  await page.getByRole('link', { name: 'Preview page' }).click()
  await expect(page.getByRole('region', { name: 'Preview' })).toBeVisible()
  await expect(page.getByRole('heading', { name: title })).toBeVisible()
  await page.screenshot({ path: info.outputPath('cms-preview.png'), fullPage: true })
  await page.getByRole('link', { name: 'Back to editing' }).click()

  await row(page, title).getByRole('button', { name: `Publish ${title}` }).click()
  await toast(page, 'published.')
  await visitor.reload()
  await expect(onSite).toBeVisible()
  const banner = visitor.locator('section.site-banner', { has: onSite })
  await expect(banner.locator('img')).toHaveAttribute('src', /amazonaws\.com\/.*site\//)
  await expect(banner.getByRole('link', { name: `Book ${mark}` })).toHaveAttribute('href', '/book-now')
  await visitor.screenshot({ path: info.outputPath('cms-live-home.png'), fullPage: true })

  // an edit waits for publishing
  await row(page, title).getByRole('button', { name: `Edit ${title}` }).click()
  await dialog(page).getByLabel('Description', { exact: true }).fill(`Four nights for two ${mark}`)
  await dialog(page).getByRole('button', { name: 'Save draft' }).click()
  await expect(row(page, title)).toContainText('Unpublished changes')
  await visitor.reload()
  await expect(banner).toContainText(`Three nights for two ${mark}`)
  await row(page, title).getByRole('button', { name: `Publish ${title}`, exact: true }).click()
  await expect(row(page, title)).not.toContainText('Unpublished changes')
  await visitor.reload()
  await expect(banner).toContainText(`Four nights for two ${mark}`)

  // a picture in use cannot be deleted
  await page.goto('/admin/content/images')
  await page.getByRole('searchbox', { name: 'Search images' }).fill(file)
  const card = page.locator('li.cms-library-card', { hasText: file })
  await expect(card).toContainText('Used in: Home')
  await expect(card.getByRole('button', { name: `Delete ${file}` })).toBeDisabled()

  await page.goto('/admin/content?section=home')
  await row(page, title).getByRole('button', { name: `Hide ${title}` }).click()
  await expect(row(page, title)).toContainText('Hidden')
  await visitor.reload()
  await expect(visitor.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(onSite).toHaveCount(0)
  await row(page, title).getByRole('button', { name: `Show ${title}` }).click()
  await visitor.reload()
  await expect(onSite).toBeVisible()

  await row(page, title).getByRole('button', { name: `Unpublish ${title}` }).click()
  await expect(row(page, title)).toContainText('Draft')
  await visitor.reload()
  await expect(visitor.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(onSite).toHaveCount(0)

  await row(page, title).getByRole('button', { name: `Delete ${title}` }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click()
  await expect(row(page, title)).toHaveCount(0)
})

const listing = (page, name) => page.locator('ul.cms-listings > li', { has: page.getByRole('heading', { name, exact: true }) })
const cards = (page) => page.getByRole('region', { name: /listings$/ })

test('a new location: images, its page, the card grid, menu, deactivate and delete', async ({ page, signedIn, visitor, mark }, info) => {
  test.setTimeout(240000) // a very long journey against a mock AWS that answers one call at a time
  const name = `Zz Goa ${mark}`
  const slug = `zz-goa-${mark}`
  const site = new MenusPage(visitor)
  const menuNames = async () => { await site.openWebsite(); return site.navNames() }

  await page.goto('/admin/content?section=location')
  await page.getByRole('button', { name: 'Add New Location' }).click()
  await dialog(page).getByLabel('Name', { exact: true }).fill(name)
  await dialog(page).getByLabel('Short description').fill(`Beaches and forts ${mark}`)
  await dialog(page).getByLabel('Full description').fill(`**Long** story ${mark}`)
  await dialog(page).getByLabel('City').selectOption('Chennai') // a city that has no page of its own: shown among the other places
  await dialog(page).getByLabel('Address / location information').fill(`Fort Road ${mark}`)
  await dialog(page).getByLabel('Starting price').fill('From ₹1,500 a night')
  await dialog(page).getByLabel('Features (one per line)').fill('Sea view\nBreakfast')
  await dialog(page).getByRole('button', { name: 'Add images' }).click()
  await dialog(page).getByLabel('Choose image files').setInputFiles([pngFile(`one-${mark}.png`), pngFile(`two-${mark}.png`)])
  await dialog(page).getByRole('button', { name: 'Upload 2 images' }).click()
  await dialog(page).getByRole('button', { name: 'Use 2 images' }).click()
  const main = dialog(page).locator('.cms-image-list li').first().locator('img')
  const firstPicture = new URL(await main.getAttribute('src')).pathname
  await dialog(page).getByRole('button', { name: 'Set image 2 as the main image' }).click()
  await expect.poll(async () => new URL(await main.getAttribute('src')).pathname).not.toBe(firstPicture)
  await accessible(page, '.cms-modal', 'listing editor')
  await dialog(page).getByRole('button', { name: 'Save draft' }).click()
  await expect(listing(page, name)).toContainText('Draft')

  // a draft is nowhere on the website
  await visitor.goto(`/locations/${slug}`)
  await expect(visitor.getByRole('heading', { name: 'Page not found', level: 1 })).toBeVisible()
  expect(await menuNames()).not.toContain(name)

  await listing(page, name).getByRole('link', { name: `Preview ${name}` }).click()
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible()
  await expect(page.locator('.site-thumbs li')).toHaveCount(2)
  await page.getByRole('button', { name: 'Publish this page' }).click()
  await toast(page, 'Published.')

  // the card on the section's page leads to the listing's own page
  await visitor.goto('/location')
  const card = cards(visitor).locator('li.site-card', { hasText: name })
  await expect(card).toContainText('From ₹1,500 a night')
  await expect(card.locator('img')).toHaveAttribute('src', /amazonaws\.com\/.*site\//)
  await visitor.screenshot({ path: info.outputPath('listing-grid.png'), fullPage: true })
  await card.getByRole('link', { name: `View details of ${name}` }).click()
  await expect(visitor).toHaveURL(new RegExp(`/locations/${slug}$`))
  await expect(visitor.getByRole('heading', { name, level: 1 })).toBeVisible()
  await expect(visitor.getByText(`Fort Road ${mark}`)).toBeVisible()
  await expect(visitor.locator('.site-rich strong')).toHaveText('Long')
  await expect(visitor.locator('.site-details li')).toHaveText(['Sea view', 'Breakfast'])
  const shown = visitor.locator('img.site-item-main')
  const before = await shown.getAttribute('src')
  await visitor.getByRole('button', { name: 'Show picture 2 of 2' }).click()
  await expect(shown).not.toHaveAttribute('src', before)
  await expect(visitor.getByRole('link', { name: `Book a stay in ${name}` })).toBeVisible()
  await accessible(visitor, 'main', 'listing page')
  await visitor.screenshot({ path: info.outputPath('listing-page.png'), fullPage: true })
  expect(await menuNames()).not.toContain(name) // a location is a page, not an entry of the Location menu

  // parts added under "Page content" are shown below the listing, in the chosen order
  await page.goto('/admin/content?section=location&tab=content')
  await page.getByLabel('Page', { exact: true }).selectOption({ label: name })
  await expect(page.getByRole('note')).toContainText('belongs to the listing')
  await expect(page.getByRole('button', { name: 'Rename' })).toHaveCount(0)
  for (const part of ['First', 'Second']) {
    await page.getByRole('button', { name: 'Add content' }).click()
    await dialog(page).getByLabel('Heading', { exact: true }).fill(`${part} ${mark}`)
    await dialog(page).getByRole('button', { name: 'Save & publish' }).click()
    await expect(row(page, `${part} ${mark}`)).toContainText('Published')
  }
  await row(page, `Second ${mark}`).getByRole('button', { name: `Move Second ${mark} up` }).click()
  await expect(page.locator('li.cms-block h3')).toHaveText([`Second ${mark}`, `First ${mark}`])
  await visitor.goto(`/locations/${slug}`)
  await expect(visitor.locator('.site-block h2')).toHaveText([`Second ${mark}`, `First ${mark}`])

  // an edit of the listing waits for publishing
  await page.goto('/admin/content?section=location')
  await page.getByRole('searchbox', { name: 'Search listings' }).fill(mark)
  await listing(page, name).getByRole('button', { name: `Edit ${name}` }).click()
  await dialog(page).getByLabel('Short description').fill(`Quiet beaches ${mark}`)
  await dialog(page).getByRole('button', { name: 'Save draft' }).click()
  await expect(listing(page, name)).toContainText('Unpublished changes')
  await visitor.reload()
  await expect(visitor.getByText(`Beaches and forts ${mark}`)).toBeVisible()
  await listing(page, name).getByRole('button', { name: `Publish ${name}`, exact: true }).click()
  await toast(page, 'published.')
  await visitor.reload()
  await expect(visitor.getByText(`Quiet beaches ${mark}`)).toBeVisible()
  await accessible(page, 'main', 'listings')
  await page.screenshot({ path: info.outputPath('listing-admin.png'), fullPage: true })

  await listing(page, name).getByRole('button', { name: `Deactivate ${name}` }).click()
  await expect(listing(page, name)).toContainText('Inactive')
  await visitor.goto('/location')
  await expect(visitor.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(cards(visitor).locator('li.site-card', { hasText: name })).toHaveCount(0)
  expect(await menuNames()).not.toContain(name)
  await listing(page, name).getByRole('button', { name: `Activate ${name}`, exact: true }).click()
  await toast(page, 'is now active.')
  expect(await menuNames()).not.toContain(name)

  await listing(page, name).getByRole('button', { name: `Delete ${name}` }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click()
  await expect(listing(page, name)).toHaveCount(0)
  expect(await menuNames()).not.toContain(name)
  await page.goto('/admin/content/images')
  await page.getByRole('searchbox', { name: 'Search images' }).fill(`one-${mark}`)
  await expect(page.getByText(/No images/)).toBeVisible()
})

test('a car, a tour package and a service: their own fields, cards and pages', async ({ page, signedIn, visitor, mark }) => {
  test.slow()
  const add = async (section, button, name, fill) => {
    await page.goto(`/admin/content?section=${section}`)
    await page.getByRole('button', { name: button }).click()
    await dialog(page).getByLabel('Name', { exact: true }).fill(name)
    await fill(dialog(page))
    await dialog(page).getByRole('button', { name: 'Save & publish' }).click()
    await expect(dialog(page)).toHaveCount(0)
    await page.getByRole('searchbox', { name: 'Search listings' }).fill(mark)
    await expect(listing(page, name)).toContainText('Published')
  }
  const open = async (route, name) => {
    await visitor.goto(route)
    await cards(visitor).getByRole('link', { name: `View details of ${name}` }).click()
    await expect(visitor.getByRole('heading', { name, level: 1 })).toBeVisible()
  }
  const remove = async (section, name) => {
    await page.goto(`/admin/content?section=${section}`)
    await page.getByRole('searchbox', { name: 'Search listings' }).fill(mark)
    await listing(page, name).getByRole('button', { name: `Delete ${name}` }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click()
    await expect(listing(page, name)).toHaveCount(0)
  }

  const car = `Zz Vans ${mark}`
  await add('car', 'Add New Car', car, async (form) => {
    await form.getByLabel('Subcategory').selectOption('Car Rental')
    await form.getByLabel('Seating capacity').fill('12')
    await form.getByLabel('Availability').selectOption('unavailable')
    await form.getByLabel('Rental price').fill(`₹3,500 a day ${mark}`)
    await form.getByRole('button', { name: 'Add images' }).click()
    await form.getByLabel('Choose image files').setInputFiles([pngFile(`front-${mark}.png`), pngFile(`side-${mark}.png`)])
    await form.getByRole('button', { name: 'Upload 2 images' }).click()
    await form.getByRole('button', { name: 'Use 2 images' }).click()
    await expect(form.locator('.cms-image-list li')).toHaveCount(2)
  })
  await open('/car', car)
  await expect(visitor.locator('.site-item-facts')).toContainText('Car Rental')
  await expect(visitor.locator('.site-item-facts')).toContainText('Unavailable')
  await expect(visitor.getByRole('link', { name: 'Request a car quote' })).toBeVisible()
  await expect(visitor.locator('.site-thumbs li')).toHaveCount(2)

  // the car is edited: a new price, available again, one picture fewer
  await listing(page, car).getByRole('button', { name: `Edit ${car}` }).click()
  await dialog(page).getByLabel('Rental price').fill(`₹4,000 a day ${mark}`)
  await dialog(page).getByLabel('Availability').selectOption('available')
  await dialog(page).getByRole('button', { name: 'Remove image 2' }).click()
  await dialog(page).getByRole('button', { name: 'Save & publish' }).click()
  await expect(dialog(page)).toHaveCount(0)
  await visitor.reload()
  await expect(visitor.locator('.site-item-facts')).toContainText(`₹4,000 a day ${mark}`)
  await expect(visitor.locator('.site-item-facts')).toContainText('Available')
  await expect(visitor.locator('img.site-item-main')).toBeVisible()
  await expect(visitor.locator('.site-thumbs li')).toHaveCount(0)

  const tour = `Zz Trek ${mark}`
  await add('tour', 'Add New Tour Package', tour, async (form) => {
    await form.getByLabel('Destination').fill('Kedarkantha')
    await form.getByLabel('Duration').fill('4 days')
    await form.getByLabel('Features (one per line)').fill('Tents\nGuide')
    await form.getByLabel('Custom URL (optional)').fill(`/trek-${mark}`)
  })
  await open('/tour', tour)
  await expect(visitor).toHaveURL(new RegExp(`/trek-${mark}$`))
  await visitor.reload() // an address of its own works when opened directly
  await expect(visitor.getByRole('heading', { name: tour, level: 1 })).toBeVisible()
  await expect(visitor.locator('.site-details li')).toHaveText(['Tents', 'Guide'])

  const service = `Zz Laundry ${mark}`
  await add('services', 'Add New Service', service, async (form) => {
    await form.getByLabel('Short description').fill(`Washed and ironed ${mark}`)
  })
  // the mock site has no Services menu, so the listing is opened at its own address
  await visitor.goto(`/services/zz-laundry-${mark}`)
  await expect(visitor.getByRole('heading', { name: service, level: 1 })).toBeVisible()
  await expect(visitor.getByText(`Washed and ironed ${mark}`)).toBeVisible()

  await remove('car', car)
  await remove('tour', tour)
  await remove('services', service)
})

test('the image library uploads, replaces and deletes, and refuses what is not an image', async ({ page, signedIn, mark }, info) => {
  const file = `library-${mark}.png`
  await page.goto('/admin/content/images')
  const chooser = page.getByLabel('Choose image files')

  await chooser.setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hi') })
  await expect(page.getByText('Unsupported type. Use JPEG, PNG, WebP or GIF.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Upload 0 images' })).toBeDisabled()

  await chooser.setInputFiles({ name: `fake-${mark}.png`, mimeType: 'image/png', buffer: Buffer.from('not a png') })
  await page.getByRole('button', { name: 'Upload 1 image' }).click()
  await expect(page.locator('.toast-error')).toContainText('Could not upload')

  // a failure on the way (a server error) keeps the file, so it can be sent again
  await page.route(`${API_URL}/api/images`, (route) => (route.request().method() === 'POST'
    ? route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ detail: 'S3 is unavailable.' }) })
    : route.fallback()))
  await chooser.setInputFiles(pngFile(file))
  await page.getByRole('button', { name: 'Upload 1 image' }).click()
  await expect(page.locator('.cms-upload-list')).toContainText('S3 is unavailable.')
  await page.unroute(`${API_URL}/api/images`)
  await page.getByRole('button', { name: 'Upload 1 image' }).click()
  await toast(page, 'Image uploaded.')

  await page.getByRole('searchbox', { name: 'Search images' }).fill(file)
  const card = page.locator('li.cms-library-card', { hasText: file })
  await expect(card).toContainText('Not used')
  const before = new URL(await card.locator('img').getAttribute('src')).pathname
  await card.getByLabel(`Description of ${file}`).fill(`A garden ${mark}`)
  await card.getByRole('button', { name: 'Save' }).click()
  await toast(page, 'Description saved.')
  await accessible(page, 'main', 'image library')
  await page.screenshot({ path: info.outputPath('cms-images.png'), fullPage: true })

  const next = `second-${mark}.png`
  await card.getByLabel(`Replace A garden ${mark}`).setInputFiles(pngFile(next))
  await toast(page, 'Image replaced.')
  await page.getByRole('searchbox', { name: 'Search images' }).fill(next)
  const replaced = page.locator('li.cms-library-card', { hasText: next })
  await expect.poll(async () => new URL(await replaced.locator('img').getAttribute('src')).pathname).not.toBe(before)

  await replaced.getByRole('button', { name: `Delete A garden ${mark}` }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete image' }).click()
  await expect(replaced).toHaveCount(0)
})

test('the booking page preview cannot send a request', async ({ page, signedIn }) => {
  await page.goto('/admin/content/preview?section=book&page=')
  await expect(page.getByRole('button', { name: 'Send booking request' })).toBeDisabled()
})

test('only an administrator manages content', async ({ page, request, mark }) => {
  await page.goto('/admin/content')
  await expect(page.getByLabel('Email or username')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Content Management' })).toHaveCount(0)

  const body = { section_name: 'home', title: 'Not allowed' }
  expect((await request.post(`${API_URL}/api/content`, { data: body })).status()).toBe(401)
  expect((await request.get(`${API_URL}/api/content/preview?section_name=home`)).status()).toBe(401)
  expect((await request.get(`${API_URL}/api/images`)).status()).toBe(401)

  const who = { username: `cms-${mark}`, email: `cms-${mark}@example.com`, password: `pw-${randomBytes(9).toString('base64url')}` }
  expect((await request.post(`${API_URL}/api/auth/register`, { data: who })).status()).toBe(201)
  const login = await request.post(`${API_URL}/api/auth/login`, { data: { username: who.username, password: who.password } })
  const headers = { Authorization: `Bearer ${(await login.json()).access_token}` }
  expect((await request.post(`${API_URL}/api/content`, { headers, data: body })).status()).toBe(403)
  expect((await request.get(`${API_URL}/api/images`, { headers })).status()).toBe(403)

  // signing in on that page opens the dashboard for the administrator
  await page.getByLabel('Email or username').fill(ADMIN_USER)
  await page.getByLabel('Password').fill(ADMIN_PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { name: 'Content Management' })).toBeVisible()
})
