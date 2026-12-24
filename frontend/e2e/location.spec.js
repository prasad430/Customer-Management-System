// The Location page in a real browser against the mock server: the five destination buttons filter
// in place, a destination with no property says so, Explore More and the header dropdown lead to the
// destination's page, and nothing spills sideways at any size.
import { expect, test } from './fixtures.js'

const PLACES = ['Dehradun', 'Chandigarh', 'Shimla', 'Delhi', 'Hyderabad']
const destinations = (page) => page.getByRole('group', { name: 'Destinations' })

test.describe('the Location page', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/location')
    await expect(page.getByRole('heading', { level: 1, name: 'Our Locations' })).toBeVisible()
  })

  test('the heading, the five destinations with their cards, and the four benefits', async ({ page }) => {
    await expect(page.getByText('Explore our premium destinations across India for a memorable stay.')).toBeVisible()
    await expect(destinations(page).getByRole('button')).toHaveText(PLACES)
    await expect(destinations(page).getByRole('button', { name: 'Dehradun' })).toHaveAttribute('aria-pressed', 'true')
    for (const place of PLACES) await expect(page.getByRole('link', { name: `Explore more of ${place}` })).toBeVisible()
    for (const perk of ['Easy Travel', 'Safe & Secure', '24/7 Support', 'Explore India']) {
      await expect(page.getByRole('heading', { level: 3, name: perk })).toBeVisible()
    }
    await expect(page.getByText(/reviews/)).toHaveCount(0) // no invented ratings
  })

  test('each button opens its own destination in place, with a message instead of made-up properties', async ({ page }) => {
    let loads = 0
    page.on('load', () => loads++)
    for (const place of PLACES) {
      await destinations(page).getByRole('button', { name: place }).click()
      await expect(destinations(page).getByRole('button', { name: place })).toHaveAttribute('aria-pressed', 'true')
      await expect(page.getByRole('heading', { level: 2, name: `Homestays in ${place}` })).toBeVisible()
      await expect(page.getByRole('heading', { level: 3, name: `No homestays are listed in ${place} yet` })).toBeVisible()
      await expect(page.getByRole('link', { name: `Book a stay in ${place}` })).toHaveAttribute('href', `/book-now?destination=${place}`)
    }
    expect(loads).toBe(0)
  })

  test('Explore More leads to the destination page, and from there to the booking form', async ({ page }) => {
    for (const place of PLACES) {
      await page.getByRole('link', { name: `Explore more of ${place}` }).click()
      await expect(page).toHaveURL(new RegExp(`/${place.toLowerCase()}$`))
      await expect(page.getByRole('heading', { level: 1, name: place })).toBeVisible()
      await page.goBack()
      await expect(page.getByRole('heading', { level: 1, name: 'Our Locations' })).toBeVisible()
    }
    await page.getByRole('link', { name: 'Explore more of Shimla' }).click()
    await page.getByRole('link', { name: 'Book a stay in Shimla' }).click()
    await expect(page.getByLabel('Where would you like to stay?')).toHaveValue('Shimla')
  })

  test('an address can open a destination, and the page never scrolls sideways', async ({ page }) => {
    await page.goto('/location?destination=hyderabad')
    await expect(destinations(page).getByRole('button', { name: 'Hyderabad' })).toHaveAttribute('aria-pressed', 'true')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize().width)
    expect(await page.evaluate(() => [...document.images].filter((i) => i.complete && i.naturalWidth === 0).length)).toBe(0)
  })
})

// The page of each destination: a picture header, the five places, properties or a message, what to
// see, what we offer, and what the place is known for.
test.describe('a destination page', () => {
  for (const place of PLACES) {
    test(`${place}: picture header, sections, empty state and links`, async ({ page }) => {
      await page.goto(`/${place.toLowerCase()}`)
      await expect(page.getByRole('heading', { level: 1, name: place })).toBeVisible()
      // the header is a real picture that fills the width, with the content right after it
      const hero = page.locator('.dest-hero')
      await expect(hero).toBeVisible()
      const box = await hero.boundingBox()
      expect(box.width).toBeGreaterThanOrEqual(page.viewportSize().width - 1)
      expect(box.height).toBeGreaterThan(300)
      const image = hero.locator('img.dest-hero-art')
      expect(await image.evaluate((i) => i.complete && i.naturalWidth > 0)).toBe(true)
      await expect(page.getByRole('link', { name: `Book a stay in ${place}` })).toHaveAttribute('href', `/book-now?destination=${place}`)
      await expect(page.getByRole('link', { name: 'Request a quote', exact: true }).first()).toBeVisible()
      // the five destinations, the current one marked
      const chips = page.getByRole('navigation', { name: 'All destinations' }).getByRole('link')
      await expect(chips).toHaveText(PLACES)
      await expect(chips.filter({ hasText: place })).toHaveAttribute('aria-current', 'page')
      // no property is published: a message and the way on, not a blank
      await expect(page.getByRole('heading', { level: 2, name: `Featured homestays in ${place}` })).toBeVisible()
      await expect(page.getByText('No properties available in this destination yet.')).toBeVisible()
      const empty = page.locator('.dest-empty')
      await expect(empty.getByRole('link', { name: 'Explore other destinations' })).toHaveAttribute('href', '/location')
      await expect(empty.getByRole('link', { name: 'Book a Stay', exact: true })).toHaveAttribute('href', `/book-now?destination=${place}`)
      await expect(empty.getByRole('link', { name: 'Request a Quote', exact: true })).toHaveAttribute('href', `/request-a-quote?destination=${place}`)
      // what to see, what we offer, what the place is known for
      await expect(page.getByRole('heading', { level: 3, name: 'Popular attractions' })).toBeVisible()
      await expect(page.getByRole('heading', { level: 3, name: 'Nearby places' })).toBeVisible()
      await expect(page.getByRole('heading', { level: 2, name: 'Facilities and services' })).toBeVisible()
      await expect(page.getByRole('heading', { level: 3, name: '24/7 Support' })).toBeVisible()
      await expect(page.getByRole('heading', { level: 2, name: `${place} highlights` })).toBeVisible()
      // the footer follows the content, with no gap of its own
      await expect(page.getByRole('contentinfo')).toBeVisible()
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize().width)
      expect(await page.evaluate(() => [...document.images].filter((i) => i.complete && i.naturalWidth === 0).length)).toBe(0)
    })
  }

  test('the destination chips and "Explore other destinations" lead on, and booking is pre-filled', async ({ page }) => {
    await page.goto('/dehradun')
    await page.getByRole('navigation', { name: 'All destinations' }).getByRole('link', { name: 'Delhi' }).click()
    await expect(page).toHaveURL(/\/delhi$/)
    await expect(page.getByRole('heading', { level: 1, name: 'Delhi' })).toBeVisible()
    await page.locator('.dest-empty').getByRole('link', { name: 'Explore other destinations' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Our Locations' })).toBeVisible()
    await page.goto('/hyderabad')
    await page.getByRole('link', { name: 'Book a stay in Hyderabad' }).click()
    await expect(page.getByLabel('Where would you like to stay?')).toHaveValue('Hyderabad')
  })

  test('the open Location menu sits above the picture header and its links are clickable', async ({ page, isMobile }) => {
    test.skip(isMobile, 'the hover menu is a desktop control')
    await page.goto('/shimla')
    const nav = page.getByRole('navigation', { name: 'Main' })
    await nav.getByRole('button', { name: 'Location submenu' }).click()
    const link = nav.getByRole('link', { name: 'Chandigarh' })
    await expect(link).toBeVisible()
    const box = await link.boundingBox()
    const top = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('a')?.textContent?.trim(), [box.x + box.width / 2, box.y + box.height / 2])
    expect(top).toContain('Chandigarh')
    await link.click()
    await expect(page).toHaveURL(/\/chandigarh$/)
  })
})
