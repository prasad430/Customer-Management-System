// The navigation shown when the server cannot be reached and no menu has been loaded yet, so the
// header, the home page buttons and the footer are never empty. It mirrors the website's standard
// menus (the same ones `seed_menus.py` loads). As soon as the real menus arrive they replace it, and
// nothing here is ever written to the server.
const stamp = { tenant_id: '', status: 'active', created_at: '', updated_at: '' }
const menu = (id, name, url, order, style = 'link', parent = null) => ({
  ...stamp, menu_id: `fallback-${id}`, menu_name: name, menu_url: url, display_order: order, style,
  parent_menu_id: parent ? `fallback-${parent}` : null,
})

export const FALLBACK_MENUS = [
  menu('home', 'Home', '/', 1, 'accent'),
  menu('about', 'About Us', '/about-us', 2),
  menu('location', 'Location', '/location', 3),
  menu('dehradun', 'Dehradun', '/dehradun', 1, 'link', 'location'),
  menu('chandigarh', 'Chandigarh', '/chandigarh', 2, 'link', 'location'),
  menu('shimla', 'Shimla', '/shimla', 3, 'link', 'location'),
  menu('delhi', 'Delhi', '/delhi', 4, 'link', 'location'),
  menu('hyderabad', 'Hyderabad', '/hyderabad', 5, 'link', 'location'),
  menu('car', 'Car', '/car', 4),
  menu('car-rental', 'Car Rental', '/car-rental', 1, 'link', 'car'),
  menu('self-drive', 'Self Drive Cars', '/self-drive-cars', 2, 'link', 'car'),
  menu('with-driver', 'With Driver', '/with-driver', 3, 'link', 'car'),
  menu('luxury', 'Luxury Cars', '/luxury-cars', 4, 'link', 'car'),
  menu('tour', 'Tour', '/tour', 5),
  menu('services', 'Services', '/services', 6),
  menu('book', 'Book Now', '/book-now', 7, 'primary'),
  menu('quote', 'Request a Quote', '/request-a-quote', 8, 'accent'),
  menu('login', 'Login', '/admin', 9),
  menu('register', 'Register', '/register', 10),
]

// The menus to show: the loaded ones, or the standard ones while the server cannot be reached.
export const withFallback = (menus, error) => (menus.length || !error ? menus : FALLBACK_MENUS)
