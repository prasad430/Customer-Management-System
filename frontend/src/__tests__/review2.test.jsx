// Regression tests for the second review pass: control characters in menu addresses, focus after a
// query-string or admin-section change, re-announced toasts, non-ASCII routes, the unsafe-link styling,
// email / message limits, unreadable API error details and the listener left on a caller's signal.
import { act, cleanup, render, renderHook, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import Root from '../Root.jsx'
import * as api from '../api.js'
import { Toast, useToast } from '../components/Toast.jsx'
import { validateInquiry } from '../inquiryValidation.js'
import * as menuValidation from '../menuValidation.js'
import { navigate } from '../router.jsx'
import { classifyUrl } from '../safeUrl.js'
import { readFileSync } from 'node:fs'
import { normalizeRoute, resolveRoute } from '../siteRoutes.js'
import { validators } from '../validation.js'

const TOKEN = 'good-token'
const reply = (status, body) => new Response(body === undefined ? null : JSON.stringify(body), { status })
const menu = (n, name, url, extra = {}) => ({
  menu_id: `m${n}`, tenant_id: 't', menu_name: name, menu_url: url, display_order: n, status: 'active',
  style: 'link', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', ...extra,
})
const go = (path) => window.history.pushState({}, '', path)

beforeEach(() => {
  sessionStorage.clear()
  window.scrollTo = () => {}
  go('/')
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('menu addresses with control characters', () => {
  test('tabs, new lines, spaces and scheme tricks are unsafe', () => {
    for (const bad of ['/\t/evil.com', '/\n/evil.com', '/\r/evil.com', ' javascript:x', 'JaVaScRiPt:x', 'java\tscript:x',
      '/ok path', '/a\u0000b', 'https://x.com/a b', ' /x']) {
      expect(classifyUrl(bad)).toBe('unsafe')
    }
  })

  test('normal routes and web addresses are still followed', () => {
    for (const ok of ['/', '/about-us', '/shimla?x=1#top', '/café', '/caf%C3%A9']) expect(classifyUrl(ok)).toBe('internal')
    for (const ok of ['https://partner.example.com/x?y=1', 'http://a.example']) expect(classifyUrl(ok)).toBe('external')
  })

  test('the admin form validator and the site agree on valid menu URLs', () => {
    const base = { menu_name: 'X', display_order: '', status: 'active', style: 'link', parent_menu_id: '' }
    expect(menuValidation.validateMenu({ ...base, menu_url: '/\t/evil.com' }).errors.menu_url).toBeTruthy()
    expect(menuValidation.validateMenu({ ...base, menu_url: '/about-us' }).errors.menu_url).toBeUndefined()
  })
})

describe('focus', () => {
  test('a change of the query string alone moves focus to the main region; the first visit does not', async () => {
    vi.stubGlobal('fetch', async () => reply(200, []))
    go('/request-a-quote')
    render(<Root />)
    const main = screen.getByRole('main')
    expect(document.activeElement).not.toBe(main)
    act(() => navigate('/request-a-quote?service=car'))
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('main')))
  })

  const adminFetch = async (url) => {
    const { pathname } = new URL(url)
    if (pathname === '/api/users') return reply(200, [])
    if (pathname === '/api/roles') return reply(200, [])
    return reply(200, [])
  }

  test('switching admin sections focuses the new section heading, but loading one does not', async () => {
    sessionStorage.setItem('ssHomeStayAdminSession', JSON.stringify({ access_token: TOKEN, username: 'owner', role: 'admin' }))
    vi.stubGlobal('fetch', adminFetch)
    const user = userEvent.setup()
    go('/admin')
    render(<Root />)
    const first = await screen.findByRole('heading', { name: 'Menu Management' })
    expect(document.activeElement).not.toBe(first)
    await user.click(screen.getByRole('link', { name: 'Users' }))
    const users = await screen.findByRole('heading', { name: 'User Management' })
    await waitFor(() => expect(document.activeElement).toBe(users))
    await user.click(screen.getByRole('link', { name: 'Enquiries' }))
    const enquiries = await screen.findByRole('heading', { name: 'Enquiries' })
    await waitFor(() => expect(document.activeElement).toBe(enquiries))
  })
})

describe('toasts are announced again', () => {
  test('a replacing toast is a new element, even with the same message', () => {
    const { result } = renderHook(() => useToast())
    act(() => result.current.notify('info', 'Saving…'))
    const firstId = result.current.toast.id
    act(() => result.current.notify('info', 'Saving…'))
    expect(result.current.toast.id).not.toBe(firstId)

    const { rerender } = render(<Toast toast={{ id: 1, type: 'info', message: 'Saving…' }} onClose={() => {}} />)
    const before = screen.getByRole('status')
    rerender(<Toast toast={{ id: 2, type: 'info', message: 'Saving…' }} onClose={() => {}} />)
    expect(screen.getByRole('status')).not.toBe(before)
    rerender(<Toast toast={{ id: 3, type: 'error', message: 'Saving…' }} onClose={() => {}} />)
    expect(screen.getByRole('alert')).toBeTruthy()
  })
})

describe('dead code is gone', () => {
  test('api.logout and the menuValidation re-export no longer exist', () => {
    expect(api.logout).toBeUndefined()
    expect(menuValidation.isInternalUrl).toBeUndefined()
    expect(typeof api.endSession).toBe('function')
  })
})

describe('non-ASCII routes', () => {
  test('"/café" in a menu matches the address bar\'s "/caf%C3%A9"', () => {
    expect(normalizeRoute('/café')).toBe(normalizeRoute('/caf%C3%A9'))
    const menus = [menu(1, 'Café', '/café')]
    expect(resolveRoute('/caf%C3%A9', menus).page).toBe('destination')
    expect(resolveRoute('/café', menus).page).toBe('destination')
  })

  test('a malformed percent sequence does not throw', () => {
    expect(normalizeRoute('/bad%E0%A4%A/')).toBe('/bad%e0%a4%a')
    expect(resolveRoute('/bad%E0%A4%A', []).page).toBe('notfound')
  })

  test('the page for a non-ASCII menu opens from the browser address', async () => {
    vi.stubGlobal('fetch', async () => reply(200, [menu(1, 'Café', '/café')]))
    go('/caf%C3%A9')
    render(<Root />)
    expect(await screen.findByRole('heading', { name: 'Café' })).toBeTruthy()
  })
})

describe('the unsafe-address fallback is styled like the nav text', () => {
  test('site.css has a .site-link-text rule', () => {
    const siteCss = readFileSync('src/site.css', 'utf8') // vitest runs from the frontend folder
    expect(siteCss).toMatch(/\.site-link-text\s*\{[^}]*padding/)
    expect(siteCss).not.toMatch(/\.site-link-text[^{]*\{[^}]*underline/)
  })
})

describe('email and message limits', () => {
  test('a customer email is at most 200 characters, like the server', () => {
    const long = `${'a'.repeat(190)}@example.com`
    expect(validators.email(long)).toBe('Email must be at most 200 characters.')
    expect(validators.email(`${'a'.repeat(150)}@example.com`)).toBe('')
  })

  test('the enquiry message has no HTML length cap; the code-point rule is the only one', async () => {
    vi.stubGlobal('fetch', async () => reply(200, []))
    go('/book-now')
    render(<Root />)
    const box = await screen.findByLabelText(/Anything we should know/)
    expect(box.hasAttribute('maxlength')).toBe(false)
    const base = { name: 'A', email: 'a@b.co', phone: '1234567', destination: 'X', check_in: '2999-01-01', check_out: '2999-01-03' }
    // 1000 emoji are 2000 UTF-16 units but 1000 characters: allowed; 1001 is not
    expect(validateInquiry('booking', { ...base, message: '😀'.repeat(1000) }, '2026-01-01').errors.message).toBeUndefined()
    expect(validateInquiry('booking', { ...base, message: '😀'.repeat(1001) }, '2026-01-01').errors.message)
      .toBe('Use 1000 characters or fewer.')
  })
})

describe('API error details', () => {
  const failWith = async (detail) => {
    vi.stubGlobal('fetch', async () => reply(422, { detail }))
    return api.getPublicMenus().then(() => null, (e) => e.message)
  }

  test('an empty detail list gives the fallback', async () => {
    expect(await failWith([])).toBe('Request failed (422)')
  })

  test('an object detail never shows [object Object]', async () => {
    expect(await failWith({ message: 'Too many tries' })).toBe('Too many tries')
    expect(await failWith({ msg: 'Nope' })).toBe('Nope')
    expect(await failWith({ code: 5 })).toBe('Request failed (422)')
    expect(await failWith({ message: 42 })).toBe('Request failed (422)')
  })

  test('text and field-error details still read as before', async () => {
    expect(await failWith('Plain text')).toBe('Plain text')
    expect(await failWith([{ loc: ['body', 'check_in'], msg: 'Value error, bad date' }])).toBe('Check in: bad date')
  })
})

describe('a caller\'s abort signal', () => {
  test('its listener is removed once the request finishes', async () => {
    vi.stubGlobal('fetch', async () => reply(200, []))
    const controller = new AbortController()
    const added = vi.spyOn(controller.signal, 'addEventListener')
    const removed = vi.spyOn(controller.signal, 'removeEventListener')
    await api.getPublicMenus({ signal: controller.signal })
    expect(added).toHaveBeenCalledWith('abort', expect.any(Function), { once: true })
    const relay = added.mock.calls[0][1]
    expect(removed).toHaveBeenCalledWith('abort', relay)
  })

  test('the listener is removed after a failed request too, and aborting still cancels', async () => {
    const controller = new AbortController()
    const removed = vi.spyOn(controller.signal, 'removeEventListener')
    vi.stubGlobal('fetch', async () => { throw new TypeError('down') })
    await expect(api.getPublicMenus({ signal: controller.signal })).rejects.toThrow('Cannot reach the server')
    expect(removed).toHaveBeenCalledTimes(1)

    const c2 = new AbortController()
    vi.stubGlobal('fetch', (url, { signal }) => new Promise((_, reject) => {
      signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })))
    }))
    const pending = api.getPublicMenus({ signal: c2.signal })
    c2.abort()
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  })
})
