// Character rules shared by the form checks. The server counts Python characters (code points), so
// "length" here is code points too: an emoji is one character, not two.
export const charCount = (text) => Array.from(text).length

// Python's str.isprintable(): no control, format, surrogate, private-use, unassigned or separator
// characters, except the ordinary space.
export const isPrintable = (text) => !/[\p{C}\p{Zl}\p{Zp}\p{Zs}]/u.test(text.replace(/ /g, ''))

// Control characters other than a new line or a tab (the server refuses them in free text).
export const hasControlChars = (text) => /[\u0000-\u0008\u000b-\u001f]/.test(text)
