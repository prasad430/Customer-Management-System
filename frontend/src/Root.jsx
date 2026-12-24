import { useEffect } from 'react'
import AdminPage from './pages/AdminPage.jsx'
import CustomersPage from './pages/CustomersPage.jsx'
import PreviewPage from './pages/PreviewPage.jsx'
import SitePage from './pages/SitePage.jsx'
import { useLocation } from './router.jsx'
import { SITE_NAME } from './siteInfo.js'

const PRIVATE_TITLES = {
  '/admin': `Admin \u00b7 ${SITE_NAME}`,
  '/admin/enquiries': `Enquiries \u00b7 ${SITE_NAME}`,
  '/admin/users': `Users \u00b7 ${SITE_NAME}`,
  '/admin/content': `Content Management \u00b7 ${SITE_NAME}`,
  '/admin/content/images': `Image library \u00b7 ${SITE_NAME}`,
  '/admin/content/preview': `Preview \u00b7 ${SITE_NAME}`,
  '/customers': 'Customer Management',
}

// /admin menus   /admin/content   /admin/users   /admin/enquiries   /customers the customer manager
// (these need sign-in)
// every other address is the public website, which decides for itself whether the page exists
export default function Root() {
  const { path, search } = useLocation()
  const here = path.toLowerCase() // /Admin and /ADMIN/Users reach the same pages as /admin and /admin/users
  const title = PRIVATE_TITLES[here]
  useEffect(() => { if (title) document.title = title }, [title])

  if (here === '/customers') return <CustomersPage />
  if (here === '/admin') return <AdminPage section="menus" />
  if (here === '/admin/content' || here === '/admin/content/images') return <AdminPage section="content" />
  if (here === '/admin/content/preview') return <PreviewPage search={search} />
  if (here === '/admin/enquiries') return <AdminPage section="enquiries" />
  if (here === '/admin/users') return <AdminPage section="users" />
  return <SitePage path={path} search={search} />
}
