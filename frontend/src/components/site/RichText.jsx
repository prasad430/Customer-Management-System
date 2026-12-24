import { Link } from '../../router.jsx'
import { classifyUrl } from '../../safeUrl.js'

// The formatting an administrator can use in the longer text of a block. It is turned into React
// elements, never into HTML, so whatever is typed can only ever be shown as text or a safe link.
//
//   ## Heading          - bulleted item          1. numbered item
//   **bold**            *italic*                 [link text](/book-now or https://...)
const INLINE = /(\*\*[^*\n]+\*\*|\*[^*\n]+\*|\[[^\]\n]+\]\([^)\s]+\))/

function inline(text) {
  return text.split(INLINE).map((part, i) => {
    if (i % 2 === 0) return part
    if (part.startsWith('**')) return <strong key={i}>{part.slice(2, -2)}</strong>
    if (part.startsWith('*')) return <em key={i}>{part.slice(1, -1)}</em>
    const [, label, url] = part.match(/^\[(.+)\]\((.+)\)$/)
    const kind = classifyUrl(url)
    if (kind === 'internal') return <Link key={i} to={url}>{label}</Link>
    if (kind === 'external') return <a key={i} href={url} target="_blank" rel="noopener noreferrer">{label}</a>
    return label // an address that is not safe to follow: just the words
  })
}

const BULLET = /^[-•]\s+/
const NUMBER = /^\d+[.)]\s+/

// Lines -> headings, lists and paragraphs (a blank line ends a paragraph).
function parse(text) {
  const blocks = []
  let open = null // the paragraph or list being filled
  for (const raw of String(text ?? '').split('\n')) {
    const line = raw.trim()
    const heading = line.match(/^(#{2,3})\s+(.*)$/)
    const kind = BULLET.test(line) ? 'ul' : NUMBER.test(line) ? 'ol' : 'p'
    if (!line) open = null
    else if (heading) { blocks.push({ kind: heading[1].length === 2 ? 'h2' : 'h3', lines: [heading[2]] }); open = null }
    else {
      const content = kind === 'ul' ? line.replace(BULLET, '') : kind === 'ol' ? line.replace(NUMBER, '') : line
      if (open?.kind !== kind) { open = { kind, lines: [] }; blocks.push(open) }
      open.lines.push(content)
    }
  }
  return blocks
}

export default function RichText({ text }) {
  const blocks = parse(text)
  if (!blocks.length) return null
  return (
    <div className="site-rich">
      {blocks.map(({ kind: Tag, lines }, i) => {
        if (Tag === 'ul' || Tag === 'ol') return <Tag key={i}>{lines.map((l, j) => <li key={j}>{inline(l)}</li>)}</Tag>
        if (Tag === 'p') return <p key={i}>{lines.map((l, j) => <span key={j}>{j > 0 && <br />}{inline(l)}</span>)}</p>
        return <Tag key={i}>{inline(lines[0])}</Tag>
      })}
    </div>
  )
}
