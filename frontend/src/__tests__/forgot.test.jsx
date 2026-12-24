// Forgot Password screens against a fake in-memory API: the six boxes, the timers, and every step.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import Root from '../Root.jsx'
import { digitsOf, emailProblem, newPasswordProblems, passwordStrength } from '../passwordResetValidation.js'

const menu = (id, name, url) => ({
  menu_id: id, tenant_id: 't', menu_name: name, menu_url: url, display_order: 1, status: 'active', style: 'link',
  created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z',
})
const MENUS = [menu('login', 'Login', '/admin'), menu('reg', 'Register', '/register')]
const reply = (status, body) => new Response(body === undefined ? null : JSON.stringify(body), { status })

let calls, server
async function fakeFetch(url, options = {}) {
  const { pathname } = new URL(url)
  const body = typeof options.body === 'string' ? JSON.parse(options.body) : null
  calls.push({ method: options.method || 'GET', pathname, body })
  if (pathname === '/api/menus') return reply(200, MENUS)
  if (pathname === '/api/content') return reply(200, [])
  if (pathname.endsWith('/request')) return server.request(body)
  if (pathname.endsWith('/verify')) return server.verify(body)
  if (pathname.endsWith('/confirm')) return server.confirm(body)
  return reply(404, { detail: 'Not found.' })
}
const sent = (suffix) => calls.filter((c) => c.pathname.endsWith(suffix))

beforeEach(() => {
  calls = []
  server = {
    request: () => reply(202, { message: 'If that email belongs to an account, a verification code is on its way. It expires in 5 minutes.', expires_in: 300, resend_after: 60 }),
    verify: (b) => (b.code === '123456' ? reply(200, { reset_token: 'tok_' + 'a'.repeat(40), expires_in: 600 }) : reply(400, { detail: 'That code is not correct or has expired. Check the email, or ask for a new code.' })),
    confirm: () => reply(200, { message: 'Your password has been changed. Sign in with the new password.' }),
  }
  vi.stubGlobal('fetch', fakeFetch)
  sessionStorage.clear()
  window.scrollTo = () => {}
  window.history.pushState({}, '', '/forgot-password')
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers() })

const boxes = () => screen.getAllByLabelText(/^Digit \d of 6$/)
const toCodeStep = async (user, email = 'asha@example.com') => {
  render(<Root />)
  await user.type(await screen.findByLabelText('Email'), email)
  await user.click(screen.getByRole('button', { name: 'Send Verification Code' }))
  await screen.findByText('Enter the verification code')
}

describe('the checks', () => {
  test('email, digits, password strength and the new password', () => {
    expect(emailProblem('')).toMatch(/Enter the email/)
    expect(emailProblem('nope')).toMatch(/valid email/)
    expect(emailProblem(' a@b.co ')).toBe('')
    expect(digitsOf('12 34-56 78')).toBe('123456')
    expect(passwordStrength('').level).toBe(0)
    expect(passwordStrength('short').label).toBe('Too weak')
    expect(passwordStrength('abcdefghijkl').label).toBe('Fair')
    expect(passwordStrength('Abcdefgh1jkl!').label).toBe('Good')
    expect(passwordStrength('Abcdefgh1jkl!mnopq').label).toBe('Strong')
    expect(passwordStrength('aaaaaaaaaaaaaaaa').level).toBe(1) // one character repeated is never fine
    expect(passwordStrength('asha@example.com', 'asha@example.com').level).toBe(1)
    expect(newPasswordProblems('short', 'short')).toHaveProperty('password')
    expect(newPasswordProblems('a long enough passphrase', 'different one entirely')).toEqual({ confirm: 'The two passwords do not match.' })
    expect(newPasswordProblems('a long enough passphrase', 'a long enough passphrase')).toEqual({})
    expect(newPasswordProblems('x'.repeat(129), 'x'.repeat(129))).toHaveProperty('password')
  })
})

describe('the email step', () => {
  test('is reached from the sign-in form and checks the address before sending', async () => {
    const user = userEvent.setup()
    window.history.pushState({}, '', '/admin')
    render(<Root />)
    await user.click(await screen.findByRole('link', { name: 'Forgot password?' }))
    expect(window.location.pathname).toBe('/forgot-password')
    await user.click(await screen.findByRole('button', { name: 'Send Verification Code' }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/Enter the email/)
    await user.type(screen.getByLabelText('Email'), 'not-an-email')
    await user.click(screen.getByRole('button', { name: 'Send Verification Code' }))
    expect(screen.getByRole('alert').textContent).toMatch(/valid email/)
    expect(sent('/request')).toHaveLength(0)
  })

  test('a registered or unknown email gets the same answer, and moves on to the code', async () => {
    const user = userEvent.setup()
    await toCodeStep(user)
    expect(sent('/request')[0].body).toEqual({ email: 'asha@example.com' })
    expect(screen.getByText(/a verification code is on its way/)).toBeTruthy()
    expect(boxes()).toHaveLength(6)
  })

  test('a refusal (too many requests, not set up) is shown and stays on the step', async () => {
    const user = userEvent.setup()
    server.request = () => reply(429, { detail: 'Too many requests. Please wait a little before trying again.' })
    render(<Root />)
    await user.type(await screen.findByLabelText('Email'), 'asha@example.com')
    await user.click(screen.getByRole('button', { name: 'Send Verification Code' }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/Too many requests/)
    expect(screen.queryByText('Enter the verification code')).toBeNull()
  })

  test('when the email could not be sent it says so, and never says a code is on its way', async () => {
    const user = userEvent.setup()
    server.request = () => reply(503, { detail: "We could not send the verification email right now. Please try again in a few minutes, or contact the site's administrator." })
    render(<Root />)
    await user.type(await screen.findByLabelText('Email'), 'asha@example.com')
    await user.click(screen.getByRole('button', { name: 'Send Verification Code' }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/could not send the verification email/)
    expect(screen.queryByText(/on its way/)).toBeNull()
    expect(screen.queryByText('Enter the verification code')).toBeNull()
    expect(screen.getByRole('button', { name: 'Send Verification Code' }).disabled).toBe(false) // can try again at once
  })
})

describe('the six boxes', () => {
  test('typing moves on, Backspace moves back, and only digits are taken', async () => {
    const user = userEvent.setup()
    await toCodeStep(user)
    await waitFor(() => expect(document.activeElement).toBe(boxes()[0]))
    await user.keyboard('12a3')
    expect(boxes().map((b) => b.value)).toEqual(['1', '2', '3', '', '', ''])
    expect(document.activeElement).toBe(boxes()[3])
    await user.keyboard('{Backspace}')
    expect(document.activeElement).toBe(boxes()[2])
    expect(boxes()[2].value).toBe('')
    await user.keyboard('{ArrowLeft}')
    expect(document.activeElement).toBe(boxes()[1])
    expect(screen.getByRole('button', { name: 'Verify code' }).disabled).toBe(true)
  })

  test('pasting the whole code fills every box, whichever box is used', async () => {
    const user = userEvent.setup()
    await toCodeStep(user)
    await user.click(boxes()[3])
    await user.paste('12 34-56')
    expect(boxes().map((b) => b.value)).toEqual(['1', '2', '3', '4', '5', '6'])
    expect(screen.getByRole('button', { name: 'Verify code' }).disabled).toBe(false)
  })

  test('a one-time-code suggestion that fills the first box fills all six', async () => {
    const user = userEvent.setup()
    await toCodeStep(user)
    fireEvent.change(boxes()[0], { target: { value: '654321' } })
    expect(boxes().map((b) => b.value)).toEqual(['6', '5', '4', '3', '2', '1'])
  })

  test('a wrong code is explained, the boxes are cleared and the first one is ready again', async () => {
    const user = userEvent.setup()
    await toCodeStep(user)
    await user.paste('999999')
    await user.click(screen.getByRole('button', { name: 'Verify code' }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/not correct or has expired/)
    expect(boxes().map((b) => b.value)).toEqual(['', '', '', '', '', ''])
    await waitFor(() => expect(document.activeElement).toBe(boxes()[0]))
    expect(sent('/verify')[0].body).toEqual({ email: 'asha@example.com', code: '999999' })
  })
})

describe('the timers', () => {
  test('count down the code and the wait before a new one, then offer Resend', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    await toCodeStep(user)
    expect(screen.getByText('The code expires in 5:00.')).toBeTruthy()
    expect(screen.getByText('You can ask for a new code in 1:00.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Resend code' })).toBeNull()
    act(() => { vi.advanceTimersByTime(61_000) })
    expect(screen.getByText('The code expires in 3:59.')).toBeTruthy()
    const resend = await screen.findByRole('button', { name: 'Resend code' })
    await user.click(resend)
    await waitFor(() => expect(sent('/request')).toHaveLength(2))
    expect(await screen.findByText(/new code\. The earlier one no longer works/)).toBeTruthy()
    expect(screen.getByText('The code expires in 5:00.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Resend code' })).toBeNull() // the wait starts again
  })

  test('an expired code cannot be sent', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    await toCodeStep(user)
    await user.paste('123456')
    act(() => { vi.advanceTimersByTime(301_000) })
    expect(screen.getByText('This code has expired. Ask for a new one.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Verify code' }).disabled).toBe(true)
  })

  test('"Use a different email" goes back to the first step', async () => {
    const user = userEvent.setup()
    await toCodeStep(user)
    await user.click(screen.getByRole('button', { name: 'Use a different email' }))
    expect(await screen.findByLabelText('Email')).toBeTruthy()
  })
})

describe('the new password', () => {
  const toPasswordStep = async (user) => {
    await toCodeStep(user)
    await user.paste('123456')
    await user.click(screen.getByRole('button', { name: 'Verify code' }))
    await screen.findByText('Choose a new password')
  }

  test('shows and hides the password, rates it, and checks both boxes before sending', async () => {
    const user = userEvent.setup()
    await toPasswordStep(user)
    const first = screen.getByLabelText('New password')
    expect(first.type).toBe('password')
    await user.click(screen.getByRole('button', { name: 'Show new password' }))
    expect(first.type).toBe('text')
    await user.click(screen.getByRole('button', { name: 'Hide new password' }))
    expect(first.type).toBe('password')

    await user.type(first, 'short')
    expect(screen.getByText('Password strength: Too weak')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Change password' }))
    expect(screen.getByRole('alert').textContent).toMatch(/at least 12/)
    await user.clear(first)
    await user.type(first, 'Abcdefgh1jkl!mnopq')
    expect(screen.getByText('Password strength: Strong')).toBeTruthy()
    await user.type(screen.getByLabelText('Confirm new password'), 'something else entirely')
    await user.click(screen.getByRole('button', { name: 'Change password' }))
    expect(screen.getByRole('alert').textContent).toMatch(/do not match/)
    expect(sent('/confirm')).toHaveLength(0)
  })

  test('sends the token with the passwords, then offers to sign in', async () => {
    const user = userEvent.setup()
    await toPasswordStep(user)
    await user.type(screen.getByLabelText('New password'), 'a brand new passphrase 42')
    await user.type(screen.getByLabelText('Confirm new password'), 'a brand new passphrase 42')
    await user.click(screen.getByRole('button', { name: 'Change password' }))
    expect(await screen.findByText('Password changed')).toBeTruthy()
    expect(sent('/confirm')[0].body).toEqual({
      email: 'asha@example.com', reset_token: 'tok_' + 'a'.repeat(40),
      new_password: 'a brand new passphrase 42', confirm_password: 'a brand new passphrase 42',
    })
    expect(screen.getByRole('link', { name: 'Sign in' }).getAttribute('href')).toBe('/admin')
    expect(document.body.textContent).not.toContain('a brand new passphrase 42') // nothing is left in the page
  })

  test('a reset that ran out is explained and can be started again', async () => {
    const user = userEvent.setup()
    server.confirm = () => reply(400, { detail: 'This password reset is no longer valid. Please start again.' })
    await toPasswordStep(user)
    await user.type(screen.getByLabelText('New password'), 'a brand new passphrase 42')
    await user.type(screen.getByLabelText('Confirm new password'), 'a brand new passphrase 42')
    await user.click(screen.getByRole('button', { name: 'Change password' }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/no longer valid/)
    await user.click(screen.getByRole('button', { name: 'Start again' }))
    expect(await screen.findByLabelText('Email')).toBeTruthy()
  })
})
