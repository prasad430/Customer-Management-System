import { useCallback, useEffect, useRef } from 'react'

// Loads can overlap (a timer, a focus event, a Retry click, a change made a moment ago). Answers do not
// always arrive in the order the questions were asked, so an old answer must never replace a newer one.
//
//   const latest = useLatest()
//   const load = async () => {
//     const current = latest()             // marks this call as the newest
//     const data = await api.getThings()
//     if (current()) setThings(data)       // false when a newer call started, or the component is gone
//   }
export function useLatest() {
  const count = useRef(0)
  const mounted = useRef(true)
  // set again on every mount: React's development double-mount runs the cleanup once first
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  return useCallback(() => {
    const mine = ++count.current
    return () => mounted.current && mine === count.current
  }, [])
}
