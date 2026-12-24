// The ID field: typed by the user when adding, generated when left empty.
import { test, expect } from './fixtures.js'
import { API_URL } from './env.js'

const contact = (name) => ({ name, email: 'id@customermail.dev', mobile: '9876543210' })
const uniqueId = () => `ID-${Math.random().toString(36).slice(2, 10)}`

test.beforeEach(async ({ customersPage }) => {
  await customersPage.goto()
})

test('takes typing, editing and clearing like any text field', async ({ page, customersPage }) => {
  const { id } = customersPage
  await id.click()
  await expect(id).toBeFocused()
  await page.keyboard.type('ABC123')
  await expect(id).toHaveValue('ABC123')

  await page.keyboard.press('Backspace')
  await page.keyboard.press('Home')
  await page.keyboard.type('x-')
  await expect(id).toHaveValue('x-ABC12')
  await expect(id).toBeFocused()

  await id.press('Control+a')
  await id.press('Delete')
  await expect(id).toHaveValue('')
})

test('takes a pasted value', async ({ page, customersPage }) => {
  // copy from one field and paste with the keyboard, which needs no clipboard permission
  await customersPage.name.fill('PASTED-77')
  await customersPage.name.press('Control+a')
  await customersPage.name.press('Control+c')
  await customersPage.id.click()
  await page.keyboard.press('Control+v')

  await expect(customersPage.id).toHaveValue('PASTED-77')
})

test('sends the typed ID, shows it and keeps it through edit and delete', async ({ page, customersPage, api, unique }) => {
  const name = unique()
  const chosen = uniqueId()
  await customersPage.fill(contact(name))
  await customersPage.id.pressSequentially(chosen)
  const sent = page.waitForRequest((r) => r.method() === 'POST' && r.url() === `${API_URL}/customers`)
  await customersPage.addButton.click()
  expect((await sent).postData()).toContain(chosen)
  await expect(customersPage.successToast).toContainText('added.')
  await expect(customersPage.id).toHaveValue('')
  expect((await (await api.get(`${API_URL}/customers/${chosen}`)).json()).name).toBe(name)

  await page.reload()
  const row = await customersPage.find(name)
  await expect(row.locator('.id-pill')).toHaveText(chosen)

  // an existing ID cannot be changed
  await customersPage.edit(name)
  await expect(customersPage.id).toHaveValue(chosen)
  await expect(customersPage.id).not.toBeEditable()
  await customersPage.mobile.fill('9123456780')
  await customersPage.updateButton.click()
  await expect(customersPage.successToast).toContainText('updated.')
  await expect(customersPage.id).toHaveValue('')
  await expect(customersPage.id).toBeEditable()

  await customersPage.delete(name)
  await expect(customersPage.successToast).toContainText('deleted.')
  expect((await api.get(`${API_URL}/customers/${chosen}`)).status()).toBe(404)
})

test('leaving the ID empty still generates one', async ({ customersPage, unique }) => {
  const name = unique()
  await customersPage.fill(contact(name))
  await customersPage.addButton.click()
  await expect(customersPage.successToast).toContainText('added.')

  await expect((await customersPage.find(name)).locator('.id-pill')).toHaveText(/^CUST-[0-9A-F]{8}$/)
})

test('refuses characters an ID cannot have, before sending', async ({ page, customersPage, unique }) => {
  const writes = []
  page.on('request', (r) => { if (r.method() === 'POST') writes.push(r.url()) })
  await customersPage.fill(contact(unique()))
  await customersPage.id.fill('no spaces/slashes')
  await customersPage.addButton.click()

  await expect(page.getByText('Use letters, digits, - and _ only')).toBeVisible()
  await expect(customersPage.id).toHaveAttribute('aria-invalid', 'true')
  expect(writes).toEqual([])
})

test('reports a taken ID and keeps what was typed', async ({ customersPage, seed, unique }) => {
  const chosen = uniqueId()
  await seed(unique('Owner'), { id: chosen })
  await customersPage.fill(contact(unique('Second')))
  await customersPage.id.fill(chosen)
  await customersPage.addButton.click()

  await expect(customersPage.errorToast).toContainText('already exists')
  await expect(customersPage.id).toHaveValue(chosen)
})

test('a 64-character ID does not break the layout', async ({ page, customersPage, unique }) => {
  const name = unique()
  const long = `${uniqueId()}${'W'.repeat(64)}`.slice(0, 64)
  await customersPage.fill(contact(name))
  await customersPage.id.fill(long)
  await customersPage.addButton.click()
  await expect(customersPage.successToast).toContainText('added.')
  await customersPage.find(name)
  await customersPage.edit(name)

  const spill = await page.evaluate(() => ['.id-pill', '.cancel-edit'].map((selector) => {
    const element = document.querySelector(selector)
    const box = element.parentElement.getBoundingClientRect()
    return Math.max(0, Math.round(element.getBoundingClientRect().right - box.right),
      element.scrollWidth - element.clientWidth)
  }).concat(document.documentElement.scrollWidth - document.documentElement.clientWidth))
  expect(spill).toEqual([0, 0, 0])
})
