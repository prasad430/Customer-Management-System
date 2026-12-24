import { useState } from 'react'
import { STATUSES, STYLES, validateMenu, MAX_NAME, MAX_ORDER } from '../../menuValidation.js'
import { parentChoices } from '../../menuTree.js'
import { BUILT_IN_PAGES } from '../../siteRoutes.js'
import Modal from './Modal.jsx'

function Field({ id, label, error, hint, children }) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="input-wrap plain">{children}</div>
      {hint && !error && <span className="field-hint" id={`${id}-hint`}>{hint}</span>}
      {error && <span className="field-error" id={`${id}-err`} role="alert">{error}</span>}
    </div>
  )
}

const describe = (id, error, hint) => (error ? `${id}-err` : hint ? `${id}-hint` : undefined)

// Add a parent or standalone menu (kind "main"), add a submenu (kind "sub", `parentId` may preselect its parent), or
// edit any menu (`menu` given). `menus` is the whole list, for the parent dropdown.
// onSave(data) resolves to an error message, or null when saved.
export default function MenuForm({ menu, kind = 'main', parentId = '', menus, onSave, onCancel }) {
  const editing = Boolean(menu)
  const isSub = editing ? Boolean(menu.parent_menu_id) : kind === 'sub'
  const choices = parentChoices(menus, menu)
  const hasSubmenus = editing && !menu.parent_menu_id && choices.length === 0 && menus.some((m) => m.parent_menu_id === menu.menu_id)
  const [values, setValues] = useState({
    menu_name: menu?.menu_name ?? '',
    menu_url: menu?.menu_url ?? '',
    parent_menu_id: menu ? (menu.parent_menu_id ?? '') : parentId,
    display_order: menu ? String(menu.display_order) : '',
    status: menu?.status ?? 'active',
    style: menu?.style ?? 'link',
  })
  const [errors, setErrors] = useState({})
  const [serverError, setServerError] = useState(null)
  const [saving, setSaving] = useState(false)

  const set = (name) => (event) => {
    setValues((v) => ({ ...v, [name]: event.target.value }))
    setErrors((e) => ({ ...e, [name]: undefined }))
  }

  const submit = async (event) => {
    event.preventDefault()
    const { errors: found, data } = validateMenu(values, { needsParent: isSub })
    setErrors(found)
    if (Object.keys(found).length) return
    setSaving(true)
    setServerError(null)
    const failure = await onSave(data)
    if (failure) {
      setServerError(failure)
      setSaving(false)
    }
  }

  const bind = (id, name, hint) => ({
    id, value: values[name], onChange: set(name),
    'aria-invalid': Boolean(errors[name]), 'aria-describedby': describe(id, errors[name], hint),
  })
  const orderHint = editing
    ? 'Smaller numbers come first, among menus with the same parent.'
    : 'Smaller numbers come first. Empty puts it last.'
  const title = editing ? (isSub ? 'Edit submenu' : 'Edit menu') : (isSub ? 'Add submenu' : 'Add parent menu')
  const noun = isSub ? 'submenu' : 'menu'

  return (
    <Modal title={title} titleId="menu-form-title" onClose={saving ? () => {} : onCancel}>
      <form onSubmit={submit} noValidate className="menu-form">
        {/* a submenu always has a parent; an existing menu may also be moved (a main menu with
            submenus of its own has to stay a main menu) */}
        {(isSub || (editing && !hasSubmenus)) && (
          <Field id="menu-parent" label={isSub ? 'Parent menu' : 'Parent menu (optional)'} error={errors.parent_menu_id}
            hint={isSub ? 'The main menu this submenu opens under.' : 'Leave empty for a main menu, or choose one to make this a submenu.'}>
            <select data-autofocus {...bind('menu-parent', 'parent_menu_id', true)}>
              {isSub ? <option value="">Choose a parent menu…</option> : <option value="">None (a main menu)</option>}
              {choices.map((m) => (
                <option key={m.menu_id} value={m.menu_id}>{m.menu_name}{m.status === 'inactive' ? ' (inactive)' : ''}</option>
              ))}
            </select>
          </Field>
        )}
        <Field id="menu-name" label={isSub ? 'Submenu name' : 'Menu name'} error={errors.menu_name}>
          <input type="text" maxLength={MAX_NAME * 2} placeholder="For example: About Us"
            autoComplete="off" data-autofocus={isSub || (editing && !hasSubmenus) ? undefined : true} {...bind('menu-name', 'menu_name')} />
        </Field>
        <Field id="menu-url" label="URL or route" error={errors.menu_url} hint="A page of the site (/about-us, /book-now, ...) or a full https:// address. A new /route shows a page for this menu.">
          <input type="text" placeholder="/about-us" autoComplete="off" autoCapitalize="off" spellCheck={false}
            list="menu-url-suggestions" {...bind('menu-url', 'menu_url', true)} />
          <datalist id="menu-url-suggestions">
            {Object.keys(BUILT_IN_PAGES).map((route) => <option key={route} value={route} />)}
          </datalist>
        </Field>
        <div className="menu-form-row">
          <Field id="menu-order" label="Display order" error={errors.display_order} hint={orderHint}>
            <input type="number" inputMode="numeric" min="0" max={MAX_ORDER} step="1" placeholder="Last"
              {...bind('menu-order', 'display_order', true)} />
          </Field>
          <Field id="menu-status" label="Status">
            <select {...bind('menu-status', 'status')}>
              {STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          </Field>
          <Field id="menu-style" label="Appearance">
            <select {...bind('menu-style', 'style')}>
              {STYLES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          </Field>
        </div>
        {hasSubmenus && <p className="form-note">This menu has submenus, so it stays a main menu. On the website its name opens the dropdown.</p>}
        {!editing && !isSub && <p className="form-note">It shows as a single link until you add submenus under it, then as a dropdown.</p>}

        {serverError && <p className="form-error" role="alert">{serverError}</p>}

        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onCancel} disabled={saving}>Cancel</button>
          <button type="submit" className="btn btn-save" disabled={saving}>
            {saving ? 'Saving…' : editing ? 'Save changes' : `Add ${noun}`}
          </button>
        </div>
      </form>
    </Modal>
  )
}
