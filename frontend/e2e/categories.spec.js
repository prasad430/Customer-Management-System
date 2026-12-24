// Cars are managed by subcategory and locations by city: what is added under one shows on the
// website under that one only, and moves, changes and disappears with the administrator's edits.
import { randomBytes } from 'node:crypto'
import { API_URL } from './env.js'
import { expect as baseExpect, pngFile, test as base } from './fixtures.js'

const expect = baseExpect.configure({ timeout: 20000 })
const test = base.extend({
  mark: async ({}, use) => { await use(randomBytes(4).toString('hex')) },
  visitor: async ({ context }, use) => { await use(await context.newPage()) },
})
const dialog = (page) => page.getByRole('dialog')
const card = (page, name) => page.locator('ul.cms-listings > li', { has: page.getByRole('heading', { name, exact: true }) })

async function addImage(page, file) {
  await dialog(page).getByRole('button', { name: 'Add images' }).click()
  await dialog(page).getByLabel('Choose image files').setInputFiles(pngFile(file))
  await dialog(page).getByRole('button', { name: 'Upload 1 image' }).click()
  await dialog(page).getByRole('button', { name: 'Use this image' }).click()
}
async function saveAndPublish(page) {
  await dialog(page).getByRole('button', { name: 'Save & publish' }).click()
  await expect(dialog(page)).toHaveCount(0)
}
async function remove(page, name) {
  await card(page, name).getByRole('button', { name: `Delete ${name}` }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click()
  await expect(card(page, name)).toHaveCount(0)
}

test('a car: filed under a subcategory, shown only there, moved, edited, deleted', async ({ page, signedIn, visitor, mark }) => {
  test.slow()
  const name = `Zz Innova ${mark}`
  const onCard = (v) => v.locator('li.cars-card', { hasText: name })

  await page.goto('/admin/content?section=car')
  const tabs = page.getByRole('group', { name: 'Subcategory of Car' })
  await expect(tabs.getByRole('button')).toHaveText([/^All cars/, /^Car Rental/, /^Self Drive Cars/, /^With Driver/, /^Luxury Cars/])
  await tabs.getByRole('button', { name: /^Car Rental/ }).click()
  await page.getByRole('button', { name: 'Add New Car' }).click()
  await expect(dialog(page).getByLabel('Subcategory')).toHaveValue('Car Rental') // the open tab
  await dialog(page).getByLabel('Name', { exact: true }).fill(name)
  await dialog(page).getByLabel('Short description').fill(`Roomy ${mark}`)
  await dialog(page).getByLabel('Rental price').fill('₹3,000/day')
  await addImage(page, `innova-${mark}.png`)
  await saveAndPublish(page)

  await visitor.goto('/car')
  await expect(onCard(visitor)).toContainText('₹3,000/day')
  await expect(onCard(visitor).locator('img')).toHaveAttribute('src', /amazonaws\.com/)
  await visitor.getByRole('button', { name: 'Luxury Cars' }).click()
  await expect(onCard(visitor)).toHaveCount(0) // not under another subcategory

  // moved to Luxury Cars
  await page.goto('/admin/content?section=car')
  await card(page, name).getByRole('button', { name: `Edit ${name}` }).click()
  await dialog(page).getByLabel('Subcategory').selectOption('Luxury Cars')
  await dialog(page).getByLabel('Rental price').fill('₹4,500/day')
  await saveAndPublish(page)
  await visitor.reload()
  await expect(onCard(visitor)).toHaveCount(0) // Car Rental is open again
  await visitor.getByRole('button', { name: 'Luxury Cars' }).click()
  await expect(onCard(visitor)).toContainText('₹4,500/day')

  await page.goto('/admin/content?section=car')
  await remove(page, name)
  await visitor.reload()
  await visitor.getByRole('button', { name: 'Luxury Cars' }).click()
  await expect(onCard(visitor)).toHaveCount(0)
})

test('a place to visit: filed under a city, shown on that city\'s page only, then deleted', async ({ page, signedIn, visitor, mark }) => {
  test.slow()
  const name = `Zz Golconda ${mark}`
  const places = (v, city) => v.getByRole('region', { name: `${city} places to visit listings` })

  await page.goto('/admin/content?section=location')
  const cities = page.getByRole('group', { name: 'City of Location' })
  await expect(cities.getByRole('button')).toHaveText([/^All cities/, /^Hyderabad/, /^Bengaluru/, /^Chennai/, /^Dehradun/, /^Chandigarh/, /^Shimla/, /^Delhi/])
  await cities.getByRole('button', { name: /^Hyderabad/ }).click()
  await page.getByRole('button', { name: 'Add New Location' }).click()
  await expect(dialog(page).getByLabel('City')).toHaveValue('Hyderabad')
  await dialog(page).getByLabel('Name', { exact: true }).fill(name)
  await dialog(page).getByLabel('Type').selectOption('attraction')
  await dialog(page).getByLabel('Short description').fill(`A fort ${mark}`)
  await addImage(page, `fort-${mark}.png`)
  await saveAndPublish(page)

  await visitor.goto('/hyderabad')
  const fort = places(visitor, 'Hyderabad').locator('li', { hasText: name })
  await expect(fort).toContainText(`A fort ${mark}`)
  await expect(fort.locator('img')).toHaveAttribute('src', /amazonaws\.com/)
  await expect(fort.getByRole('link', { name: /^Book / })).toHaveCount(0) // an attraction is not booked
  for (const other of ['/delhi', '/shimla', '/chandigarh', '/dehradun']) {
    await visitor.goto(other)
    await expect(visitor.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(visitor.getByText(name)).toHaveCount(0)
  }

  // moved to Delhi
  await page.goto('/admin/content?section=location')
  await card(page, name).getByRole('button', { name: `Edit ${name}` }).click()
  await dialog(page).getByLabel('City').selectOption('Delhi')
  await saveAndPublish(page)
  await visitor.goto('/hyderabad')
  await expect(visitor.getByRole('heading', { level: 1, name: 'Hyderabad' })).toBeVisible()
  await expect(visitor.getByText(name)).toHaveCount(0)
  await visitor.goto('/delhi')
  await expect(places(visitor, 'Delhi').getByRole('heading', { name })).toBeVisible()

  await page.goto('/admin/content?section=location')
  await remove(page, name)
  await visitor.reload()
  await expect(visitor.getByText(name)).toHaveCount(0)
})

test('a place to stay: saved as a draft, previewed, published under its city only, edited, deleted', async ({ page, signedIn, visitor, mark }) => {
  test.slow()
  const name = `Zz Villa ${mark}`
  const stays = (v, city) => v.getByRole('region', { name: `${city} listings` }).locator('li', { hasText: name })

  await page.goto('/admin/content?section=location')
  await page.getByRole('group', { name: 'City of Location' }).getByRole('button', { name: /^Hyderabad/ }).click()
  await page.getByRole('button', { name: 'Add New Location' }).click()
  await dialog(page).getByLabel('Name', { exact: true }).fill(name) // nothing else but an image, as in the form's first use
  await expect(dialog(page).getByLabel('City')).toHaveValue('Hyderabad')
  await expect(dialog(page).getByLabel('Type')).toHaveValue('') // a place to stay is the default type
  await addImage(page, `villa-${mark}.png`)

  // a draft: kept in the administration, not yet on the website
  await dialog(page).getByRole('button', { name: 'Save draft' }).click()
  await expect(dialog(page)).toHaveCount(0)
  await expect(card(page, name)).toBeVisible()
  await visitor.goto('/hyderabad')
  await expect(visitor.getByRole('heading', { level: 1, name: 'Hyderabad' })).toBeVisible()
  await expect(visitor.getByText(name)).toHaveCount(0)

  // saved and previewed
  await card(page, name).getByRole('button', { name: `Edit ${name}` }).click()
  await dialog(page).getByLabel('Short description').fill(`Quiet villa ${mark}`)
  await dialog(page).getByRole('button', { name: 'Save & preview' }).click()
  await expect(page).toHaveURL(/\/admin\/content\/preview/)

  // published: on its own city only
  await page.goto('/admin/content?section=location')
  await card(page, name).getByRole('button', { name: `Edit ${name}` }).click()
  await expect(dialog(page).getByLabel('Short description')).toHaveValue(`Quiet villa ${mark}`)
  await saveAndPublish(page)
  await visitor.reload()
  await expect(stays(visitor, 'Hyderabad')).toContainText(`Quiet villa ${mark}`)
  await expect(stays(visitor, 'Hyderabad').locator('img')).toHaveAttribute('src', /amazonaws\.com/)
  await expect(stays(visitor, 'Hyderabad').getByRole('link', { name: `Book ${name}` })).toBeVisible()
  for (const other of ['/delhi', '/shimla', '/chandigarh', '/dehradun']) {
    await visitor.goto(other)
    await expect(visitor.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(visitor.getByText(name)).toHaveCount(0)
  }

  // edited, then deleted
  await page.goto('/admin/content?section=location')
  await card(page, name).getByRole('button', { name: `Edit ${name}` }).click()
  await dialog(page).getByLabel('Short description').fill(`Renovated ${mark}`)
  await saveAndPublish(page)
  await visitor.goto('/hyderabad')
  await expect(stays(visitor, 'Hyderabad')).toContainText(`Renovated ${mark}`)
  await page.goto('/admin/content?section=location')
  await remove(page, name)
  await visitor.reload()
  await expect(visitor.getByText(name)).toHaveCount(0)
})

// However many are published, a card keeps the width of the design: four cars to a row (three
// properties), the ones left over centred, never one card stretched across the page.
test('cards keep their width whatever the number: one car, three cars, one property, five properties', async ({ api, visitor, mark, isMobile }) => {
  test.skip(isMobile, 'the column count is checked on the desktop layout')
  test.slow()
  const ids = []
  const add = async (body) => {
    const made = await api.post(`${API_URL}/api/content`, { data: { section_type: 'item', in_menu: false, ...body } })
    expect(made.status()).toBe(201)
    const { content_id } = await made.json()
    ids.push(content_id)
    expect((await api.post(`${API_URL}/api/content/${content_id}/publish`)).status()).toBe(200)
  }
  try {
    await add({ section_name: 'car', title: `Zz Lone ${mark}`, attributes: { category: 'Self Drive Cars' } })
    for (let i = 1; i <= 3; i++) await add({ section_name: 'car', title: `Zz Trio ${i} ${mark}`, attributes: { category: 'With Driver' } })
    for (let i = 1; i <= 5; i++) await add({ section_name: 'location', title: `Zz Stay ${i} ${mark}`, attributes: { city: 'Delhi' } })
    await add({ section_name: 'location', title: `Zz One ${mark}`, attributes: { city: 'Shimla' } })

    const measure = (v, selector) => v.evaluate((sel) => {
      const list = document.querySelector(sel).parentElement.getBoundingClientRect()
      return { list: list.width, cards: [...document.querySelectorAll(sel)].map((c) => c.getBoundingClientRect().width) }
    }, selector)
    const share = ({ list, cards }, perRow, gap) => cards.map((w) => Math.abs(w - (list - (perRow - 1) * gap) / perRow))

    await visitor.setViewportSize({ width: 1440, height: 900 })
    await visitor.goto('/car')
    await visitor.getByRole('button', { name: 'Self Drive Cars' }).click()
    await expect(visitor.locator('li.cars-card')).toHaveCount(4) // the three cards of the page and the car
    let m = await measure(visitor, 'li.cars-card')
    const gap = 1.3 * parseFloat(await visitor.evaluate(() => getComputedStyle(document.querySelector('.cars-grid')).fontSize))
    for (const off of share(m, 4, gap)) expect(off).toBeLessThan(2) // a quarter of the row, not all of it
    await visitor.getByRole('button', { name: 'With Driver' }).click()
    await expect(visitor.locator('li.cars-card')).toHaveCount(6)
    m = await measure(visitor, 'li.cars-card')
    for (const off of share(m, 4, gap)) expect(off).toBeLessThan(2)

    await visitor.goto('/delhi')
    await expect(visitor.locator('li.loc-stay')).toHaveCount(5)
    const sgap = 1.3 * parseFloat(await visitor.evaluate(() => getComputedStyle(document.querySelector('.loc-stays')).fontSize))
    m = await measure(visitor, 'li.loc-stay')
    for (const off of share(m, 3, sgap)) expect(off).toBeLessThan(2)
    await visitor.goto('/shimla')
    await expect(visitor.locator('li.loc-stay')).toHaveCount(1)
    m = await measure(visitor, 'li.loc-stay')
    expect(share(m, 3, sgap)[0]).toBeLessThan(2)
  } finally {
    for (const id of ids) await api.delete(`${API_URL}/api/content/${id}?delete_images=true`)
  }
})

// Content Management adds to the page, never replaces what the page has, and never touches the menus.
test('a fifth car joins the four cards, a new attraction joins the city page, and the dropdowns stay as they were', async ({ api, visitor, mark, isMobile }) => {
  test.skip(isMobile, 'the dropdowns are checked on the desktop bar')
  test.slow()
  const ids = []
  const add = async (body) => {
    const made = await api.post(`${API_URL}/api/content`, { data: { section_type: 'item', ...body } }) // in_menu as the editor sends it by default
    expect(made.status()).toBe(201)
    const { content_id } = await made.json()
    ids.push(content_id)
    expect((await api.post(`${API_URL}/api/content/${content_id}/publish`)).status()).toBe(200)
  }
  const dropdown = async (name) => {
    const bar = visitor.getByRole('navigation', { name: 'Main' })
    await bar.getByRole('button', { name: `${name} submenu` }).click()
    const links = await bar.locator('li.site-has-sub.open .site-submenu a').allTextContents()
    return links.map((t) => t.trim())
  }
  try {
    await add({ section_name: 'car', title: `Zz Sports car ${mark}`, in_menu: true, attributes: { category: 'Car Rental' } })
    await add({ section_name: 'location', title: `Zz Fort ${mark}`, in_menu: true, attributes: { city: 'Hyderabad', kind: 'attraction' } })

    await visitor.goto('/car')
    const names = visitor.locator('li.cars-card h3')
    await expect(names).toHaveText(['Economy Car Rental', 'SUV Car Rental', 'Luxury Car Rental', 'Tempo Traveller', `Zz Sports car ${mark}`])
    expect(await dropdown('Car')).toEqual(['Car Rental', 'Self Drive Cars', 'With Driver', 'Luxury Cars'])
    await visitor.getByRole('button', { name: 'Self Drive Cars' }).click() // only under its own category
    await expect(visitor.getByText(`Zz Sports car ${mark}`)).toHaveCount(0)

    await visitor.goto('/hyderabad')
    await expect(visitor.getByRole('heading', { level: 3, name: `Zz Fort ${mark}` })).toBeVisible()
    for (const kept of ['Charminar', 'Golconda Fort', 'Hussain Sagar Lake', 'Secunderabad']) await expect(visitor.getByText(kept, { exact: true })).toBeVisible()
    expect(await dropdown('Location')).toEqual(['Dehradun', 'Chandigarh', 'Shimla', 'Delhi', 'Hyderabad'])
    await visitor.goto('/delhi')
    await expect(visitor.getByRole('heading', { level: 1, name: 'Delhi' })).toBeVisible()
    await expect(visitor.getByText(`Zz Fort ${mark}`)).toHaveCount(0)
  } finally {
    for (const id of ids) await api.delete(`${API_URL}/api/content/${id}?delete_images=true`)
  }
})
