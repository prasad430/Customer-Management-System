// Facts about the business that appear on every page (taken from the live site's header).
export const SITE_NAME = 'SS Home Stay'
export const PHONE = '+91-9990364345'
export const EMAIL = 'admin@sshomestay.com'
export const WHATSAPP_URL = 'https://wa.me/919990364345'
export const PHONE_URL = `tel:${PHONE.replace(/-/g, '')}`
export const EMAIL_URL = `mailto:${EMAIL}`
// The social icons in the footer. These point at each network's home page until the business's own
// profile addresses are put here (one line each); an entry with an empty url is not shown.
export const SOCIAL_LINKS = [
  { id: 'facebook', name: 'Facebook', url: 'https://www.facebook.com/' },
  { id: 'twitter', name: 'X (Twitter)', url: 'https://x.com/' },
  { id: 'instagram', name: 'Instagram', url: 'https://www.instagram.com/' },
  { id: 'youtube', name: 'YouTube', url: 'https://www.youtube.com/' },
]
