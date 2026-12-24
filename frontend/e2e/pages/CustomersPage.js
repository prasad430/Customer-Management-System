export class CustomersPage {
  constructor(page) {
    this.page = page

    // add / edit form
    this.id = page.getByLabel('ID', { exact: true })
    this.name = page.getByLabel('Customer Name')
    this.email = page.getByLabel('Email', { exact: true })
    this.mobile = page.getByLabel('Mobile', { exact: true })
    this.image = page.locator('#image')
    this.imagePreview = page.getByRole('img', { name: 'Image preview' })
    this.addButton = page.getByRole('button', { name: 'Add Customer' })
    this.updateButton = page.getByRole('button', { name: 'Update Customer' })
    this.cancelEditButton = page.getByRole('button', { name: /^Cancel editing/ })

    // list
    this.search = page.getByRole('searchbox', { name: 'Search by name' })
    this.table = page.getByRole('region', { name: 'Customers' })
    this.rows = this.table.locator('tbody tr')
    this.summary = page.locator('.list-footer [aria-live]')
    this.previousPage = page.getByRole('button', { name: 'Previous page' })
    this.nextPage = page.getByRole('button', { name: 'Next page' })

    this.successToast = page.locator('.toast-success')
    this.errorToast = page.locator('.toast-error')
  }

  async goto() {
    await this.page.goto('/customers')
    // the mock server always holds two sample customers, so the table appears
    await this.table.waitFor()
  }

  async fill({ name, email, mobile }) {
    await this.name.fill(name)
    await this.email.fill(email)
    await this.mobile.fill(mobile)
  }

  row(name) {
    return this.rows.filter({ hasText: name })
  }

  // The list is paged and unordered, so search before looking for one customer.
  async find(name) {
    await this.search.fill(name)
    return this.row(name)
  }

  async edit(name) {
    await this.row(name).getByRole('button', { name: 'Edit' }).click()
  }

  // answer: 'accept' or 'dismiss' the confirmation dialog
  async delete(name, answer = 'accept') {
    this.page.once('dialog', (dialog) => dialog[answer]())
    await this.row(name).getByRole('button', { name: 'Delete' }).click()
  }
}
