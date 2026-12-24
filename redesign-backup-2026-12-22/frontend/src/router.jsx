import { useEffect, useState } from 'react'

// A very small router: the address bar decides the page, and links change it without a reload.

export function navigate(to) {
  // the same address again is not a new place: no duplicate history entry (the page still scrolls up)
  const here = `${window.location.pathname}${window.location.search}${window.location.hash}`
  if (to !== here) {
    window.history.pushState({}, '', to)
    window.dispatchEvent(new PopStateEvent('popstate'))
  }
  window.scrollTo?.(0, 0)
}

// Change the address without adding a history entry (the page shown is the same page, at its proper address).
export function replace(to) {
  window.history.replaceState({}, '', to)
  window.dispatchEvent(new PopStateEvent('popstate'))
}

const clean = (path) => path.replace(/\/+$/, '') || '/'

// The current address: its path without a trailing slash, and its query string ("?destination=Shimla").
export function useLocation() {
  const read = () => ({ path: clean(window.location.pathname), search: window.location.search })
  const [location, setLocation] = useState(read)
  useEffect(() => {
    const update = () => setLocation((now) => {
      const next = read()
      return next.path === now.path && next.search === now.search ? now : next
    })
    window.addEventListener('popstate', update)
    return () => window.removeEventListener('popstate', update)
  }, [])
  return location
}

// A link to a page of this site. Ctrl-click, middle-click and "open in new tab" still work.
export function Link({ to, onClick, children, ...rest }) {
  const handle = (event) => {
    onClick?.(event)
    const plain = event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey
    if (event.defaultPrevented || !plain || rest.target) return
    event.preventDefault()
    navigate(to)
  }
  return <a href={to} onClick={handle} {...rest}>{children}</a>
}
