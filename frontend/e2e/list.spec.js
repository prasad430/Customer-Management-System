import { test, expect } from './fixtures.js'
import { API_URL, UI_URL } from './env.js'

// CORS headers so the page accepts a response made up by the test.
const headers = {
  'access-control-allow-origin': UI_URL,
  'access-control-allow-credentials': 'true',
}

test('searches by name, ignoring case', async ({ customersPage, seed, unique }) => {
  const name = unique('Searchable')
  await seed(name)
  await customersPage.goto()

  await customersPage.search.fill(`  ${name.toUpperCase()}  `)
  await expect(customersPage.rows).toHaveCount(1)
  await expect(customersPage.summary).toHaveText('Showing 1 to 1 of 1 customer')

  await customersPage.search.fill(`${name} nobody`)
  await expect(customersPage.rows).toHaveCount(0)
  await expect(customersPage.page.getByText('No customers match')).toBeVisible()
})

test('pages ten at a time and steps back when a page empties', async ({ customersPage, seed, unique }) => {
  const prefix = unique('Paged')
  for (let i = 1; i <= 11; i++) await seed(`${prefix} ${i}`)
  await customersPage.goto()
  await customersPage.search.fill(prefix)

  await expect(customersPage.rows).toHaveCount(10)
  await expect(customersPage.summary).toHaveText('Showing 1 to 10 of 11 customers')
  await expect(customersPage.previousPage).toBeDisabled()

  await customersPage.nextPage.click()
  await expect(customersPage.rows).toHaveCount(1)
  await expect(customersPage.summary).toHaveText('Showing 11 to 11 of 11 customers')
  await expect(customersPage.nextPage).toBeDisabled()

  const last = (await customersPage.rows.locator('.name-cell').innerText()).trim()
  customersPage.page.once('dialog', (dialog) => dialog.accept())
  await customersPage.rows.getByRole('button', { name: 'Delete' }).click()

  await expect(customersPage.summary).toHaveText('Showing 1 to 10 of 10 customers')
  await expect(customersPage.table.getByRole('cell', { name: last, exact: true })).toHaveCount(0)
})

test('shows the empty state', async ({ page, signedIn }) => {
  await page.route(`${API_URL}/customers`, (route) =>
    route.fulfill({ headers, json: { customers: [], next_token: null } }))
  await page.goto('/customers')

  await expect(page.getByText('No customers yet. Add one above.')).toBeVisible()
})

test('offers a retry when the list cannot be loaded', async ({ page, customersPage }) => {
  let fail = true
  await page.route(`${API_URL}/customers`, (route) =>
    fail ? route.abort() : route.continue())
  await page.goto('/customers')

  await expect(page.getByText('Cannot reach the server.')).toBeVisible()
  fail = false
  await page.getByRole('button', { name: 'Retry' }).click()

  await expect(customersPage.table).toBeVisible()
})
