// Regression tests from the third review: customer thumbnails are only linked when the address is a
// web address, /customers treats a 403 like a 401, and a menu address holds only printable characters.
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import App from '../App.jsx'
import CustomerRow from '../components/CustomerRow.jsx'
import { validateMenu } from '../menuValidation.js'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const customer = (image_url) => ({
  id: 'a1b2c3d4'.padEnd(32, '0'), name: 'Alice', email: 'alice@example.com', mobile: '9876543210',
  image_key: image_url ? 'customers/x.png' : null, image_url,
})

function renderRow(image_url) {
  return render(<table><tbody><CustomerRow customer={customer(image_url)} number={1} onEdit={() => {}} onDelete={() => {}} /></tbody></table>)
}

describe('customer thumbnails', () => {
  it('link and show an https address (what the server sends for the private bucket)', () => {
    const { container } = renderRow('https://bucket.s3.ap-south-1.amazonaws.com/customers/x.png?X-Amz-Signature=abc')
    expect(container.querySelector('a.thumb-link').getAttribute('href')).toMatch(/^https:\/\/bucket\./)
    expect(container.querySelector('img.thumb')).not.toBeNull()
  })

  it.each([
    'javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,<script>alert(1)</script>', '//evil.example/x.png',
    '/relative.png', 'https://ok.example/a b.png', 'https://ok.example/\t.png', '',
  ])('never link or load %j', (bad) => {
    const { container } = renderRow(bad)
    expect(container.querySelector('a.thumb-link')).toBeNull()
    expect(container.querySelector('img.thumb')).toBeNull()
    expect(container.querySelector('.no-image')).not.toBeNull()
  })

  it('shows no image for a customer without one', () => {
    const { container } = renderRow(null)
    expect(container.querySelector('.no-image')).not.toBeNull()
  })
})

describe('the customer manager and a refused sign-in', () => {
  const stubServer = (status, detail) => vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ detail }), { status }))

  it.each([401, 403])('hands a %i to onUnauthorized instead of showing a list error', async (status) => {
    stubServer(status, 'Only administrators can do this.')
    const onUnauthorized = vi.fn()
    render(<App onUnauthorized={onUnauthorized} />)
    await waitFor(() => expect(onUnauthorized).toHaveBeenCalledWith('Only administrators can do this.'))
    expect(screen.queryByText(/Only administrators can do this/)).toBeNull()
  })

  it('still shows other failures as a list error', async () => {
    stubServer(502, 'AWS is down')
    const onUnauthorized = vi.fn()
    render(<App onUnauthorized={onUnauthorized} />)
    expect(await screen.findByText(/AWS is down/)).toBeTruthy()
    expect(onUnauthorized).not.toHaveBeenCalled()
  })
})

describe('menu address characters', () => {
  const form = (menu_url) => ({ menu_name: 'About', menu_url, display_order: '', status: 'active', style: 'link', parent_menu_id: '' })

  it.each(['/abc\u200bdef', '/ab\u202ecd', 'https://example.com/\u200b', '/a\u0007b', '/a\u00a0b'])('refuses %j', (url) => {
    expect(validateMenu(form(url)).errors.menu_url).toBeTruthy()
  })

  it.each(['/about-us', '/caf\u00e9', 'https://example.com/a?b=1'])('still accepts %j', (url) => {
    expect(validateMenu(form(url)).errors.menu_url).toBeUndefined()
  })
})
