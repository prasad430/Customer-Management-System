import { useEffect } from 'react'
import * as api from '../../api.js'
import { getSession, saveSession, useSession } from '../../auth.js'

// The signed-in account for the public website, or null for a visitor. On every new address the
// server is asked whether the sign-in still holds, so an expired token or a deactivated account does
// not leave a name in the navigation bar (a refused token ends the session, see api.js), and a
// changed role is noticed.
export function useAccount(address) {
  const session = useSession()
  const token = session?.access_token

  useEffect(() => {
    if (!token) return
    api.me().then((who) => {
      const now = getSession()
      if (now?.access_token !== token || !who?.role) return // signed out or in again meanwhile
      if (now.role === who.role && now.name === who.name) return
      saveSession({ ...now, username: who.username, name: who.name, role: who.role, roles: who.roles })
    }).catch(() => {}) // a server that cannot be reached says nothing about the sign-in
  }, [token, address])

  return session
}
