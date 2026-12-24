// Small pure checks: ids, validation rules and colour contrast.
import { readFileSync } from 'node:fs'
import { displayId } from '../displayId.js'
import { imageProblem, validators } from '../validation.js'

// ---- audit issue 15: ids that differ only after 4 characters stay distinct ----

test('short ids use 8 characters of the real id', () => {
  expect(displayId('a1f3c9d24b6e4f0a9c1d2e3f4a5b6c7d')).toBe('CUST-A1F3C9D2')
  expect(displayId('a1f3aaaa')).not.toBe(displayId('a1f3bbbb'))
})

test('a chosen id is shown as typed, and only safe characters are accepted', () => {
  expect(displayId('EMP-007')).toBe('EMP-007')
  expect(validators.id('')).toBe('')
  expect(validators.id(' Emp_007-a ')).toBe('')
  for (const bad of ['a b', 'a/b', '..', 'x'.repeat(65)]) expect(validators.id(bad)).not.toBe('')
})

// ---- audit issue 11: the browser applies the same mobile rules as the server ----

test.each(['9876543210', '+91 98765-43210', '(080) 2345 6789', '(+91) 98765.43210'])(
  'accepts mobile %s', (value) => expect(validators.mobile(value)).toBe(''))

test.each(['call me 1234567', '1'.repeat(16), '123456', '+1 234 567 8901 234 56', '12+3456789'])(
  'rejects mobile %s', (value) => expect(validators.mobile(value)).not.toBe(''))

test('images are limited by type and size', () => {
  expect(imageProblem({ type: 'image/png', size: 1000 })).toBe('')
  expect(imageProblem({ type: 'text/plain', size: 10 })).toMatch('Unsupported type')
  expect(imageProblem({ type: 'image/png', size: 5 * 1024 * 1024 + 1 })).toMatch('exceeds 5 MB')
})

// ---- audit issue 16: white text must keep 4.5:1 on every button colour ----

const css = readFileSync('src/index.css', 'utf8')
const token = (name) => css.match(new RegExp(`${name}: (#[0-9a-f]{6});`))[1]

function contrastWithWhite(hex) {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05)
}

test.each(['--btn-start', '--btn-end', '--danger-start', '--danger-end', '--header-start', '--header-end'])(
  'white text on %s is readable', (name) => {
    expect(contrastWithWhite(token(name))).toBeGreaterThanOrEqual(4.5)
  })
