import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import * as api from '../../api.js'
import { PeopleIcon, SearchIcon } from '../../Icons.jsx'
import { useLatest } from '../../useLatest.js'
import ConfirmDelete from './ConfirmDelete.jsx'

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`
const day = (iso) => (iso ? iso.slice(0, 10) : '')

function UserRow({ user, roles, busy, onGive, onTake, onStatus }) {
  const free = roles.filter((r) => !user.roles.includes(r.role_id))
  const [choice, setChoice] = useState('')
  const picked = choice || free[0]?.role_id || ''
  return (
    <tr className={user.status !== 'active' ? 'row-inactive' : undefined}>
      <td className="name-cell">{user.username}</td>
      <td className="url-cell">{user.email}</td>
      <td>
        <div className="status-cell">
          <span className={`status-badge status-${user.status === 'active' ? 'active' : 'inactive'}`}>
            <span className="status-dot" aria-hidden="true" />{user.status === 'active' ? 'Active' : 'Deactivated'}
          </span>
          <button type="button" className="btn btn-ghost status-toggle" disabled={busy}
            aria-label={`${user.status === 'active' ? 'Deactivate' : 'Activate'} ${user.username}`}
            onClick={() => onStatus(user)}>
            {user.status === 'active' ? 'Deactivate' : 'Activate'}
          </button>
        </div>
      </td>
      <td>
        <ul className="role-chips" aria-label={`Roles of ${user.username}`}>
          {user.roles.length === 0 && <li className="role-none">No roles</li>}
          {user.roles.map((id) => (
            <li key={id} className={`role-chip role-${id}`}>
              {id}
              <button type="button" aria-label={`Remove role ${id} from ${user.username}`} disabled={busy}
                onClick={() => onTake(user, id)}>×</button>
            </li>
          ))}
        </ul>
      </td>
      <td>
        {free.length > 0 && (
          <div className="actions role-add">
            <select aria-label={`Role to give ${user.username}`} value={picked} disabled={busy}
              onChange={(e) => setChoice(e.target.value)}>
              {free.map((r) => <option key={r.role_id} value={r.role_id}>{r.role_name}</option>)}
            </select>
            <button type="button" className="btn btn-ghost" disabled={busy || !picked}
              aria-label={`Add role to ${user.username}`} onClick={() => { onGive(user, picked); setChoice('') }}>
              Add role
            </button>
          </div>
        )}
      </td>
      <td className="date-cell">{day(user.created_at)}</td>
    </tr>
  )
}

// Accounts and their roles. notify(type, message) shows a toast; onUnauthorized(message) ends the session.
export default function UserManager({ notify, onUnauthorized }) {
  const [users, setUsers] = useState([])
  const [roles, setRoles] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(null)
  const [busyId, setBusyId] = useState(null)
  const [removing, setRemoving] = useState(null) // { user, roleId }
  const [switching, setSwitching] = useState(null) // the account whose activation is being confirmed
  const [query, setQuery] = useState('')
  const alive = useRef(true)
  const latest = useLatest()

  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])

  const handleFailure = useCallback((e) => {
    if (e.status === 401 || e.status === 403) {
      onUnauthorized(e.status === 401 ? e.message : 'Only administrators can manage users.')
      return true
    }
    return false
  }, [onUnauthorized])

  const refresh = useCallback(async () => {
    const current = latest() // only the newest request's answer is shown
    setLoadError(null)
    try {
      const [u, r] = await Promise.all([api.getUsers(), api.getRoles()])
      if (current()) { setUsers(u); setRoles(r) }
    } catch (e) {
      if (!handleFailure(e) && current()) setLoadError(e.message)
    } finally {
      if (current()) setLoading(false)
    }
  }, [handleFailure, latest])

  useEffect(() => { refresh() }, [refresh])

  // Runs one change; returns an error message or null after success (the list is reloaded).
  const change = async (user, action, success) => {
    setBusyId(user.user_id)
    let failure = null
    try {
      await action()
      notify('success', success)
      await refresh()
    } catch (e) {
      failure = e.message
      if (!handleFailure(e)) notify('error', e.message)
    }
    if (alive.current) setBusyId(null)
    return failure
  }

  const give = (user, roleId) => change(user, () => api.assignRole(user.user_id, roleId),
    `Gave the ${roleId} role to ${user.username}.`)

  const confirmRemove = async () => {
    const { user, roleId } = removing
    await change(user, () => api.removeRole(user.user_id, roleId),
      `Removed the ${roleId} role from ${user.username}.`)
    if (alive.current) setRemoving(null) // success or failure, the result was shown as a message
  }

  const confirmSwitch = async () => {
    const user = switching
    const to = user.status === 'active' ? 'disabled' : 'active'
    await change(user, () => api.setUserStatus(user.user_id, to),
      to === 'active' ? `Activated ${user.username}.` : `Deactivated ${user.username}.`)
    if (alive.current) setSwitching(null) // success or failure, the result was shown as a message
  }

  const needle = query.trim().toLowerCase()
  const shown = useMemo(() => users.filter((u) =>
    !needle || u.username.toLowerCase().includes(needle) || u.email.toLowerCase().includes(needle)), [users, needle])
  const admins = users.filter((u) => u.roles.includes('admin')).length
  const deactivated = users.filter((u) => u.status !== 'active').length

  return (
    <section className="glass panel list-card" aria-labelledby="users-title">
      <div className="list-header menu-header">
        <span className="list-header-icon"><PeopleIcon size={30} /></span>
        <h2 id="users-title" tabIndex={-1}>User Management</h2>
      </div>

      <div className="menu-toolbar">
        <p className="toolbar-note">Accounts made on the Register page. The administrator set up with <code>set_admin.py</code> always has full access and is not listed.</p>
        <form className="search menu-search" role="search" onSubmit={(e) => e.preventDefault()}>
          <SearchIcon size={18} />
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)}
            placeholder="Search username or email..." aria-label="Search users" />
        </form>
      </div>

      {loading && <div className="list-status" role="status"><span className="spinner" aria-hidden="true" />Loading users…</div>}

      {!loading && loadError && (
        <div className="list-status" role="alert">
          <p className="field-error">{loadError}</p>
          <button type="button" className="btn btn-ghost" onClick={refresh}>Retry</button>
        </div>
      )}

      {!loading && !loadError && !users.length && (
        <p className="list-status">No accounts yet. They appear here when people register on the website.</p>
      )}

      {!loading && !loadError && users.length > 0 && (
        <>
          <div className="table-wrap" role="region" aria-label="Users" tabIndex={0}>
            <table className="customer-table user-table">
              <thead>
                <tr>
                  <th scope="col"><span className="th">Username</span></th>
                  <th scope="col"><span className="th">Email</span></th>
                  <th scope="col"><span className="th">Status</span></th>
                  <th scope="col"><span className="th">Roles</span></th>
                  <th scope="col"><span className="th">Give a role</span></th>
                  <th scope="col"><span className="th">Joined</span></th>
                </tr>
              </thead>
              <tbody>
                {shown.map((u) => (
                  <UserRow key={u.user_id} user={u} roles={roles} busy={busyId === u.user_id}
                    onGive={give} onTake={(user, roleId) => setRemoving({ user, roleId })} onStatus={setSwitching} />
                ))}
              </tbody>
            </table>
          </div>
          {!shown.length && <p className="list-status">No users match this search.</p>}
          <div className="list-footer">
            <span aria-live="polite">
              {plural(users.length, 'user')} · {plural(admins, 'administrator')}{deactivated > 0 && ` · ${deactivated} deactivated`}
            </span>
          </div>
        </>
      )}

      {switching && (
        <ConfirmDelete danger={switching.status === 'active'} busy={busyId === switching.user_id}
          title={switching.status === 'active' ? 'Deactivate this account?' : 'Activate this account?'}
          confirmLabel={switching.status === 'active' ? 'Deactivate' : 'Activate'}
          busyLabel={switching.status === 'active' ? 'Deactivating…' : 'Activating…'}
          onConfirm={confirmSwitch} onCancel={() => setSwitching(null)}>
          {switching.status === 'active' ? (
            <><strong>{switching.username}</strong> will be signed out at once and cannot sign in until you activate the
            account again. Their roles are kept.</>
          ) : (
            <><strong>{switching.username}</strong> will be able to sign in again. Sessions that were open before
            the account was deactivated stay closed.</>
          )}
        </ConfirmDelete>
      )}

      {removing && (
        <ConfirmDelete title="Remove this role?" confirmLabel="Remove role" busyLabel="Removing…" busy={busyId === removing.user.user_id}
          onConfirm={confirmRemove} onCancel={() => setRemoving(null)}>
          <strong>{removing.user.username}</strong> will lose the <strong>{removing.roleId}</strong> role
          {removing.roleId === 'admin' ? ' and can no longer manage menus, users or customers' : ''}.
          This takes effect at once.
        </ConfirmDelete>
      )}
    </section>
  )
}
