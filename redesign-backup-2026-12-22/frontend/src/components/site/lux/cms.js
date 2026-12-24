import { isListing } from '../../../sections.js'

// How the luxury pages use what an administrator manages in Content Management. Their built-in
// text and drawings are the fallback: a published page heading, a listing or a picture always wins.

const NONE = { blocks: [], ready: true, pageKey: '' }

// The page's own heading block, its other blocks, and the section's listings.
export function partsOf(content = NONE) {
  const here = content.blocks.filter((b) => b.page_key === (content.pageKey ?? '') && !isListing(b))
  const hero = here.find((b) => b.section_type === 'hero')
  return { hero, rest: here.filter((b) => b !== hero), items: content.blocks.filter(isListing) }
}

export const heroImage = (hero) => hero?.background_image ?? hero?.images?.[0] ?? null

// the first paragraph(s) of a plain description
export const paragraphs = (text) => String(text ?? '').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean)

// The listing a section holds for a place or service whose short name is `slug` (its slug, or its address).
export function listingFor(items, slug) {
  const want = String(slug).toLowerCase()
  return items.find((i) => i.slug === want || String(i.url ?? '').replace(/^\//, '').toLowerCase() === want
    || String(i.url ?? '').toLowerCase().endsWith(`/${want}`)) ?? null
}

// The car section's listings that are real cars. The four car services (Car Rental, Self Drive, With Driver,
// Luxury Cars) have listings of their own, made from the menus; they are pages of this site, not vehicles.
const SERVICE_SLUGS = new Set(['car-rental', 'self-drive', 'self-drive-cars', 'with-driver', 'luxury-cars', 'luxury', 'chauffeur'])
export const isFleetListing = (item) => item.section_name === 'car'
  && !SERVICE_SLUGS.has(String(item.slug ?? '').toLowerCase())
  && !SERVICE_SLUGS.has(String(item.url ?? '').split('/').filter(Boolean).at(-1)?.toLowerCase())
