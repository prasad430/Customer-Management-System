// The signed-in account (administrator or regular user), kept for this browser tab only: closing the
// tab signs out. The password is never stored, only the short-lived token the server gave back.
import { useSyncExternalStore } from 'react'

const KEY = 'ssHomeStayAdminSession'

// Whoever draws something that depends on the sign-in is told when it starts or ends.
const listeners = new Set()
const changed = () => listeners.forEach((listener) => listener())
const subscribe = (listener) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

// the same object is handed out until what is stored changes, as useSyncExternalStore requires
let storedText = null
let storedSession = null

export function getSession() {
  try {
    const text = sessionStorage.getItem(KEY)
    if (text !== storedText) {
      const session = JSON.parse(text)
      storedText = text
      storedSession = session?.access_token ? session : null
    }
    return storedSession
  } catch {
    return null
  }
}

export function saveSession(session) {
  sessionStorage.setItem(KEY, JSON.stringify(session))
  changed()
}

export function clearSession() {
  sessionStorage.removeItem(KEY)
  changed()
}

// The session as it is now; the component is drawn again when somebody signs in or out.
export const useSession = () => useSyncExternalStore(subscribe, getSession)
