// Forgot Password in a real browser against the mock server: the email, the six boxes, the new
// password, and the sign-in afterwards. The code typed is the one the mock Amazon SES was asked to email
// (read from the mock mailbox of the test server), never a fixed one.
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { API_URL } from './env.js'
import { expect, test as base } from './fixtures.js'
import { MenusPage } from './pages/MenusPage.js'

const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8')

async function accessible(page, label) {
  await page.addScriptTag({ content: axe })
  const violations = await page.evaluate(async () => (await window.axe.run(document.querySelector('main'),
    { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`))
  expect(violations, label).toEqual([])
  expect(await page.evaluate(() => document.documentElement.scrollWidth), `${label}: no sideways scrolling`)
    .toBeLessThanOrEqual(page.viewportSize().width)
}

const test = base.extend({
  // an account of this test's own (the server is shared, and an email can be used once)
  account: async ({ request }, use) => {
    const mark = randomBytes(5).toString('hex')
    const account = { username: `reset-${mark}`, email: `reset-${mark}@example.com`, password: `old-${randomBytes(9).toString('base64url')}` }
    expect((await request.post(`${API_URL}/api/auth/register`, { data: account })).status()).toBe(201)
    await use({ ...account, newPassword: `new-${randomBytes(9).toString('base64url')}-Z9!` })
  },
})

// The code in the newest email to this address, once more than `already` emails have arrived (the code is
// sent before the answer, so it is normally there at once; the poll only covers the mock mailbox's own lag).
async function emailedCode(request, email, already = 0) {
  let code = null
  await expect.poll(async () => {
    const body = await (await request.get(`${API_URL}/__test__/mailbox`, { params: { to: email } })).json()
    code = body.count > already ? body.code : null
    return code
  }, { message: 'the reset code is emailed', timeout: 20000 }).not.toBeNull()
  return code
}

const boxes = (page) => page.getByLabel(/^Digit \d of 6$/)
const wrongCodeFor = (code) => (code === '000000' ? '111111' : '000000')
const login = (request, username, password) =>
  request.post(`${API_URL}/api/auth/login`, { data: { username, password } })

async function askForCode(page, email) {
  await page.getByLabel('Email', { exact: true }).fill(email)
  await page.getByRole('button', { name: 'Send Verification Code' }).click()
  await expect(page.getByRole('heading', { name: 'Enter the verification code' })).toBeVisible()
}

test('forgot password, from the sign-in page to signing in with the new password', async ({ page, request, account }, info) => {
  test.slow()
  const site = new MenusPage(page)
  await page.goto('/admin')
  await page.getByRole('link', { name: 'Forgot password?' }).click()
  await expect(page).toHaveURL(/\/forgot-password$/)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Forgot password')
  await accessible(page, 'email step')

  await askForCode(page, account.email)
  await expect(page.getByText(/a verification code is on its way/)).toBeVisible()
  await expect(page.getByText(/The code expires in [45]:\d\d\./)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Verify code' })).toBeDisabled()
  await accessible(page, 'code step')
  await page.screenshot({ path: info.outputPath('forgot-code.png'), fullPage: true })

  // typed digit by digit, the cursor moves on by itself
  const code = await emailedCode(request, account.email)
  await boxes(page).first().focus()
  await page.keyboard.type(code)
  await expect(boxes(page)).toHaveCount(6)
  for (let i = 0; i < 6; i += 1) await expect(boxes(page).nth(i)).toHaveValue(code[i])
  await page.getByRole('button', { name: 'Verify code' }).click()

  await expect(page.getByRole('heading', { name: 'Choose a new password' })).toBeVisible()
  const first = page.getByLabel('New password', { exact: true })
  await expect(first).toBeFocused()
  await first.fill(account.newPassword)
  await expect(page.getByText(/Password strength: (Good|Strong)/)).toBeVisible()
  await page.getByRole('button', { name: 'Show new password' }).click()
  await expect(first).toHaveAttribute('type', 'text')
  await page.getByLabel('Confirm new password').fill(`${account.newPassword}x`)
  await page.getByRole('button', { name: 'Change password' }).click()
  await expect(page.getByRole('alert')).toContainText('do not match')
  await page.getByLabel('Confirm new password').fill(account.newPassword)
  await accessible(page, 'password step')
  await page.screenshot({ path: info.outputPath('forgot-password.png'), fullPage: true })
  await page.getByRole('button', { name: 'Change password' }).click()

  await expect(page.getByRole('heading', { name: 'Password changed' })).toBeVisible()
  await expect(page.getByLabel('New password', { exact: true })).toHaveCount(0) // nothing stays on the page
  await accessible(page, 'done step')
  // the old password no longer works; the new one does
  expect((await login(request, account.username, account.password)).status()).toBe(401)
  await page.getByRole('main').getByRole('link', { name: 'Sign in' }).click()
  await expect(page).toHaveURL(/\/admin$/)
  await site.signIn(account.username, account.newPassword)
  await expect(page).toHaveURL(/\/account$/)
  await expect(page.getByRole('main')).toContainText(`Welcome, ${account.username}`)
})

test('a wrong code is refused, a pasted code is accepted, and a used code cannot be used again', async ({ page, request, account }) => {
  await page.goto('/forgot-password')
  await askForCode(page, account.email)
  const code = await emailedCode(request, account.email)

  await boxes(page).first().focus()
  await page.keyboard.insertText(wrongCodeFor(code)) // what a phone's one-time-code suggestion does
  await page.getByRole('button', { name: 'Verify code' }).click()
  await expect(page.getByRole('alert')).toContainText('not correct or has expired')
  for (let i = 0; i < 6; i += 1) await expect(boxes(page).nth(i)).toHaveValue('')
  await expect(boxes(page).first()).toBeFocused()

  // a real paste, into the third box
  await boxes(page).nth(2).evaluate((box, text) => {
    const data = new DataTransfer()
    data.setData('text', text)
    box.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  }, `${code.slice(0, 3)} ${code.slice(3)}`)
  for (let i = 0; i < 6; i += 1) await expect(boxes(page).nth(i)).toHaveValue(code[i])
  await page.getByRole('button', { name: 'Verify code' }).click()
  await expect(page.getByRole('heading', { name: 'Choose a new password' })).toBeVisible()

  // the same code again, straight at the server: it was used up
  const again = await request.post(`${API_URL}/api/auth/password-reset/verify`, { data: { email: account.email, code } })
  expect(again.status()).toBe(400)
  expect((await login(request, account.username, account.password)).status()).toBe(200) // nothing changed yet
})

test('asking again gives a new code after the wait, and the old one stops working', async ({ page, request, account }) => {
  await page.goto('/forgot-password')
  await askForCode(page, account.email)
  const first = await emailedCode(request, account.email)
  await expect(page.getByText(/You can ask for a new code in 0:0\d\./)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Resend code' })).toBeVisible({ timeout: 10000 }) // the mock waits 3 seconds
  await page.getByRole('button', { name: 'Resend code' }).click()
  await expect(page.getByText(/We sent a new code/)).toBeVisible()
  const second = await emailedCode(request, account.email, 1)
  if (first !== second) {
    const old = await request.post(`${API_URL}/api/auth/password-reset/verify`, { data: { email: account.email, code: first } })
    expect(old.status()).toBe(400)
  }
  await boxes(page).first().focus()
  await page.keyboard.type(second)
  await page.getByRole('button', { name: 'Verify code' }).click()
  await expect(page.getByRole('heading', { name: 'Choose a new password' })).toBeVisible()
})

test('five wrong codes lock that code, even against the right one', async ({ page, request, account }) => {
  await page.goto('/forgot-password')
  await askForCode(page, account.email)
  const code = await emailedCode(request, account.email)
  for (let i = 0; i < 5; i += 1) {
    await boxes(page).first().focus()
    await page.keyboard.type(wrongCodeFor(code))
    await page.getByRole('button', { name: 'Verify code' }).click()
    await expect(page.getByRole('alert')).toContainText('not correct')
    await expect(boxes(page).first()).toHaveValue('')
  }
  await boxes(page).first().focus()
  await page.keyboard.type(code)
  await page.getByRole('button', { name: 'Verify code' }).click()
  await expect(page.getByRole('alert')).toContainText('not correct or has expired') // the right code is refused now
})

test('an email nobody registered looks exactly the same, and nothing is sent', async ({ page, request }) => {
  const email = `nobody-${randomBytes(5).toString('hex')}@example.com`
  await page.goto('/forgot-password')
  await askForCode(page, email)
  await expect(page.getByText(/a verification code is on its way/)).toBeVisible()
  await boxes(page).first().focus()
  await page.keyboard.type('123456')
  await page.getByRole('button', { name: 'Verify code' }).click()
  await expect(page.getByRole('alert')).toContainText('not correct or has expired')
  const body = await (await request.get(`${API_URL}/__test__/mailbox`, { params: { to: email } })).json()
  expect(body.count).toBe(0)
})

// Amazon SES refusing the message (the mock refuses the addresses a test lists: see tests/e2e_server.py).
const sesRefuses = async (request, email, refuse) =>
  expect((await request.post(`${API_URL}/__test__/ses-refuses`, { params: { to: email, refuse } })).ok()).toBe(true)
const mailCount = async (request, email) =>
  (await (await request.get(`${API_URL}/__test__/mailbox`, { params: { to: email } })).json()).count

test('when Amazon SES refuses the email the page says so, sends nothing, and a retry works at once', async ({ page, request, account }) => {
  await sesRefuses(request, account.email, true)
  await page.goto('/forgot-password')
  await page.getByLabel('Email', { exact: true }).fill(account.email)
  await page.getByRole('button', { name: 'Send Verification Code' }).click()

  // the truth, in the words of the server: not "a verification code is on its way"
  await expect(page.getByRole('alert')).toContainText('We could not send the verification email')
  await expect(page.getByRole('alert')).not.toContainText(/MessageRejected|SES|Amazon|AWS/) // no provider detail for the visitor
  await expect(page.getByText(/on its way/)).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Reset your password' })).toBeVisible() // still on the email step
  await expect(page.getByRole('heading', { name: 'Enter the verification code' })).toHaveCount(0)
  await expect(page.getByLabel('Email', { exact: true })).toHaveValue(account.email) // nothing to type again
  await accessible(page, 'send failed')
  expect(await mailCount(request, account.email)).toBe(0)

  // SES works again: the same page sends at once (the failed try did not start the minute's wait)
  await sesRefuses(request, account.email, false)
  await page.getByRole('button', { name: 'Send Verification Code' }).click()
  await expect(page.getByRole('heading', { name: 'Enter the verification code' })).toBeVisible()
  await expect(page.getByText(/a verification code is on its way/)).toBeVisible()
  const code = await emailedCode(request, account.email)
  await boxes(page).first().focus()
  await page.keyboard.type(code)
  await page.getByRole('button', { name: 'Verify code' }).click()
  await expect(page.getByRole('heading', { name: 'Choose a new password' })).toBeVisible()
})

test('a refused email for one address does not stop the codes of another', async ({ page, request, account }) => {
  const other = `other-${randomBytes(5).toString('hex')}@example.com`
  await sesRefuses(request, other, true)
  try {
    await page.goto('/forgot-password')
    await askForCode(page, account.email) // not the refused one
    expect((await emailedCode(request, account.email))).toMatch(/^\d{6}$/)
  } finally {
    await sesRefuses(request, other, false)
  }
})

test('nobody can reset a password without the emailed code', async ({ request, account }) => {
  const ask = await request.post(`${API_URL}/api/auth/password-reset/request`, { data: { email: account.email } })
  expect(ask.status()).toBe(202)
  const forged = await request.post(`${API_URL}/api/auth/password-reset/confirm`, {
    data: { email: account.email, reset_token: 'x'.repeat(43), new_password: account.newPassword, confirm_password: account.newPassword },
  })
  expect(forged.status()).toBe(400)
  const weak = await request.post(`${API_URL}/api/auth/password-reset/confirm`, {
    data: { email: account.email, reset_token: 'x'.repeat(43), new_password: 'short', confirm_password: 'short' },
  })
  expect(weak.status()).toBe(400) // no token, so nothing is said about the password either
  expect((await login(request, account.username, account.password)).status()).toBe(200)
})
