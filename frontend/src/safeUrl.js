// How the website treats the address of a menu. Only two kinds are ever followed:
//   'internal'  a route of this site: "/" and then no second "/" or "\" ("//evil.com", "/\evil.com" are not routes)
//   'external'  a full http:// or https:// address
// Anything else ("javascript:", "data:", "//host", empty, not text ...) is 'unsafe': the menu is shown as
// plain text and is never linked to or navigated to, whatever the database holds.
// An address containing a space, a tab, a new line or any other control character is unsafe too: browsers
// silently drop tabs and new lines inside a URL, so "/\t/evil.com" would become "//evil.com", and a leading
// space or "java\tscript:" would hide a scheme. (The server's menu rule also refuses all whitespace.)
const BLANK_OR_CONTROL = /[\s\u0000-\u001f\u007f-\u009f]/
const INTERNAL = /^\/(?![/\\])/
const EXTERNAL = /^https?:\/\//i

export function classifyUrl(url) {
  if (typeof url !== 'string' || BLANK_OR_CONTROL.test(url)) return 'unsafe'
  if (INTERNAL.test(url)) return 'internal'
  if (EXTERNAL.test(url)) return 'external'
  return 'unsafe'
}

export const isInternalUrl = (url) => classifyUrl(url) === 'internal'
