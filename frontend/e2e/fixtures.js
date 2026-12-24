import { randomUUID } from 'node:crypto'
import { test as base, expect } from '@playwright/test'
import { ADMIN_PASSWORD, ADMIN_USER, API_URL } from './env.js'
import { CustomersPage } from './pages/CustomersPage.js'

// 1x1 red PNG
export const PNG = Buffer.from(
  '89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de' +
  '0000000d4944415478da63fc63606060f80f00654a7d2d010000000049454e44ae426082',
  'hex',
)

export const pngFile = (name = 'photo.png') => ({ name, mimeType: 'image/png', buffer: PNG })

export const test = base.extend({
  // Mock image links point at amazonaws.com; answer them here so the run stays
  // offline. Any uncaught error in the page fails the test.
  page: async ({ page, context }, use) => {
    await context.route(/^https:\/\/[^/]*amazonaws\.com\//, (route) =>
      route.fulfill({ contentType: 'image/png', body: PNG }))
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    await use(page)
    expect(errors, 'uncaught errors in the page').toEqual([])
  },

  // An API client that is signed in as the administrator (customers and menus need it).
  api: async ({ playwright }, use) => {
    const anonymous = await playwright.request.newContext()
    const login = await anonymous.post(`${API_URL}/api/auth/login`, {
      data: { username: ADMIN_USER, password: ADMIN_PASSWORD },
    })
    expect(login.status()).toBe(200)
    const session = await login.json()
    const signedIn = await playwright.request.newContext({
      extraHTTPHeaders: { Authorization: `Bearer ${session.access_token}` },
    })
    await use(Object.assign(signedIn, { session }))
    await signedIn.dispose()
    await anonymous.dispose()
  },

  // The browser page starts out signed in: the session is placed before the app loads.
  signedIn: async ({ page, api }, use) => {
    await page.addInitScript((session) => {
      sessionStorage.setItem('ssHomeStayAdminSession', JSON.stringify(session))
    }, api.session)
    await use(api.session)
  },

  customersPage: async ({ page, signedIn }, use) => {
    await use(new CustomersPage(page))
  },

  // Tests share one backend, so each one works only with names of its own.
  unique: async ({}, use) => {
    const token = randomUUID().slice(0, 8)
    await use((label = 'Customer') => `E2E ${label} ${token}`)
  },

  // Create a customer directly through the API (fast test setup).
  seed: async ({ api }, use) => {
    await use(async (name, extra = {}) => {
      const response = await api.post(`${API_URL}/customers`, {
        multipart: { name, email: 'seed@customermail.dev', mobile: '9876543210', ...extra },
      })
      expect(response.status()).toBe(201)
      return response.json()
    })
  },
})

export { expect }
