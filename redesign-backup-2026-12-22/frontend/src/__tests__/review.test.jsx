// Regression tests for the whole-project code review: unsafe menu addresses, focus after navigation,
// persistent error toasts, form focus and alerts, overlapping refreshes, the API client's timeout and
// error messages, validation parity with the server, route case, history, sign-out and 404 handling.
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from '../App.jsx'
import Root from '../Root.jsx'
import * as api from '../api.js'
import { Toast, useToast } from '../components/Toast.jsx'
import { BURST_MS, REFRESH_MS } from '../components/site/useMenus.js'
import { validateInquiry } from '../inquiryValidation.js'
import { validateMenu } from '../menuValidation.js'
import { validateRegister } from '../registerValidation.js'
import { navigate } from '../router.jsx'
import { classifyUrl, isInternalUrl } from '../safeUrl.js'
import { charCount, hasControlChars, isPrintable } from '../textRules.js'
import { validators } from '../validation.js'
import { useLatest } from '../useLatest.js'

const TOKEN = 'good-token'
const reply = (status, body) => new Response(body === undefined ? null : JSON.stringify(body), { status })
const menu = (n, name, url, extra = {}) => ({
  menu_id: `m${n}`, tenant_id: 't', menu_name: name, menu_url: url, display_order: n, status: 'active',
  style: 'link', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', ...extra,
})
const nav = () => screen.getByRole('navigation', { name: 'Main' })
const inNav = (name) => within(nav()).findByRole('link', { name })
const go = (path) => window.history.pushState({}, '', path)
const signedIn = () => sessionStorage.setItem('ssHomeStayAdminSession', JSON.stringify({ access_token: TOKEN, username: 'owner', role: 'admin' }))

beforeEach(() => {
  sessionStorage.clear()
  window.scrollTo = () => {}
  go('/')
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  delete document.hidden // back to the prototype's value
})

// ------------------------------------------------------------------ M7: unsafe menu addresses

const HOSTILE = ['javascript:alert(1)', '//evil.com', '/\\evil.com', 'data:text/html,<b>x</b>', 'vbscript:x', ' /x', '']

describe('menu addresses', () => {
  test('classifyUrl: only /route and http(s) addresses are ever followed', () => {
    expect(classifyUrl('/')).toBe('internal')
    expect(classifyUrl('/about-us')).toBe('internal')
    expect(classifyUrl('https://partner.example.com/x')).toBe('external')
    expect(classifyUrl('http://partner.example.com')).toBe('external')
    for (const bad of HOSTILE) expect(classifyUrl(bad)).toBe('unsafe')
    for (const bad of [null, undefined, 42, {}]) expect(classifyUrl(bad)).toBe('unsafe')
    expect(isInternalUrl('//evil.com')).toBe(false)
  })

  test('a hostile address from the server is shown as text, never as a link', async () => {
    const menus = [menu(1, 'Good', '/about-us'), menu(2, 'Partner', 'https://partner.example.com', { style: 'primary' })]
    HOSTILE.slice(0, 5).forEach((url, i) => menus.push(menu(10 + i, `Bad${i}`, url, { style: i % 2 ? 'primary' : 'link' })))
    vi.stubGlobal('fetch', async () => reply(200, menus))
    render(<Root />)
    await inNav('Good')

    for (let i = 0; i < 5; i += 1) {
      const name = screen.getAllByText(`Bad${i}`)
      expect(name.length).toBeGreaterThan(0)
      for (const el of name) expect(el.closest('a')).toBeNull()
    }
    const hrefs = [...document.querySelectorAll('a[href]')].map((a) => a.getAttribute('href'))
    expect(hrefs.some((h) => /evil|javascript|data:|vbscript/i.test(h))).toBe(false)
    expect(screen.getAllByRole('link', { name: 'Partner' })[0].getAttribute('href')).toBe('https://partner.example.com')
  })

  test('the home search only ever goes to the booking page, whatever a menu says', async () => {
    const assign = vi.fn()
    const original = window.location
    Object.defineProperty(window, 'location', { configurable: true, value: { ...original, assign, pathname: '/', search: '', hash: '' } })
    try {
      vi.stubGlobal('fetch', async () => reply(200, [menu(1, 'Evilplace', '//evil.com'), menu(2, 'Jsplace', 'javascript:alert(1)')]))
      render(<Root />)
      await screen.findAllByText('Evilplace')
      const search = screen.getByRole('search', { name: 'Find a stay' })
      // there is no free text to search with: the place is chosen from the destinations the site has pages for
      expect(within(search).queryByRole('searchbox')).toBeNull()
      expect(within(search).queryByRole('textbox')).toBeNull()
      expect(assign).not.toHaveBeenCalled()
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: original })
    }
  })

  test('a hostile address does not make a page: it is "not found"', async () => {
    vi.stubGlobal('fetch', async () => reply(200, [menu(1, 'Evil', '//evil.com')]))
    go('/evil.com')
    render(<Root />)
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeTruthy()
  })

  test('the admin form refuses //host and /\\host', () => {
    const base = { menu_name: 'x', display_order: '', status: 'active', style: 'link', parent_menu_id: '' }
    for (const url of ['//evil.com', '/\\evil.com', 'javascript:alert(1)', 'data:x']) {
      expect(validateMenu({ ...base, menu_url: url }).errors.menu_url).toBeTruthy()
    }
    expect(validateMenu({ ...base, menu_url: '/ok' }).errors.menu_url).toBeUndefined()
  })
})

// ------------------------------------------------------------------ M8: focus follows the page

describe('focus after navigation', () => {
  test('following a link moves focus to the main region; the first visit does not', async () => {
    vi.stubGlobal('fetch', async () => reply(200, [menu(1, 'About Us', '/about-us'), menu(2, 'Shimla', '/shimla')]))
    const user = userEvent.setup()
    render(<Root />)
    const link = await inNav('Shimla')
    expect(document.activeElement).not.toBe(screen.getByRole('main'))
    await user.click(link)
    await waitFor(() => expect(window.location.pathname).toBe('/locations/shimla')) // the proper address of the page
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('main')))
    expect(screen.getByRole('main').getAttribute('tabindex')).toBe('-1')
  })
})

// ------------------------------------------------------------------ M9: toasts, alerts, form focus

function ToastHarness() {
  const { toast, notify, clear } = useToast()
  return (
    <>
      <button onClick={() => notify('error', 'It broke')}>fail</button>
      <button onClick={() => notify('success', 'It worked')}>win</button>
      <button onClick={() => notify('info', 'Working')}>info</button>
      <Toast toast={toast} onClose={clear} />
    </>
  )
}

describe('toasts', () => {
  test('an error stays until dismissed; success and info go away by themselves', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    render(<ToastHarness />)
    fireEvent.click(screen.getByText('win'))
    expect(screen.getByText('It worked')).toBeTruthy()
    await act(() => vi.advanceTimersByTimeAsync(4100))
    expect(screen.queryByText('It worked')).toBeNull()

    fireEvent.click(screen.getByText('info'))
    await act(() => vi.advanceTimersByTimeAsync(4100))
    expect(screen.queryByText('Working')).toBeNull()

    fireEvent.click(screen.getByText('fail'))
    await act(() => vi.advanceTimersByTimeAsync(60000))
    expect(screen.getByRole('alert').textContent).toContain('It broke')
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(screen.queryByText('It broke')).toBeNull()
  })

  test('a newer success replaces an error and then fades', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    render(<ToastHarness />)
    fireEvent.click(screen.getByText('fail'))
    fireEvent.click(screen.getByText('win'))
    expect(screen.queryByText('It broke')).toBeNull()
    await act(() => vi.advanceTimersByTimeAsync(4100))
    expect(screen.queryByText('It worked')).toBeNull()
  })
})

describe('customer form', () => {
  const people = [{ id: 'a'.repeat(32), name: 'Alice', email: 'a@example.com', mobile: '9876543210', image_key: null, image_url: null }]
  beforeEach(() => {
    vi.stubGlobal('fetch', async () => reply(200, { customers: people, next_token: null }))
    URL.createObjectURL = () => 'blob:x'
    URL.revokeObjectURL = () => {}
  })

  test('field errors are announced and focus lands on the first invalid field', async () => {
    const user = userEvent.setup()
    render(<App />)
    await screen.findByText('Alice', { selector: 'td' })
    await user.click(screen.getByRole('button', { name: 'Add Customer' }))
    expect(screen.getAllByRole('alert').length).toBe(3) // name, email, mobile
    expect(document.activeElement).toBe(screen.getByLabelText('Customer Name'))

    await user.type(screen.getByLabelText('Customer Name'), 'Carol')
    await user.click(screen.getByRole('button', { name: 'Add Customer' }))
    expect(document.activeElement).toBe(screen.getByLabelText('Email'))

    await user.type(screen.getByLabelText('Email'), 'carol@example.com')
    await user.click(screen.getByRole('button', { name: 'Add Customer' }))
    expect(document.activeElement).toBe(screen.getByLabelText('Mobile'))
  })

  test('a bad custom ID is the first thing focused', async () => {
    const user = userEvent.setup()
    render(<App />)
    await screen.findByText('Alice', { selector: 'td' })
    await user.type(screen.getByLabelText('ID'), 'no spaces!')
    await user.click(screen.getByRole('button', { name: 'Add Customer' }))
    expect(document.activeElement).toBe(screen.getByLabelText('ID'))
    expect(screen.getByLabelText('ID').getAttribute('aria-invalid')).toBe('true')
  })

  test('the heading says Edit Customer while editing and Add Customer otherwise', async () => {
    const user = userEvent.setup()
    render(<App />)
    await screen.findByText('Alice', { selector: 'td' })
    expect(screen.getByRole('heading', { name: 'Add Customer' })).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Edit' }))
    expect(screen.getByRole('heading', { name: 'Edit Customer' })).toBeTruthy()
    await user.click(screen.getByRole('button', { name: /Cancel editing/ }))
    expect(screen.getByRole('heading', { name: 'Add Customer' })).toBeTruthy()
  })
})

// ------------------------------------------------------------------ M10: overlapping refreshes

describe('useLatest', () => {
  test('only the newest call is current, and nothing is current after unmount', () => {
    const { result, unmount } = renderHook(() => useLatest())
    const first = result.current()
    const second = result.current()
    expect(first()).toBe(false)
    expect(second()).toBe(true)
    unmount()
    expect(second()).toBe(false)
  })
})

describe('the website menu refresh', () => {
  let pending
  const answer = (index, menus) => act(async () => { pending[index].resolve(reply(200, menus)) })
  beforeEach(() => {
    pending = []
    // only the menu requests are held and counted here: the page's content is asked for separately
    vi.stubGlobal('fetch', (url) => String(url).includes('/api/content')
      ? Promise.resolve(reply(200, []))
      : new Promise((resolve) => { pending.push({ url, resolve }) }))
    vi.useFakeTimers({ shouldAdvanceTime: true })
  })

  test('a slow older answer cannot overwrite a newer one', async () => {
    render(<Root />)
    await answer(0, [menu(1, 'First', '/first')])
    await inNav('First')

    await act(() => vi.advanceTimersByTimeAsync(REFRESH_MS + 50)) // request 1
    await act(() => vi.advanceTimersByTimeAsync(REFRESH_MS)) // request 2
    expect(pending.length).toBe(3)

    await answer(2, [menu(2, 'Newest', '/newest')])
    await inNav('Newest')
    await answer(1, [menu(3, 'Stale', '/stale')]) // arrives last but was asked first
    expect(within(nav()).queryByRole('link', { name: 'Stale' })).toBeNull()
    expect(within(nav()).getByRole('link', { name: 'Newest' })).toBeTruthy()
  })

  test('no timed refresh fires while the tab is hidden', async () => {
    render(<Root />)
    await answer(0, [menu(1, 'First', '/first')])
    await inNav('First')
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })
    await act(() => vi.advanceTimersByTimeAsync(REFRESH_MS * 4))
    expect(pending.length).toBe(1)
    delete document.hidden
    await act(() => vi.advanceTimersByTimeAsync(REFRESH_MS))
    expect(pending.length).toBe(2)
  })

  test('focus and visibilitychange together make one request', async () => {
    render(<Root />)
    await answer(0, [menu(1, 'First', '/first')])
    await inNav('First')
    await act(() => vi.advanceTimersByTimeAsync(BURST_MS + 500))
    act(() => {
      window.dispatchEvent(new Event('focus'))
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(pending.length).toBe(2)
  })

  test('a focus right after loading does not repeat the request', async () => {
    render(<Root />)
    act(() => { window.dispatchEvent(new Event('focus')) })
    expect(pending.length).toBe(1)
  })
})

describe('the admin lists use only the newest answer', () => {
  test('the enquiry list shows the answer to its newest load after a change', async () => {
    signedIn()
    go('/admin/enquiries')
    const pending = []
    vi.stubGlobal('fetch', (url) => new Promise((resolve) => { pending.push(resolve) }))
    const inquiry = (n, name) => ({
      inquiry_id: `q${n}`, tenant_id: 't', kind: 'booking', name, email: 'g@example.com', phone: '9990364345',
      destination: 'Shimla', service: 'stay', check_in: '2030-01-10', check_out: '2030-01-12', guests: 2,
      message: null, status: 'new', created_at: '2026-05-01T10:00:00Z', updated_at: '2026-05-01T10:00:00Z',
    })
    render(<Root />)
    await waitFor(() => expect(pending.length).toBe(1))
    await act(async () => pending[0](reply(200, [inquiry(1, 'Old Guest')])))
    await screen.findByText('Old Guest')
    // a Retry-style second load: the first one in flight is overtaken
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Mark handled: Old Guest' }))
    expect(pending.length).toBe(2) // the status change
    await act(async () => pending[1](reply(200, {})))
    await waitFor(() => expect(pending.length).toBe(3)) // its reload
    // meanwhile another reload would be asked for; emulate by answering out of order
    await act(async () => pending[2](reply(200, [inquiry(2, 'New Guest')])))
    await screen.findByText('New Guest')
    expect(screen.queryByText('Old Guest')).toBeNull()
  })
})

// ------------------------------------------------------------------ M11: the API client

describe('api client', () => {
  test('a call that never answers ends with a readable timeout message', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('fetch', (url, options) => new Promise((resolve, reject) => {
      options.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
    }))
    const outcome = api.getPublicMenus().then(() => null, (e) => e)
    await vi.advanceTimersByTimeAsync(api.TIMEOUT_MS)
    const err = await outcome
    expect(err.message).toBe('The server took too long to answer. Please try again.')
  })

  test('an upload is given longer than a normal call', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('fetch', (url, options) => new Promise((resolve, reject) => {
      options.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
    }))
    let result = 'pending'
    const outcome = api.addCustomer({ name: 'A', email: 'a@b.co', mobile: '9999999999' }, null)
      .then(() => null, (e) => { result = e; return e })
    await vi.advanceTimersByTimeAsync(api.TIMEOUT_MS + 1000)
    expect(result).toBe('pending')
    await vi.advanceTimersByTimeAsync(api.UPLOAD_TIMEOUT_MS)
    expect((await outcome).message).toMatch(/too long/)
  })

  test('a reply in time clears the timer and a down server still says so', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('fetch', async () => reply(200, [{ ok: 1 }]))
    expect(await api.getPublicMenus()).toEqual([{ ok: 1 }])
    expect(vi.getTimerCount()).toBe(0)
    vi.stubGlobal('fetch', async () => { throw new TypeError('network down') })
    await expect(api.getPublicMenus()).rejects.toThrow('Cannot reach the server')
  })

  test('a 422 names the field and drops the "Value error, " prefix', async () => {
    vi.stubGlobal('fetch', async () => reply(422, {
      detail: [
        { loc: ['body', 'check_in'], msg: 'Value error, Check-out must be after check-in.', type: 'value_error' },
        { loc: ['body', 'name'], msg: 'Value error, Name must be 100 characters or fewer.', type: 'value_error' },
        { loc: ['body', 'phone'], msg: 'Field required', type: 'missing' },
        { loc: ['body'], msg: 'Value error, Choose dates within the next two years.', type: 'value_error' },
      ],
    }))
    const err = await api.sendInquiry({}).then(() => null, (e) => e)
    expect(err.status).toBe(422)
    expect(err.message).toBe([
      'Check in: Check-out must be after check-in.',
      'Name must be 100 characters or fewer.',
      'Phone: Field required',
      'Choose dates within the next two years.',
    ].join('; '))
  })

  test('other error bodies keep their message and status', async () => {
    vi.stubGlobal('fetch', async () => reply(409, { detail: "Customer 'x' already exists." }))
    const err = await api.sendInquiry({}).then(() => null, (e) => e)
    expect([err.status, err.message]).toEqual([409, "Customer 'x' already exists."])
    vi.stubGlobal('fetch', async () => new Response('<html>oops</html>', { status: 502 }))
    const bad = await api.sendInquiry({}).then(() => null, (e) => e)
    expect([bad.status, bad.message]).toEqual([502, 'Request failed (502)'])
  })

  test('a 200 that is not JSON is a readable error, not a SyntaxError', async () => {
    vi.stubGlobal('fetch', async () => new Response('<html>proxy page</html>', { status: 200 }))
    const err = await api.getPublicMenus().then(() => null, (e) => e)
    expect(err).toBeInstanceOf(Error)
    expect(err).not.toBeInstanceOf(SyntaxError)
    expect(err.message).toBe('The server sent a reply that could not be read. Please try again.')
  })

  test('a 204 is still null', async () => {
    vi.stubGlobal('fetch', async () => reply(204))
    expect(await api.sendInquiry({})).toBeNull()
  })
})

// ------------------------------------------------------------------ validation parity with the server

describe('validation parity', () => {
  test('character counting uses code points like Python', () => {
    expect(charCount('a😀')).toBe(2)
    expect('a😀'.length).toBe(3)
    expect(charCount('😀'.repeat(60))).toBe(60)
  })
  test('isPrintable follows str.isprintable()', () => {
    expect(isPrintable('Shimla Trip 2')).toBe(true)
    expect(isPrintable('Café ✓')).toBe(true)
    for (const bad of ['a\u0007b', 'a​b', 'a b', 'a b', 'ab', 'à͸']) {
      expect(isPrintable(bad)).toBe(false)
    }
  })
  test('hasControlChars allows a new line and a tab only', () => {
    expect(hasControlChars('a\nb\tc')).toBe(false)
    expect(hasControlChars('a\u0000b')).toBe(true)
    expect(hasControlChars('a\u001fb')).toBe(true)
    expect(hasControlChars('a\u000bb')).toBe(true)
  })

  const menuBase = { menu_url: '/x', display_order: '', status: 'active', style: 'link', parent_menu_id: '' }
  test('menu names must be printable and are limited in code points', () => {
    expect(validateMenu({ ...menuBase, menu_name: 'Bad\u0007name' }).errors.menu_name).toBe('Use printable characters only.')
    expect(validateMenu({ ...menuBase, menu_name: 'Zero​width' }).errors.menu_name).toBeTruthy()
    expect(validateMenu({ ...menuBase, menu_name: '😀'.repeat(60) }).errors.menu_name).toBeUndefined()
    expect(validateMenu({ ...menuBase, menu_name: '😀'.repeat(61) }).errors.menu_name).toBeTruthy()
    expect(validateMenu({ ...menuBase, menu_name: 'Shimla  Trip' }).data.menu_name).toBe('Shimla Trip')
  })

  const booking = { name: 'Asha', email: 'a@b.co', phone: '+91 99903 64345', destination: 'Shimla',
    check_in: '2030-05-01', check_out: '2030-05-04', guests: '', message: '', website: '' }
  test('enquiries refuse control characters in the name, destination and message', () => {
    for (const field of ['name', 'destination', 'message']) {
      expect(validateInquiry('booking', { ...booking, [field]: `x\u0000y` }, '2030-01-01').errors[field]).toBeTruthy()
    }
    const ok = validateInquiry('booking', { ...booking, message: 'line one\nline\ttwo' }, '2030-01-01')
    expect(ok.errors).toEqual({})
  })
  test('enquiry limits count code points', () => {
    expect(validateInquiry('booking', { ...booking, name: '😀'.repeat(100) }, '2030-01-01').errors.name).toBeUndefined()
    expect(validateInquiry('booking', { ...booking, name: '😀'.repeat(101) }, '2030-01-01').errors.name).toBeTruthy()
    expect(validateInquiry('booking', { ...booking, destination: '😀'.repeat(100) }, '2030-01-01').errors.destination).toBeUndefined()
    expect(validateInquiry('booking', { ...booking, message: '😀'.repeat(1000) }, '2030-01-01').errors.message).toBeUndefined()
    expect(validateInquiry('booking', { ...booking, message: '😀'.repeat(1001) }, '2030-01-01').errors.message).toBeTruthy()
    const quote = { ...booking, service: 'car', message: '😀😀😀😀' } // 4 characters, 8 UTF-16 units
    expect(validateInquiry('quote', quote, '2030-01-01').errors.message).toBe('Tell us a little about what you need.')
  })
  test('register limits count code points', () => {
    const base = { username: 'asha', email: 'asha@example.com', password: 'a-long-enough-pass', confirm: 'a-long-enough-pass' }
    expect(validateRegister(base).errors).toEqual({})
    const emoji = '😀🎉🚀🌈😀🎉🚀🌈😀🎉🚀' // 11 characters, 22 UTF-16 units: too short for the server
    expect(validateRegister({ ...base, password: emoji, confirm: emoji }).errors.password).toMatch(/at least 12/)
    const long = '😀🎉🚀🌈'.repeat(32) // 128 characters, 256 units: allowed by the server
    expect(validateRegister({ ...base, password: long, confirm: long }).errors.password).toBeUndefined()
  })
  test('customer name limit counts code points', () => {
    expect(validators.name('😀'.repeat(200))).toBe('')
    expect(validators.name('😀'.repeat(201))).toBeTruthy()
  })
})

// ------------------------------------------------------------------ small fixes

describe('titles', () => {
  test('the title is not doubled while loading, unavailable or on the home page', async () => {
    vi.stubGlobal('fetch', () => new Promise(() => {}))
    const view = render(<Root />)
    expect(document.title).toBe('SS Home Stay')
    view.unmount()
    vi.stubGlobal('fetch', async () => { throw new TypeError('down') })
    go('/shimla')
    render(<Root />)
    await screen.findByText('We cannot load this page right now')
    expect(document.title).toBe('SS Home Stay')
  })
  test('a missing page keeps its own title', async () => {
    vi.stubGlobal('fetch', async () => reply(200, []))
    go('/nowhere')
    render(<Root />)
    await screen.findByRole('heading', { name: 'Page not found' })
    expect(document.title).toBe('Page not found · SS Home Stay')
  })
})

describe('routing', () => {
  test('private routes ignore capitals like the site routes do', () => {
    for (const path of ['/Admin', '/ADMIN/Users', '/Admin/Enquiries', '/Customers']) {
      go(path)
      vi.stubGlobal('fetch', async () => reply(200, []))
      const view = render(<Root />)
      expect(screen.getByRole('heading', { name: 'Admin Dashboard' })).toBeTruthy()
      expect(screen.queryByRole('heading', { name: 'Page not found' })).toBeNull()
      view.unmount()
    }
  })

  test('navigating to the address already shown adds no history entry', () => {
    go('/shimla')
    const before = window.history.length
    navigate('/shimla')
    expect(window.history.length).toBe(before)
    navigate('/delhi')
    expect(window.history.length).toBe(before + 1)
    expect(window.location.pathname).toBe('/delhi')
  })
})

describe('sign out', () => {
  const calls = []
  beforeEach(() => {
    calls.length = 0
    vi.stubGlobal('fetch', async (url, options = {}) => {
      calls.push(`${options.method || 'GET'} ${new URL(url).pathname} ${options.headers?.Authorization ?? ''}`)
      return new URL(url).pathname === '/api/auth/logout' ? reply(204) : reply(401, { detail: 'Your session has expired.' })
    })
  })

  test('endSession clears the session and revokes the token once', async () => {
    signedIn()
    api.endSession()
    expect(sessionStorage.getItem('ssHomeStayAdminSession')).toBeNull()
    await waitFor(() => expect(calls).toEqual([`POST /api/auth/logout Bearer ${TOKEN}`]))
    api.endSession() // already signed out: nothing more is sent
    await Promise.resolve()
    expect(calls.length).toBe(1)
  })

  test('after a 401 ended the session, signing out does not call the server again', async () => {
    signedIn()
    await expect(api.getInquiries()).rejects.toMatchObject({ status: 401 })
    expect(sessionStorage.getItem('ssHomeStayAdminSession')).toBeNull()
    calls.length = 0
    api.endSession()
    await Promise.resolve()
    expect(calls).toEqual([])
  })

  test('the Sign out button on the account page uses the same path', async () => {
    signedIn()
    go('/account')
    vi.stubGlobal('fetch', async (url, options = {}) => {
      const pathname = new URL(url).pathname
      calls.push(`${options.method || 'GET'} ${pathname}`)
      if (pathname === '/api/auth/me') return reply(200, { name: 'Owner', username: 'owner', email: 'o@example.com', roles: ['admin'], role: 'admin' })
      return pathname === '/api/auth/logout' ? reply(204) : reply(200, [])
    })
    const user = userEvent.setup()
    render(<Root />)
    await user.click(await screen.findByRole('button', { name: 'Sign out' }))
    expect(await screen.findByText('You are not signed in.')).toBeTruthy()
    await waitFor(() => expect(calls.filter((c) => c === 'POST /api/auth/logout').length).toBe(1))
  })
})

describe('admin dialogs', () => {
  const inquiry = (n) => ({
    inquiry_id: `q${n}`, tenant_id: 't', kind: 'booking', name: `Guest ${n}`, email: 'g@example.com', phone: '9990364345',
    destination: 'Shimla', service: 'stay', check_in: '2030-01-10', check_out: '2030-01-12', guests: 2,
    message: null, status: 'new', created_at: '2026-05-01T10:00:00Z', updated_at: '2026-05-01T10:00:00Z',
  })
  let list
  let deleteReply
  beforeEach(() => {
    signedIn()
    go('/admin/enquiries')
    list = [inquiry(1), inquiry(2)]
    deleteReply = null
    vi.stubGlobal('fetch', async (url, options = {}) => {
      const { pathname } = new URL(url)
      if (options.method === 'DELETE') {
        if (deleteReply) return deleteReply()
        list = list.filter((i) => !pathname.endsWith(i.inquiry_id))
        return reply(204)
      }
      return reply(200, list)
    })
  })

  const openDelete = async (user, name) => {
    render(<Root />)
    await screen.findByText(name, { selector: 'td' })
    await user.click(screen.getByRole('button', { name: `Delete the enquiry from ${name}` }))
    return screen.getByRole('alertdialog')
  }

  test('a 404 closes the delete dialog whatever the wording of the message', async () => {
    const user = userEvent.setup()
    deleteReply = () => reply(404, { detail: 'Gone already.' })
    const dialog = await openDelete(user, 'Guest 1')
    await user.click(within(dialog).getByRole('button', { name: 'Delete enquiry' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
  })

  test('another failure keeps the dialog open', async () => {
    const user = userEvent.setup()
    deleteReply = () => reply(502, { detail: 'AWS is busy.' })
    const dialog = await openDelete(user, 'Guest 1')
    await user.click(within(dialog).getByRole('button', { name: 'Delete enquiry' }))
    await screen.findByText('AWS is busy.')
    expect(screen.getByRole('alertdialog')).toBeTruthy()
  })

  test('after a delete, focus goes to the list heading instead of the page body', async () => {
    const user = userEvent.setup()
    const dialog = await openDelete(user, 'Guest 1')
    await user.click(within(dialog).getByRole('button', { name: 'Delete enquiry' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Enquiries' })))
    expect(screen.queryByText('Guest 1', { selector: 'td' })).toBeNull()
  })
})
