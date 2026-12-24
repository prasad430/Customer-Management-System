import { test, expect, pngFile } from './fixtures.js'

const contact = (name) => ({ name, email: 'photo@customermail.dev', mobile: '9876543210' })

test.beforeEach(async ({ customersPage }) => {
  await customersPage.goto()
})

test('previews, uploads and then replaces a photo', async ({ customersPage, unique }) => {
  const name = unique()
  await customersPage.fill(contact(name))
  await customersPage.image.setInputFiles(pngFile('first.png'))
  await expect(customersPage.imagePreview).toBeVisible()
  await customersPage.addButton.click()
  await expect(customersPage.successToast).toContainText('added.')

  const thumbnail = (await customersPage.find(name)).getByRole('img', { name: `${name} avatar` })
  await expect(thumbnail).toHaveAttribute('src', /Signature=/)
  const firstKey = new URL(await thumbnail.getAttribute('src')).pathname

  await customersPage.edit(name)
  await customersPage.image.setInputFiles(pngFile('second.png'))
  await customersPage.updateButton.click()
  await expect(customersPage.successToast).toContainText('updated.')

  await expect.poll(async () => new URL(await thumbnail.getAttribute('src')).pathname)
    .not.toBe(firstKey)
})

test('refuses an unsupported file type', async ({ page, customersPage }) => {
  await customersPage.image.setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hi') })

  await expect(page.getByText('Unsupported type. Use JPEG, PNG, WebP or GIF.')).toBeVisible()
  await expect(customersPage.imagePreview).toHaveCount(0)
})

test('refuses an image over 5 MB', async ({ page, customersPage }) => {
  await customersPage.image.setInputFiles(
    { name: 'big.png', mimeType: 'image/png', buffer: Buffer.alloc(5 * 1024 * 1024 + 1) })

  await expect(page.getByText('Image exceeds 5 MB.')).toBeVisible()
  await expect(customersPage.imagePreview).toHaveCount(0)
})

test('shows the server error for a file that only claims to be a PNG', async ({ customersPage, unique }) => {
  const name = unique()
  await customersPage.fill(contact(name))
  await customersPage.image.setInputFiles({ name: 'fake.png', mimeType: 'image/png', buffer: Buffer.from('not a png') })
  await customersPage.addButton.click()

  await expect(customersPage.errorToast).toContainText('File contents do not match')
  await expect(customersPage.name).toHaveValue(name)
  await expect(await customersPage.find(name)).toHaveCount(0)
})
