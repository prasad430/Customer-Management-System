// Regression tests for reported problems.
import { test, expect } from './fixtures.js'

test('tapping Edit brings the form into view', async ({ page, customersPage, seed, unique }) => {
  const prefix = unique('Scroll')
  for (let i = 1; i <= 10; i++) await seed(`${prefix} ${i}`)
  await customersPage.goto()
  await customersPage.search.fill(prefix)
  await expect(customersPage.rows).toHaveCount(10)

  const lastEdit = customersPage.rows.last().getByRole('button', { name: 'Edit' })
  // twice: tapping the same customer again must scroll back as well
  for (let attempt = 0; attempt < 2; attempt++) {
    await lastEdit.scrollIntoViewIfNeeded()
    await expect(customersPage.name).not.toBeInViewport()

    await lastEdit.click()

    await expect(customersPage.name).toBeInViewport({ ratio: 1 })
    await expect(customersPage.updateButton).toBeVisible()
  }
  await expect(page.getByRole('region', { name: 'Edit Customer' })).toBeFocused()
})

test('a very long name stays inside the success message', async ({ page, customersPage, unique }) => {
  await customersPage.goto()
  const name = `${'L'.repeat(180)} ${unique('x')}`.slice(0, 200)
  await customersPage.fill({ name, email: 'long@customermail.dev', mobile: '9876543210' })
  await customersPage.addButton.click()

  const toast = customersPage.successToast
  await expect(toast).toContainText('added.')
  const layout = await toast.evaluate((element) => {
    const box = element.getBoundingClientRect()
    const close = element.querySelector('.toast-close').getBoundingClientRect()
    return {
      spill: element.scrollWidth - element.clientWidth,
      onScreen: box.left >= 0 && box.right <= document.documentElement.clientWidth,
      closeInside: close.left >= box.left && close.right <= box.right,
      pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    }
  })
  expect(layout).toEqual({ spill: 0, onScreen: true, closeInside: true, pageOverflow: 0 })

  await toast.getByRole('button', { name: 'Dismiss' }).click()
  await expect(toast).toHaveCount(0)
  await expect(page.locator('.toast')).toHaveCount(0)
})
