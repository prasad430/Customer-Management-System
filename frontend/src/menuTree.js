// Menus arrive as a flat list; each submenu names its parent (parent_menu_id). These helpers build
// the tree the navigation bar and the admin page show, and apply the same rules as the server.
const byOrder = (a, b) =>
  (Number(a.display_order) - Number(b.display_order))
  || String(a.created_at ?? '').localeCompare(String(b.created_at ?? ''))
  || String(a.menu_id).localeCompare(String(b.menu_id))

// -> [{ ...menu, children: [{ ...menu, children: [] }] }] in display order. A menu whose parent is
// not in the list is shown as a main menu, so nothing silently disappears from the admin page.
export function buildTree(menus) {
  const nodes = new Map(menus.map((m) => [m.menu_id, { ...m, children: [] }]))
  const roots = []
  for (const node of [...nodes.values()].sort(byOrder)) {
    const parent = node.parent_menu_id ? nodes.get(node.parent_menu_id) : null
    ;(parent && parent !== node ? parent.children : roots).push(node)
  }
  return roots
}

// The main menus that may be chosen as the parent of `menu` (null: a new submenu).
// A menu with submenus of its own can only stay a main menu: that would be three levels.
export function parentChoices(menus, menu = null) {
  const mains = menus.filter((m) => !m.parent_menu_id)
  if (!menu) return mains
  if (menus.some((m) => m.parent_menu_id === menu.menu_id)) return []
  return mains.filter((m) => m.menu_id !== menu.menu_id)
}
