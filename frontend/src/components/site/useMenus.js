import { useCallback, useEffect, useRef, useState } from 'react'
import * as api from '../../api.js'
import { onMenuChange } from '../../menuSync.js'
import { useLatest } from '../../useLatest.js'

export const REFRESH_MS = 15000
// Coming back to a tab fires "focus" and "visibilitychange" together: one refresh is enough.
export const BURST_MS = 1000

// The active menus for the website, kept fresh: loaded on arrival, again every few seconds (not while
// the tab is hidden), when the tab regains focus, and at once when the admin changes a menu in another
// tab. If a refresh fails, the menu already on screen stays instead of vanishing. Overlapping refreshes
// are safe: only the answer to the newest request is used.
export function useMenus() {
  const [state, setState] = useState({ menus: [], loading: true, error: null })
  const latest = useLatest()
  const lastStart = useRef(0)

  const load = useCallback(async () => {
    const current = latest()
    lastStart.current = Date.now()
    try {
      const menus = await api.getPublicMenus()
      if (current()) setState({ menus, loading: false, error: null })
    } catch (e) {
      if (current()) setState((s) => ({ ...s, loading: false, error: e.message }))
    }
  }, [latest])

  useEffect(() => {
    load()
    const loadSoon = () => { if (Date.now() - lastStart.current >= BURST_MS) load() }
    const timer = setInterval(() => { if (!document.hidden) load() }, REFRESH_MS)
    const onVisible = () => { if (document.visibilityState === 'visible') loadSoon() }
    window.addEventListener('focus', loadSoon)
    document.addEventListener('visibilitychange', onVisible)
    const stopListening = onMenuChange(load) // a change just announced is always fetched
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', loadSoon)
      document.removeEventListener('visibilitychange', onVisible)
      stopListening()
    }
  }, [load])

  return { ...state, reload: load }
}
