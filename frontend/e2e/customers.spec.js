import { test, expect } from './fixtures.js'
import { API_URL } from './env.js'

test.beforeEach(async ({ customersPage }) => {
  await customersPage.goto()
})

test.describe('add', () => {
  test('saves a customer, clears the form and survives a reload', async ({ page, customersPage, unique }) => {
    const name = unique()
    await customersPage.fill({ name, email: 'New.Person@CustomerMail.dev', mobile: '+91 98765 43210' })
    await customersPage.addButton.click()

    await expect(customersPage.successToast).toContainText(`Customer '${name}' added.`)
    await expect(customersPage.name).toHaveValue('')

    await page.reload()
    const row = await customersPage.find(name)
    await expect(row).toHaveCount(1)
    await expect(row).toContainText('new.person@customermail.dev') // stored in lower case
    await expect(row).toContainText('+91 98765 43210')
  })

  test('shows field errors and sends nothing', async ({ page, customersPage }) => {
    const writes = []
    page.on('request', (r) => { if (r.method() === 'POST') writes.push(r.url()) })

    await customersPage.fill({ name: '   ', email: 'not-an-email', mobile: '12' })
    await customersPage.addButton.click()

    await expect(page.getByText('Name is required.')).toBeVisible()
    await expect(page.getByText('Enter a valid email address.')).toBeVisible()
    await expect(page.getByText('Mobile must have 7-15 digits.')).toBeVisible()
    await expect(customersPage.email).toHaveAttribute('aria-invalid', 'true')
    expect(writes).toEqual([])

    // an error goes away once the field is edited
    await customersPage.email.fill('fixed@customermail.dev')
    await expect(page.getByText('Enter a valid email address.')).toHaveCount(0)
  })

  test('keeps what was typed when the server fails', async ({ page, customersPage, unique }) => {
    await page.route(`${API_URL}/customers`, (route) =>
      route.request().method() === 'POST'
        ? route.fulfill({
          status: 502,
          contentType: 'application/json',
          headers: {
            'access-control-allow-origin': new URL(page.url()).origin,
            'access-control-allow-credentials': 'true',
          },
          body: JSON.stringify({ detail: 'Could not reach AWS. Please try again.' }),
        })
        : route.continue())

    const name = unique()
    await customersPage.fill({ name, email: 'a@customermail.dev', mobile: '9876543210' })
    await customersPage.addButton.click()

    await expect(customersPage.errorToast).toContainText('Could not reach AWS.')
    await expect(customersPage.name).toHaveValue(name)
    await expect(customersPage.addButton).toBeEnabled()
  })
})

test.describe('edit', () => {
  test('loads the customer into the form and saves the change', async ({ page, customersPage, seed, unique }) => {
    const name = unique()
    await seed(name)
    await page.reload()
    await customersPage.find(name)
    await customersPage.edit(name)

    await expect(customersPage.name).toHaveValue(name)
    await expect(customersPage.id).not.toHaveValue('')
    await customersPage.mobile.fill('9123456780')
    await customersPage.updateButton.click()

    await expect(customersPage.successToast).toContainText(`Customer '${name}' updated.`)
    await expect(customersPage.addButton).toBeVisible()
    await page.reload()
    await expect(await customersPage.find(name)).toContainText('9123456780')
  })

  test('cancel empties the form and changes nothing', async ({ page, customersPage, seed, unique }) => {
    const name = unique()
    await seed(name)
    await page.reload()
    await customersPage.find(name)
    await customersPage.edit(name)
    await customersPage.mobile.fill('9000000000')
    await customersPage.cancelEditButton.click()

    await expect(customersPage.name).toHaveValue('')
    await expect(customersPage.addButton).toBeVisible()
    await expect(customersPage.row(name)).toContainText('9876543210')
  })

  test('reports a customer that was deleted elsewhere', async ({ page, api, customersPage, seed, unique }) => {
    const name = unique()
    const { id } = await seed(name)
    await page.reload()
    await customersPage.find(name)
    await customersPage.edit(name)
    expect((await api.delete(`${API_URL}/customers/${id}`)).status()).toBe(204)

    await customersPage.updateButton.click()

    await expect(customersPage.errorToast).toContainText('not found')
  })
})

test.describe('delete', () => {
  test('removes the customer after confirmation', async ({ page, api, customersPage, seed, unique }) => {
    const name = unique()
    const { id } = await seed(name)
    await page.reload()
    await customersPage.find(name)
    await customersPage.delete(name)

    await expect(customersPage.successToast).toContainText('Customer deleted.')
    await expect(customersPage.row(name)).toHaveCount(0)
    expect((await api.get(`${API_URL}/customers/${id}`)).status()).toBe(404)
  })

  test('keeps the customer when the confirmation is dismissed', async ({ page, api, customersPage, seed, unique }) => {
    const name = unique()
    const { id } = await seed(name)
    await page.reload()
    await customersPage.find(name)
    await customersPage.delete(name, 'dismiss')

    await expect(customersPage.row(name)).toHaveCount(1)
    expect((await api.get(`${API_URL}/customers/${id}`)).status()).toBe(200)
  })

  test('empties the form when the customer being edited is deleted', async ({ page, customersPage, seed, unique }) => {
    const name = unique()
    await seed(name)
    await page.reload()
    await customersPage.find(name)
    await customersPage.edit(name)
    await customersPage.delete(name)

    await expect(customersPage.name).toHaveValue('')
    await expect(customersPage.addButton).toBeVisible()
  })
})
