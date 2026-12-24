import { useEffect, useRef } from 'react'
import { useLocation } from '../../../router.jsx'
import { sectionById } from '../../../sections.js'
import ContentOverview from './ContentOverview.jsx'
import ImageLibrary from './ImageLibrary.jsx'
import SectionView from './SectionView.jsx'
import './cms.css'

// /admin/content                      every section
// /admin/content?section=car          one section: its listings, or its page content
// /admin/content?section=car&tab=content&page=id  one of its pages
// /admin/content/images               the image library
export default function ContentManager(props) {
  const { path, search } = useLocation()
  const query = new URLSearchParams(search)
  const section = sectionById(query.get('section'))
  const images = path.toLowerCase().endsWith('/images')
  const view = images ? 'images' : section?.id ?? 'overview'

  // moving to another screen starts the reader at its heading
  const shown = useRef(view)
  useEffect(() => {
    if (shown.current === view) return
    shown.current = view
    document.getElementById('cms-title')?.focus({ preventScroll: true })
  }, [view])

  if (images) return <ImageLibrary sectionId={section?.id} {...props} />
  if (!section) return <ContentOverview {...props} />
  const pageKey = query.get('page') ?? ''
  const tab = pageKey || query.get('tab') === 'content' ? 'content' : 'listings'
  return (
    <SectionView key={`${section.id}/${tab}/${pageKey}`} section={section} pageKey={pageKey} tab={tab}
      addNow={query.get('add') === '1'} {...props} />
  )
}
