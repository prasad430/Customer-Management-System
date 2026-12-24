import { useCallback, useEffect, useState } from 'react'
import * as api from '../../api.js'
import { onContentChange } from '../../menuSync.js'
import { useLatest } from '../../useLatest.js'
import { BURST_MS, REFRESH_MS } from './useMenus.js'

const EMPTY = []

// The content blocks of one section of the website, kept fresh like the menus. `preview` asks for the
// working copies instead of what is published (administrators only). `ready` is true once the server
// has answered, or could not: until then the page does not show its default text, so it does not
// flash from one text to another. A failed refresh keeps what is on screen.
export function useContent(section, preview = false) {
  const [state, setState] = useState({ key: null, blocks: EMPTY, error: null })
  const latest = useLatest()
  const key = section ? `${preview ? 'preview:' : ''}${section}` : null

  const load = useCallback(async () => {
    if (!section) return
    const current = latest()
    const wanted = `${preview ? 'preview:' : ''}${section}`
    try {
      const answer = await (preview ? api.getPreviewContent(section) : api.getPublicContent(section))
      const blocks = Array.isArray(answer) ? answer : EMPTY
      // the same content again: nothing is redrawn
      if (current()) setState((s) => (s.key === wanted && !s.error && JSON.stringify(s.blocks) === JSON.stringify(blocks)
        ? s : { key: wanted, blocks, error: null }))
    } catch (e) {
      if (current()) setState((s) => ({ key: wanted, blocks: s.key === wanted ? s.blocks : EMPTY, error: e.message }))
    }
  }, [section, preview, latest])

  useEffect(() => {
    if (!section) return undefined
    let last = Date.now()
    load()
    const loadSoon = () => { if (Date.now() - last >= BURST_MS) { last = Date.now(); load() } }
    const timer = preview ? null : setInterval(() => { if (!document.hidden) load() }, REFRESH_MS)
    const onVisible = () => { if (document.visibilityState === 'visible') loadSoon() }
    window.addEventListener('focus', loadSoon)
    document.addEventListener('visibilitychange', onVisible)
    const stopListening = onContentChange(load)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', loadSoon)
      document.removeEventListener('visibilitychange', onVisible)
      stopListening()
    }
  }, [load, section, preview])

  const answered = state.key === key
  return {
    blocks: answered ? state.blocks : EMPTY,
    error: answered ? state.error : null,
    ready: !section || answered,
  }
}

// The listing at an address that no menu and no built-in page has (a custom URL).
// Returns { item, ready }; `path` null means there is nothing to look for.
export function useLookup(path) {
  const [state, setState] = useState({ path: null, item: null })
  const latest = useLatest()
  const load = useCallback(async () => {
    if (!path) return
    const current = latest()
    let item = null
    try {
      const found = await api.lookupContent(path)
      if (found?.content_id) item = found
    } catch {
      /* not found, or the server cannot be reached: the page says "not found" */
    }
    if (current()) setState({ path, item })
  }, [path, latest])
  useEffect(() => {
    load()
    return onContentChange(load)
  }, [load])
  const answered = state.path === path
  return { item: answered ? state.item : null, ready: !path || answered }
}
